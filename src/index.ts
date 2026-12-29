// Worker entry: serves the page (static assets) and POST /api/brief.
import { parseHostname } from "./domain";
import { buildBrief } from "./brief";

export interface Env {
  ASSETS: Fetcher;
  CACHE: KVNamespace;
  OPENROUTER_API_KEY: string;
  MODEL: string;
  DAILY_CAP: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== "/api/brief") return env.ASSETS.fetch(req);
    if (req.method !== "POST") return json({ error: "Use POST." }, 405);

    let input: unknown;
    try { input = ((await req.json()) as any)?.domain; } catch { return json({ error: "Send JSON: {\"domain\": \"example.com\"}." }, 400); }
    const parsed = parseHostname(typeof input === "string" ? input : "");
    if (!parsed.ok) return json({ error: parsed.reason }, 400);
    const host = parsed.hostname.replace(/^www\./, "");

    const cacheKey = `brief:v6:${host}`;
    const cached = await env.CACHE.get(cacheKey, "json");
    if (cached) return json({ ...(cached as object), cached: true });

    // Daily cap on new briefs. KV isn't atomic, so a burst can overshoot by a few: fine for a demo's spend guard.
    const day = new Date().toISOString().slice(0, 10);
    const capKey = `cap:${day}`;
    const used = Number((await env.CACHE.get(capKey)) ?? 0);
    if (used >= Number(env.DAILY_CAP || 30)) return json({ error: "Today's brief limit is used up. Cached domains still work; try again tomorrow." }, 429);
    await env.CACHE.put(capKey, String(used + 1), { expirationTtl: 172_800 });

    try {
      const brief = await buildBrief(host, env);
      if ("error" in brief) return json(brief, 422);
      await env.CACHE.put(cacheKey, JSON.stringify(brief), { expirationTtl: 86_400 });
      return json({ ...brief, cached: false });
    } catch (e) {
      console.error(e);
      return json({ error: "The brief failed upstream. Try again in a minute." }, 502);
    }
  },
} satisfies ExportedHandler<Env>;
