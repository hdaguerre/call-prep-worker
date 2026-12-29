import { describe, it, expect } from "vitest";
import { readSite, pickLinks, htmlToText } from "../src/fetch";

const html = (body: string) => `<html><head><style>x{}</style><script>evil()</script></head><body>${body}</body></html>`;
const fake = (routes: Record<string, { body: string; url?: string; type?: string }>): typeof fetch =>
  (async (input: any) => {
    const u = String(input);
    const r = routes[u];
    if (!r) return new Response("nope", { status: 404 });
    const res = new Response(r.body, { headers: { "content-type": r.type ?? "text/html" } });
    Object.defineProperty(res, "url", { value: r.url ?? u });
    return res;
  }) as any;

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
  it("refuses a homepage that redirects off-site", async () => {
    const pages = await readSite("a.com", fake({ "https://a.com/": { body: html("hi"), url: "https://other.com/" } }));
    expect(pages).toEqual([]);
  });
  it("reads the homepage plus linked product pages", async () => {
    const pages = await readSite("a.com", fake({
      "https://a.com/": { body: html(`<p>Home</p><a href="/pricing">p</a>`) },
      "https://a.com/pricing": { body: html("<p>$0.002 per image</p>") },
    }));
    expect(pages.map((p) => p.text)).toEqual(["Home\np", "$0.002 per image"]);
  });
});
