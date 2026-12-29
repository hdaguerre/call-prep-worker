import { describe, it, expect } from "vitest";
import { buildBrief } from "../src/brief";

const env = { OPENROUTER_API_KEY: "unused", MODEL: "unused" };
const answering = (status: number): typeof fetch => (async () => new Response("Access Denied", { status, headers: { "content-type": "text/html" } })) as any;

describe("buildBrief errors", () => {
  it("says plainly when a site blocks automated readers", async () => {
    expect(await buildBrief("adobe.com", env, answering(403))).toEqual({
      error: "adobe.com blocks automated readers, so there's no brief. Try a company whose site allows them.",
    });
  });
  it("keeps the general message when the site can't be read for another reason", async () => {
    const r = await buildBrief("a.com", env, answering(404));
    expect(r).toEqual({ error: "Couldn't read https://a.com/ (no HTML page, or it redirects off-site)." });
  });
});
