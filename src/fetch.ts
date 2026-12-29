// Reads a company's own site: the homepage plus up to 3 linked pages that describe the product.
// Text only. Every fact the model reports is later checked against exactly this text.

export type Page = { url: string; text: string };

const PICK = /(pricing|product|api|docs|developer|about|features|platform|solutions)/i;
const MAX_BYTES = 1_000_000;
const MAX_PAGES = 4;
const MAX_TOTAL_CHARS = 30_000;
const TIMEOUT_MS = 8_000;

type Fetcher = typeof fetch;

export function sameSite(hostname: string, other: string): boolean {
  const bare = (h: string) => h.replace(/^www\./, "");
  return bare(hostname) === bare(other);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|section|br|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

export function pickLinks(html: string, base: URL): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    let u: URL;
    try { u = new URL(m[1], base); } catch { continue; }
    if (u.protocol !== "https:" || !sameSite(base.hostname, u.hostname) || u.port) continue;
    if (!PICK.test(u.pathname) || u.pathname.split("/").length > 3) continue;
    const clean = `https://${u.hostname}${u.pathname}`;
    if (clean !== base.href && !out.includes(clean)) out.push(clean);
  }
  return out.slice(0, MAX_PAGES - 1);
}

async function getHtml(url: string, hostname: string, fetcher: Fetcher): Promise<{ html: string; finalUrl: URL } | null> {
  try {
    const res = await fetcher(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "call-prep-worker/0.1 (reads public product pages)", accept: "text/html" },
    });
    const finalUrl = new URL(res.url || url);
    // A redirect may not leave the site we were asked to read.
    if (!res.ok || finalUrl.protocol !== "https:" || !sameSite(hostname, finalUrl.hostname)) return null;
    if (!(res.headers.get("content-type") ?? "").includes("text/html")) return null;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return null;
    const html = (await res.text()).slice(0, MAX_BYTES);
    return { html, finalUrl };
  } catch {
    return null;
  }
}

export async function readSite(hostname: string, fetcher: Fetcher = fetch): Promise<Page[]> {
  // One retry: heavy homepages behind a redirect sometimes miss the first timeout.
  const home = (await getHtml(`https://${hostname}/`, hostname, fetcher)) ?? (await getHtml(`https://${hostname}/`, hostname, fetcher));
  if (!home) return [];
  const pages: Page[] = [{ url: home.finalUrl.href, text: htmlToText(home.html) }];
  const links = pickLinks(home.html, home.finalUrl);
  const rest = await Promise.all(links.map((u) => getHtml(u, hostname, fetcher)));
  for (const r of rest) if (r) pages.push({ url: r.finalUrl.href, text: htmlToText(r.html) });
  let budget = MAX_TOTAL_CHARS;
  return pages.map((p) => {
    const text = p.text.slice(0, Math.max(0, budget));
    budget -= text.length;
    return { ...p, text };
  }).filter((p) => p.text.length > 0);
}
