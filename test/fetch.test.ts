import { describe, it, expect } from "vitest";
import { readSite, pickLinks, htmlToText } from "../src/fetch";

const html = (body: string) => `<html><head><style>x{}</style><script>evil()</script></head><body>${body}</body></html>`;
type Route = { body?: BodyInit; type?: string; redirect?: string; status?: number };
// Behaves like the platform: with redirect "manual" a 3xx is returned, otherwise it is followed. Records every request.
const fake = (routes: Record<string, Route>, requested: string[] = []): typeof fetch => {
  const go = async (input: any, init?: any): Promise<Response> => {
    const u = String(input);
    requested.push(u);
    const r = routes[u];
    if (!r) return new Response("nope", { status: 404 });
    if (r.redirect) {
      if (init?.redirect === "manual") return new Response(null, { status: 302, headers: { location: r.redirect } });
      return go(new URL(r.redirect, u).href, init);
    }
    const res = new Response(r.body, { status: r.status ?? 200, headers: { "content-type": r.type ?? "text/html" } });
    Object.defineProperty(res, "url", { value: u });
    return res;
  };
  return go as any;
};

describe("site reading", () => {
  it("strips scripts and tags", () => {
    expect(htmlToText(html("<p>Hello <b>world</b></p>"))).toBe("Hello world");
  });
  it("picks same-site product links only", () => {
    const links = pickLinks(
      `<a href="/pricing">p</a><a href="https://evil.com/api">x</a><a href="/blog/post">b</a><a href="http://a.com/docs">h</a><a href="https://www.a.com/about">a</a>`,
      new URL("https://a.com/"),
    );
    expect(links).toEqual(["https://a.com/pricing", "https://www.a.com/about"]);
  });
  it("reads the homepage plus linked product pages", async () => {
    const { pages } = await readSite("a.com", fake({
      "https://a.com/": { body: html(`<p>Home</p><a href="/pricing">p</a>`) },
      "https://a.com/pricing": { body: html("<p>$0.002 per image</p>") },
    }));
    expect(pages.map((p) => p.text)).toEqual(["Home\np", "$0.002 per image"]);
  });
});

describe("redirects", () => {
  const page = { body: html("<p>Landed</p>") };

  it("follows a same-site redirect and reports the final URL", async () => {
    const { pages } = await readSite("a.com", fake({ "https://a.com/": { redirect: "https://www.a.com/en" }, "https://www.a.com/en": page }));
    expect(pages).toEqual([{ url: "https://www.a.com/en", text: "Landed" }]);
  });
  it("resolves a relative redirect", async () => {
    const { pages } = await readSite("a.com", fake({ "https://a.com/": { redirect: "/home" }, "https://a.com/home": page }));
    expect(pages.map((p) => p.url)).toEqual(["https://a.com/home"]);
  });
  it.each([
    ["another site", "https://other.com/"],
    ["plain http", "http://a.com/x"],
    ["a custom port", "https://a.com:8443/"],
    ["an IP address", "https://127.0.0.1/"],
  ])("never requests a redirect to %s", async (_name, target) => {
    const requested: string[] = [];
    const { pages } = await readSite("a.com", fake({ "https://a.com/": { redirect: target }, [target]: page }, requested));
    expect(pages).toEqual([]);
    expect(requested).not.toContain(target);
  });
  it("follows 3 hops but not a 4th", async () => {
    const chain = (n: number) => Object.fromEntries([
      ["https://a.com/", { redirect: "/1" }],
      ...Array.from({ length: n - 1 }, (_, i) => [`https://a.com/${i + 1}`, { redirect: `/${i + 2}` }]),
      [`https://a.com/${n}`, page],
    ]);
    expect((await readSite("a.com", fake(chain(3)))).pages).toHaveLength(1);
    expect((await readSite("a.com", fake(chain(4)))).pages).toEqual([]);
  });
});

describe("hostile pages", () => {
  it("stops reading the body at 1 MB and cancels the stream", async () => {
    let sent = 0;
    let cancelled = false;
    const chunk = new TextEncoder().encode("a".repeat(64_000));
    const body = new ReadableStream({
      pull(c) { if (sent >= 5_000_000) return c.close(); sent += chunk.length; c.enqueue(chunk); },
      cancel() { cancelled = true; },
    });
    const { pages } = await readSite("a.com", fake({ "https://a.com/": { body } }));
    expect(pages).toHaveLength(1);
    expect(sent).toBeLessThan(1_300_000);
    expect(cancelled).toBe(true);
  });
  it.each(["<script>", "<!--", "<", "<a"])("strips 100 KB of unclosed %s in linear time", (piece) => {
    const input = "<p>Hi</p>" + piece.repeat(100_000 / piece.length);
    const start = performance.now();
    htmlToText(input);
    expect(performance.now() - start).toBeLessThan(150);
  });
  it("drops the contents of an unclosed script", () => {
    expect(htmlToText("<p>Hi</p><script>evil()")).toBe("Hi");
  });
  it("keeps a bare less-than sign as text", () => {
    expect(htmlToText("<p>latency < 1s, always</p><p>ok</p>")).toBe("latency < 1s, always\nok");
  });
  it("stops collecting links once it has enough", () => {
    const many = Array.from({ length: 40_000 }, (_, i) => `<a href="/api${i}">`).join("");
    const start = performance.now();
    expect(pickLinks(many, new URL("https://a.com/"))).toHaveLength(3);
    expect(performance.now() - start).toBeLessThan(150);
  });
});

describe("blocked sites", () => {
  it.each([401, 403, 429])("reports a homepage that answers %i as blocked", async (status) => {
    const site = await readSite("a.com", fake({ "https://a.com/": { body: "Access Denied", status } }));
    expect(site).toEqual({ pages: [], blocked: true });
  });
  it("does not call a missing page blocked", async () => {
    expect(await readSite("a.com", fake({}))).toEqual({ pages: [], blocked: false });
  });
});
