// Worker entry: serves the page (static assets), POST /api/brief, and the owner-only history routes.
import { parseHostname } from "./domain";
import { buildBrief } from "./brief";
import { deleteDomain, deleteRun, getRun, isOwner, listDomains, listRuns, saveRun } from "./history";

export interface Env {
  ASSETS: Fetcher;
  CACHE: KVNamespace;
  OPENROUTER_API_KEY: string;
  MODEL: string;
  DAILY_CAP: string;
  HISTORY_PASSCODE?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

const NEED_PASSCODE = () => json({ error: "This needs the owner passcode." }, 401);

async function history(req: Request, env: Env, path: string): Promise<Response> {
  if (!env.HISTORY_PASSCODE) return json({ error: "Not found." }, 404);
  // DELETE works on one run or one domain's runs, never the whole history at once.
  const del = req.method === "DELETE" && path !== "/api/history";
  if (req.method !== "GET" && !del) return json({ error: "Use GET." }, 405);
  if (!(await isOwner(req, env.HISTORY_PASSCODE))) return NEED_PASSCODE();
  if (path === "/api/history") return json(await listDomains(env.CACHE));
  if (path.startsWith("/api/history/")) {
    let host: string;
    try { host = decodeURIComponent(path.slice("/api/history/".length)); } catch { return json({ error: "Not a domain." }, 400); }
    const parsed = parseHostname(host);
    if (!parsed.ok) return json({ error: parsed.reason }, 400);
    const bare = parsed.hostname.replace(/^www\./, "");
    return del ? json({ deleted: await deleteDomain(env.CACHE, bare) }) : json(await listRuns(env.CACHE, bare));
  }
  let key: string;
  try { key = decodeURIComponent(path.slice("/api/run/".length)); } catch { return json({ error: "Not a run." }, 400); }
  if (del) {
    let found;
    try { found = await deleteRun(env.CACHE, key); } catch { return json({ error: "Not a run." }, 400); }
    return found ? json({ deleted: 1 }) : json({ error: "No such run." }, 404);
  }
  let run;
  try { run = await getRun(env.CACHE, key); } catch { return json({ error: "Not a run." }, 400); }
  return run ? json(run) : json({ error: "No such run." }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/history" || url.pathname.startsWith("/api/history/") || url.pathname.startsWith("/api/run/")) {
      return history(req, env, url.pathname);
    }
    if (url.pathname !== "/api/brief") return env.ASSETS.fetch(req);
    if (req.method !== "POST") return json({ error: "Use POST." }, 405);

    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Send JSON: {\"domain\": \"example.com\"}." }, 400); }
    const parsed = parseHostname(typeof body?.domain === "string" ? body.domain : "");
    if (!parsed.ok) return json({ error: parsed.reason }, 400);
    const host = parsed.hostname.replace(/^www\./, "");

    // The owner's briefs never touch the shared cache, in either direction: a visitor typing the same domain
    // must not get the owner's brief back (or learn it was run). Running again is owner only.
    const owner = await isOwner(req, env.HISTORY_PASSCODE);
    if (body?.fresh === true && !owner) return NEED_PASSCODE();

    const cacheKey = `brief:v10:${host}`;
    if (!owner) {
      const cached = await env.CACHE.get(cacheKey, "json");
      if (cached) return json({ ...(cached as object), cached: true });
    }

    // Daily cap on new visitor briefs, charged only when a brief is about to reach the model, so made-up or
    // blocked domains don't use it up. KV isn't atomic, so a burst can overshoot by a few: the OpenRouter key's
    // credit limit is the real spend guard, and it also covers the owner, who skips this cap.
    const chargeVisitor = async () => {
      const capKey = `cap:${new Date().toISOString().slice(0, 10)}`;
      const used = Number((await env.CACHE.get(capKey)) ?? 0);
      if (used >= Number(env.DAILY_CAP || 30)) return false;
      await env.CACHE.put(capKey, String(used + 1), { expirationTtl: 172_800 });
      return true;
    };

    try {
      const brief = await buildBrief(host, env, fetch, owner ? undefined : chargeVisitor);
      if ("capped" in brief) return json({ error: "Today's brief limit is used up. Cached domains still work; try again tomorrow." }, 429);
      if ("error" in brief) return json(brief, 422);
      if (!owner) await env.CACHE.put(cacheKey, JSON.stringify(brief), { expirationTtl: 86_400 });
      await saveRun(env.CACHE, owner ? "owner" : "visitor", brief);
      return json({ ...brief, cached: false });
    } catch (e) {
      console.error(e);
      return json({ error: "The brief failed upstream. Try again in a minute." }, 502);
    }
  },
} satisfies ExportedHandler<Env>;
