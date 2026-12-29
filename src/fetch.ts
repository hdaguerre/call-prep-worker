// Reads a company's own site: the homepage plus up to 3 linked pages that describe the product.
// Text only. Every fact the model reports is later checked against exactly this text.

import { parseHostname } from "./domain";

export type Page = { url: string; text: string };

const PICK = /(pricing|product|api|docs|developer|about|features|platform|solutions)/i;
const MAX_BYTES = 1_000_000;
const MAX_PAGES = 4;
const MAX_TOTAL_CHARS = 30_000;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;

type Fetcher = typeof fetch;

export function sameSite(hostname: string, other: string): boolean {
  const bare = (h: string) => h.replace(/^www\./, "");
  return bare(hostname) === bare(other);
}

const SKIPPED = new Set(["script", "style", "noscript", "svg", "template"]);
const LINE_ENDS = /^\/(p|div|li|h[1-6]|section|br|tr)$/;

// One forward pass, never rescanning: a hostile page can't make this quadratic the way lazy regexes can.
function stripTags(html: string): string {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) return out + html.slice(i);
    out += html.slice(i, lt);
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end === -1) return out;
      out += " ";
      i = end + 3;
      continue;
    }
    if (!/[a-z\/!?]/i.test(html.charAt(lt + 1))) {
      out += "<";
      i = lt + 1;
      continue;
    }
    const gt = html.indexOf(">", lt);
    if (gt === -1) return out;
    const name = (/^\/?[a-z][a-z0-9-]*/i.exec(html.slice(lt + 1, Math.min(gt, lt + 40)))?.[0] ?? "").toLowerCase();
    out += LINE_ENDS.test(name) ? "\n" : " ";
    i = gt + 1;
    if (SKIPPED.has(name) && html[gt - 1] !== "/") {
      const close = new RegExp(`</${name}`, "gi");
      close.lastIndex = i;
      const m = close.exec(html);
      if (!m) return out;
      i = m.index;
    }
  }
  return out;
}

export function htmlToText(html: string): string {
  return stripTags(html)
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
    if (out.length === MAX_PAGES - 1) break;
  }
  return out;
}

// Redirects are followed by hand so every hop is checked before it is requested, not after.
async function fetchSameSite(url: string, hostname: string, fetcher: Fetcher): Promise<{ res: Response; finalUrl: URL } | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let next = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (next.protocol !== "https:" || next.port || !parseHostname(next.hostname).ok || !sameSite(hostname, next.hostname)) return null;
    const res = await fetcher(next.href, {
      redirect: "manual",
      signal,
      headers: { "user-agent": "call-prep-worker/0.1 (reads public product pages)", accept: "text/html" },
    });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location) return { res, finalUrl: next };
    await res.body?.cancel();
    next = new URL(location, next);
  }
  return null;
}

// Content-Length can be missing or wrong, so the cap is enforced while reading.
async function readCapped(body: ReadableStream<Uint8Array>): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let left = MAX_BYTES;
  while (left > 0) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value.subarray(0, left), { stream: true });
    left -= value.length;
  }
  await reader.cancel();
  return text;
}

// Bot protection usually answers 401, 403 or 429: worth telling apart from a site that simply has no page.
const BLOCKED = new Set([401, 403, 429]);

type Got = { html: string; finalUrl: URL } | { blocked: boolean };

async function getHtml(url: string, hostname: string, fetcher: Fetcher): Promise<Got> {
  try {
    const got = await fetchSameSite(url, hostname, fetcher);
    if (!got) return { blocked: false };
    const { res, finalUrl } = got;
    const isHtml = (res.headers.get("content-type") ?? "").includes("text/html");
    const tooBig = Number(res.headers.get("content-length") ?? 0) > MAX_BYTES;
    if (!res.ok || !isHtml || tooBig || !res.body) {
      await res.body?.cancel();
      return { blocked: BLOCKED.has(res.status) };
    }
    return { html: await readCapped(res.body), finalUrl };
  } catch {
    return { blocked: false };
  }
}

export type Site = { pages: Page[]; blocked: boolean };

export async function readSite(hostname: string, fetcher: Fetcher = fetch): Promise<Site> {
  // One retry, except when the site blocked us: heavy homepages behind a redirect sometimes miss the first timeout.
  let home = await getHtml(`https://${hostname}/`, hostname, fetcher);
  if (!("html" in home) && !home.blocked) home = await getHtml(`https://${hostname}/`, hostname, fetcher);
  if (!("html" in home)) return { pages: [], blocked: home.blocked };
  const pages: Page[] = [{ url: home.finalUrl.href, text: htmlToText(home.html) }];
  const links = pickLinks(home.html, home.finalUrl);
  const rest = await Promise.all(links.map((u) => getHtml(u, hostname, fetcher)));
  for (const r of rest) if ("html" in r) pages.push({ url: r.finalUrl.href, text: htmlToText(r.html) });
  let budget = MAX_TOTAL_CHARS;
  return {
    pages: pages.map((p) => {
      const text = p.text.slice(0, Math.max(0, budget));
      budget -= text.length;
      return { ...p, text };
    }).filter((p) => p.text.length > 0),
    blocked: false,
  };
}
