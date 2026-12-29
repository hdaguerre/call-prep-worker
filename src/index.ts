// Worker entry: serves the page (static assets), POST /api/brief, and the owner-only history routes.
import { parseHostname } from "./domain";
import { buildBrief } from "./brief";
import { getRun, isOwner, listDomains, listRuns, saveRun } from "./history";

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
  if (req.method !== "GET") return json({ error: "Use GET." }, 405);
  if (!(await isOwner(req, env.HISTORY_PASSCODE))) return NEED_PASSCODE();
  if (path === "/api/history") return json(await listDomains(env.CACHE));
  if (path.startsWith("/api/history/")) {
    const parsed = parseHostname(decodeURIComponent(path.slice("/api/history/".length)));
    if (!parsed.ok) return json({ error: parsed.reason }, 400);
    return json(await listRuns(env.CACHE, parsed.hostname.replace(/^www\./, "")));
  }
  let run;
  try { run = await getRun(env.CACHE, decodeURIComponent(path.slice("/api/run/".length))); } catch { return json({ error: "Not a run." }, 400); }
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

    // Running a domain again skips the cache: owner only, and it still counts against the daily cap.
    const fresh = body?.fresh === true;
    if (fresh && !(await isOwner(req, env.HISTORY_PASSCODE))) return NEED_PASSCODE();

    const cacheKey = `brief:v8:${host}`;
    if (!fresh) {
      const cached = await env.CACHE.get(cacheKey, "json");
      if (cached) return json({ ...(cached as object), cached: true });
    }

    // Daily cap on new briefs. KV isn't atomic, so a burst can overshoot by a few: the OpenRouter key's
    // credit limit is the real spend guard.
    const day = new Date().toISOString().slice(0, 10);
    const capKey = `cap:${day}`;
    const used = Number((await env.CACHE.get(capKey)) ?? 0);
    if (used >= Number(env.DAILY_CAP || 30)) return json({ error: "Today's brief limit is used up. Cached domains still work; try again tomorrow." }, 429);
    await env.CACHE.put(capKey, String(used + 1), { expirationTtl: 172_800 });

    try {
      const brief = await buildBrief(host, env);
      if ("error" in brief) return json(brief, 422);
      await env.CACHE.put(cacheKey, JSON.stringify(brief), { expirationTtl: 86_400 });
      await saveRun(env.CACHE, brief);
      return json({ ...brief, cached: false });
    } catch (e) {
      console.error(e);
      return json({ error: "The brief failed upstream. Try again in a minute." }, 502);
    }
  },
} satisfies ExportedHandler<Env>;
