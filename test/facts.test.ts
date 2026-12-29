import { describe, it, expect } from "vitest";
import { extractFacts, parseFacts } from "../src/facts";

const good = JSON.stringify({ what_they_ship: [], core_gen_media: [], modalities: [], volume: [], sells_inference: [], own_models: [] });
const reply = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 10, cost: 0.001 } }), { status });

function scripted(responses: Response[]) {
  let calls = 0;
  const f = (async () => responses[calls++]) as unknown as typeof fetch;
  return { f, calls: () => calls };
}

describe("extractFacts retries", () => {
  it("retries once on cut-off JSON, then succeeds", async () => {
    const s = scripted([reply('{"what_they_ship": [{"claim": "x'), reply(good)]);
    const r = await extractFacts("a.com", [{ url: "https://a.com/", text: "t" }], "k", "m", s.f);
    expect(s.calls()).toBe(2);
    expect(r.usage.tokens).toBe(10);
  });
  it("retries once on 429 and gives up after the second failure", async () => {
    const s = scripted([new Response("slow down", { status: 429 }), new Response("slow down", { status: 429 })]);
    await expect(extractFacts("a.com", [{ url: "https://a.com/", text: "t" }], "k", "m", s.f)).rejects.toThrow(/429/);
    expect(s.calls()).toBe(2);
  });
  it("does not retry a 401", async () => {
    const s = scripted([new Response("bad key", { status: 401 })]);
    await expect(extractFacts("a.com", [{ url: "https://a.com/", text: "t" }], "k", "m", s.f)).rejects.toThrow(/401/);
    expect(s.calls()).toBe(1);
  });
});

describe("parseFacts", () => {
  it("keeps one own_models item with a boolean", () => {
    const raw = JSON.stringify({ own_models: [{ trains_own: true, quote: "We build our own foundational models" }, { trains_own: false, quote: "second" }] });
    expect(parseFacts(raw).own_models).toEqual([{ trains_own: true, quote: "We build our own foundational models" }]);
  });
});

describe("reply size", () => {
  it("leaves room for a long answer", async () => {
    let sent: any;
    const f = (async (_u: any, init: any) => { sent = JSON.parse(init.body); return reply(good); }) as unknown as typeof fetch;
    await extractFacts("a.com", [{ url: "https://a.com/", text: "t" }], "k", "m", f);
    expect(sent.max_tokens).toBe(4000);
    expect(sent.messages[0].content).toMatch(/modalities: at most 8 items/);
    expect(sent.messages[0].content).toMatch(/volume: at most 6 items/);
  });
  it("keeps at most 8 modalities and 6 volume signals", () => {
    const many = (n: number, f: (i: number) => object) => Array.from({ length: n }, (_, i) => f(i));
    const raw = JSON.stringify({
      modalities: many(12, (i) => ({ modality: "video", quote: `q${i}` })),
      volume: many(10, (i) => ({ kind: "enterprise", quote: `q${i}` })),
    });
    const facts = parseFacts(raw);
    expect(facts.modalities).toHaveLength(8);
    expect(facts.volume).toHaveLength(6);
  });
});
