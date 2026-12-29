import { describe, it, expect } from "vitest";
import { score, providersMentioned } from "../src/score";
import type { Facts } from "../src/types";

const q = "quoted words";
const empty: Facts = { what_they_ship: [], core_gen_media: [], modalities: [], volume: [], sells_inference: [], own_models: [] };

describe("score", () => {
  it("scores a core gen-media product with an API and usage pricing high", () => {
    const f: Facts = {
      ...empty,
      core_gen_media: [{ is_core: true, quote: q }],
      modalities: [{ modality: "image_generation", quote: q }, { modality: "video", quote: q }],
      volume: [{ kind: "public_api", quote: q }, { kind: "usage_pricing", quote: q }],
    };
    const s = score(f, ["Flux"]);
    expect(s.score).toBe(35 + 20 + 10 + 10 + 5);
    expect(s.leadWith[0]).toMatch(/Image generation/);
    expect(s.opener).toMatch(/cost per image/);
  });
  it("keeps a side AI feature under the 50 line", () => {
    const f: Facts = { ...empty, core_gen_media: [{ is_core: false, quote: q }], modalities: [{ modality: "llm", quote: q }], volume: [{ kind: "enterprise", quote: q }] };
    expect(score(f, []).score).toBeLessThan(50);
  });
  it("gives zero and no opener when nothing was found", () => {
    const s = score(empty, []);
    expect(s.score).toBe(0);
    expect(s.opener).toBeNull();
  });
  it("counts each modality once and caps at 30", () => {
    const mods = (["image_generation", "image_editing", "video", "audio", "video"] as const).map((modality) => ({ modality, quote: q }));
    expect(score({ ...empty, modalities: mods }, []).score).toBe(30);
  });
});

describe("rubric guards", () => {
  it("ignores volume and provider points when no generative media was found", () => {
    const f: Facts = { ...empty, volume: [{ kind: "public_api", quote: q }, { kind: "usage_pricing", quote: q }, { kind: "enterprise", quote: q }] };
    expect(score(f, ["Claude"]).score).toBe(0);
  });
  it("flags an inference seller as a competitor or partner, not a buyer", () => {
    const f: Facts = { ...empty, core_gen_media: [{ is_core: false, quote: q }], modalities: [{ modality: "video", quote: q }], sells_inference: [{ is_seller: true, quote: q }] };
    const s = score(f, []);
    expect(s.kind).toBe("inference seller");
    expect(s.score).toBe(0);
  });
  it("scores a gen-media app that also resells models as a hybrid buyer", () => {
    const f: Facts = { ...empty, core_gen_media: [{ is_core: true, quote: q }], modalities: [{ modality: "image_editing", quote: q }], sells_inference: [{ is_seller: true, quote: q }] };
    const s = score(f, []);
    expect(s.kind).toBe("hybrid");
    expect(s.score).toBe(45);
    expect(s.reason).toMatch(/^also resells model access/);
  });
});

describe("providersMentioned", () => {
  it("matches whole words only", () => {
    expect(providersMentioned("Built on FLUX and ElevenLabs. Influx of users. Swan lake.")).toEqual(["ElevenLabs", "Flux"]);
  });
  it("ignores general AI vendors: a mention is usually an integration, not what runs their media", () => {
    expect(providersMentioned("Use our MCP in Claude and ChatGPT. Works with OpenAI, Anthropic and Gemini.")).toEqual([]);
  });
  it("words the score reason as a mention, not as usage", () => {
    const f: Facts = { ...empty, core_gen_media: [{ is_core: true, quote: q }] };
    expect(score(f, ["Runway"]).reason).toContain("media models or providers mentioned on their site (+5)");
  });
  it("does not count the company's own name as a provider it uses", () => {
    expect(providersMentioned("Built on ElevenLabs. Pair it with Runway.", "elevenlabs.io")).toEqual(["Runway"]);
    expect(providersMentioned("Runway Gen-4 and Flux inside.", "www.runwayml.com")).toEqual(["Flux"]);
  });
});

describe("model labs", () => {
  it("flags a company that trains and sells its own models, even with a gen-media product", () => {
    const f: Facts = {
      ...empty,
      core_gen_media: [{ is_core: true, quote: q }],
      modalities: [{ modality: "audio", quote: q }],
      volume: [{ kind: "public_api", quote: q }],
      own_models: [{ trains_own: true, quote: q }],
    };
    const s = score(f, []);
    expect(s.kind).toBe("model lab");
    expect(s.score).toBe(0);
    expect(s.opener).toBeNull();
  });
});
