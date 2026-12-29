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
    expect(s.score).toBe(30 + (6 + 12) + 10 + 5 + 4);
    expect(s.leadWith[0]).toMatch(/Image generation/);
    expect(s.opener).toMatch(/Flux/);
    expect(s.opener).toMatch(/per image/);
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
  it("weights each modality once by what it costs to run", () => {
    const mods = (["image_generation", "image_editing", "video", "audio", "video"] as const).map((modality) => ({ modality, quote: q }));
    expect(score({ ...empty, modalities: mods }, []).score).toBe(6 + 4 + 12 + 6);
  });
  it("caps modality points at 35", () => {
    const all = (["image_generation", "image_editing", "video", "audio", "llm", "3d", "media_processing", "moderation"] as const).map((modality) => ({ modality, quote: q }));
    expect(score({ ...empty, modalities: all }, []).score).toBe(35);
  });
  it("ranks a video product above an LLM side feature", () => {
    const core = [{ is_core: true, quote: q }];
    const video = score({ ...empty, core_gen_media: core, modalities: [{ modality: "video", quote: q }] }, []).score;
    const llm = score({ ...empty, core_gen_media: core, modalities: [{ modality: "llm", quote: q }] }, []).score;
    expect(video).toBeGreaterThan(llm);
  });
  it("keeps a core product with a few modalities and no other signal above the fit line", () => {
    const f: Facts = { ...empty, core_gen_media: [{ is_core: true, quote: q }], modalities: [{ modality: "image_generation", quote: q }, { modality: "video", quote: q }, { modality: "image_editing", quote: q }] };
    expect(score(f, []).score).toBeGreaterThanOrEqual(50);
  });
  it("leaves room at the top: every volume signal and one named model is not 100", () => {
    const f: Facts = {
      ...empty,
      core_gen_media: [{ is_core: true, quote: q }],
      modalities: [{ modality: "video", quote: q }, { modality: "image_generation", quote: q }, { modality: "audio", quote: q }],
      volume: (["public_api", "usage_pricing", "scale_claim", "enterprise"] as const).map((kind) => ({ kind, quote: q })),
    };
    expect(score(f, ["Veo"]).score).toBe(30 + 24 + 10 + 5 + 5 + 5 + 4);
  });
});

describe("rubric guards", () => {
  it("writes a reason the page can split into one row per point", () => {
    const f: Facts = {
      ...empty,
      core_gen_media: [{ is_core: true, quote: q }],
      modalities: [{ modality: "video", quote: q }, { modality: "audio", quote: q }],
      volume: (["public_api", "usage_pricing", "scale_claim", "enterprise"] as const).map((kind) => ({ kind, quote: q })),
      sells_inference: [{ is_seller: true, quote: q }],
    };
    for (const p of score(f, ["fal.ai", "Kling"]).reason.split(", ")) expect(p).toMatch(/^[^,]+ \(\+\d+\)$|^also resells model access: qualify before pitching$/);
  });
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
    expect(s.score).toBe(30 + 4);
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
    expect(score(f, ["Runway"]).reason).toContain("names 1 media model or provider on their site (+4)");
  });
  it("grades the vendor signal: a named reseller beats several models beats one", () => {
    const f: Facts = { ...empty, core_gen_media: [{ is_core: true, quote: q }] };
    expect(score(f, ["Kling", "Veo"]).reason).toContain("names 2 media models or providers on their site (+6)");
    expect(score(f, ["Kling", "Veo", "Wan"]).reason).toContain("names 3 media models or providers on their site (+8)");
    expect(score(f, ["Kling", "fal.ai"]).reason).toContain("names a reseller platform on their site: fal.ai (+10)");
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

describe("opener", () => {
  const video = (quote = q): Facts => ({ ...empty, core_gen_media: [{ is_core: true, quote: q }], modalities: [{ modality: "video", quote }] });

  it("names a reseller platform first: they already buy inference somewhere", () => {
    const o = score(video(), ["Kling", "fal.ai", "Veo"]).opener!;
    expect(o).toMatch(/fal\.ai/);
    expect(o).toMatch(/per second of video/);
    expect(o).not.toMatch(/Kling/);
  });
  it("lists the model families they name, at most three", () => {
    const o = score(video(), ["Kling", "Veo", "Seedance", "Seedream", "Wan"]).opener!;
    expect(o).toMatch(/Kling, Veo, Seedance and 2 more/);
    expect(o).toMatch(/several model vendors/);
  });
  it("joins two names with 'and'", () => {
    expect(score(video(), ["Kling", "Veo"]).opener).toMatch(/Kling and Veo/);
  });
  it("asks who serves a single named model", () => {
    const o = score(video(), ["Veo"]).opener!;
    expect(o).toMatch(/names Veo/);
    expect(o).toMatch(/who serves it/);
  });
  it("quotes their own words for the lead modality when no model is named", () => {
    const o = score(video("Turn a single photo into a lifelike talking video."), []).opener!;
    expect(o).toContain("\u201cTurn a single photo into a lifelike talking video.\u201d");
    expect(o).toMatch(/per second of video/);
  });
  it("shortens a long quote at a word boundary", () => {
    const long = "word ".repeat(40).trim();
    const o = score(video(long), []).opener!;
    expect(o).toMatch(/word\u2026\u201d/);
    expect(o.length).toBeLessThan(260);
  });
  it("gives two video companies with different facts different openers", () => {
    const a = score(video("AI ads that win."), ["Kling", "Veo"]).opener;
    const b = score(video("Turn text into avatar videos."), []).opener;
    expect(a).not.toBe(b);
  });
  it("opens on their own words even when it names vendors", () => {
    const a = score(video("AI ads that win."), ["Kling", "Veo"]).opener!;
    const b = score(video("Avatar videos from text."), ["Kling", "Runway"]).opener!;
    expect(a).toMatch(/^\u201cAI ads that win\.\u201d/);
    expect(b).toMatch(/^\u201cAvatar videos from text\.\u201d/);
    expect(score(video("AI ads that win."), ["fal.ai"]).opener).toMatch(/^\u201cAI ads that win\.\u201d.*fal\.ai/);
  });
  it("prefers what they ship over a modality quote as the anchor", () => {
    const f: Facts = { ...video("Seedance 2.6 4k"), what_they_ship: [{ claim: "an editor", quote: "The agentic video editor." }] };
    const o = score(f, ["Kling", "Veo"]).opener!;
    expect(o).toMatch(/^\u201cThe agentic video editor\.\u201d/);
    expect(o).not.toMatch(/Seedance 2\.6/);
  });
  it("uses the unit of the lead modality", () => {
    const img: Facts = { ...empty, core_gen_media: [{ is_core: true, quote: q }], modalities: [{ modality: "image_generation", quote: q }] };
    expect(score(img, []).opener).toMatch(/per image/);
  });
});
