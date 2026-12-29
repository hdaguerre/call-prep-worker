// The fit score is decided here, in code, from facts that already passed the quote check.
// Rubric (max 100):
//   generative media is the product, not a side feature ........ 35
//   each Runware modality their product touches ................ 10 (max 30)
//   public API or developers as users ........................... 10
//   usage-based pricing (per image, second, credit) ............. 10
//   scale claim ("millions of ...") ............................. 5
//   enterprise plan or sales motion ............................. 5
//   mentions a media model or provider on the site ............. 5
// API, pricing, scale, enterprise and provider points only count once some generative media is found:
// they measure the volume of that use, not the company's size.
// A company that sells inference and has no gen-media product of its own is a competitor or partner: scored 0.
// One that does both (its own gen-media app plus a model API) is a hybrid: scored as a buyer, flagged to qualify first.
// A model lab (trains its own foundation models and sells API access to them) is a competitor or partner: scored 0,
// even when it also ships an app on top.
import type { Facts, Modality } from "./types";

// A mention, not proof of use. General AI vendors (OpenAI, Anthropic, Google) are left out: they mostly show up as integrations.
export const PROVIDERS = [
  "DALL-E", "DALL·E", "GPT-4o", "Replicate", "fal.ai", "Stability AI", "Stable Diffusion", "SDXL",
  "Midjourney", "ElevenLabs", "Runway", "Flux", "FLUX", "Black Forest Labs", "Kling", "Wan", "Veo", "Imagen",
  "Ideogram", "Recraft", "Luma", "Pika", "Hailuo", "Seedance", "Seedream",
];

// The company's own name on its own site isn't a provider it uses: elevenlabs.io naming ElevenLabs.
export function providersMentioned(corpus: string, hostname = ""): string[] {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const own = key(hostname.replace(/^www\./, ""));
  const found = new Set<string>();
  for (const p of PROVIDERS) {
    if (own && own.startsWith(key(p))) continue;
    const re = new RegExp(`(^|[^A-Za-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9]|$)`);
    if (re.test(corpus)) found.add(p === "DALL·E" ? "DALL-E" : p === "FLUX" ? "Flux" : p);
  }
  return [...found];
}

export const LEAD_WITH: Record<Modality, string> = {
  image_generation: "Image generation (FLUX and open models, one request shape)",
  image_editing: "Image editing: instruction edits, inpainting, outpainting",
  video: "Video generation (Wan, Kling and others through one API)",
  audio: "Audio generation: voice, music, lip sync",
  llm: "LLMs with structured outputs, on the same key",
  "3d": "3D asset generation",
  media_processing: "Media processing: upscaling, background removal",
  moderation: "Media analysis and safety: moderation, age verification",
};

export const BUYING_GROUP: Record<Modality, string[]> = {
  image_generation: ["CTO or VP Engineering", "Head of ML / AI", "Product lead for the generation feature"],
  image_editing: ["Product lead for editing tools", "Head of ML / AI"],
  video: ["Head of ML / AI", "Infra or platform lead (GPU spend)"],
  audio: ["Product lead for voice/audio", "Head of ML / AI"],
  llm: ["Engineering lead for AI features"],
  "3d": ["Product lead for 3D", "Head of ML / AI"],
  media_processing: ["Product lead for the editor", "Engineering lead"],
  moderation: ["Trust & Safety lead", "Compliance"],
};

const OPENER: Record<Modality, string> = {
  image_generation: "they generate images inside the product; ask how they weigh cost per image against latency at their volume",
  image_editing: "editing runs on every user action; ask what a slow or failed edit costs them in retention",
  video: "video is their most expensive modality; ask how they pick models when quality, seconds and price all move",
  audio: "voice or lip sync is in the product; ask how many providers they stitch together today",
  llm: "they run LLM features too; ask whether text and media sit on separate vendors and keys",
  "3d": "3D generation is in the product; ask what they use for it today and what breaks",
  media_processing: "post-processing (upscale, background removal) is in the flow; ask who runs those models",
  moderation: "they moderate user media; ask how they handle it at upload volume",
};

export type Score = { score: number; kind: "buyer" | "hybrid" | "inference seller" | "model lab"; reason: string; leadWith: string[]; buyingGroup: string[]; opener: string | null };

export function score(f: Facts, providers: string[]): Score {
  if (f.own_models.some((o) => o.trains_own)) {
    return { score: 0, kind: "model lab", reason: "trains and sells its own models: a competitor or partner, not a buyer", leadWith: [], buyingGroup: [], opener: null };
  }
  const seller = f.sells_inference.some((s) => s.is_seller);
  if (seller && !f.core_gen_media.some((c) => c.is_core)) {
    return { score: 0, kind: "inference seller", reason: "sells inference itself: a competitor or partner, not a buyer", leadWith: [], buyingGroup: [], opener: null };
  }
  const parts: [number, string][] = [];
  const core = f.core_gen_media.some((c) => c.is_core);
  if (core) parts.push([35, "generative media is the product"]);
  const mods = [...new Set(f.modalities.map((m) => m.modality))];
  if (mods.length) parts.push([Math.min(30, mods.length * 10), `${mods.length} modalit${mods.length === 1 ? "y" : "ies"}`]);
  const anyGenMedia = core || mods.length > 0;
  const kinds = new Set(anyGenMedia ? f.volume.map((v) => v.kind) : []);
  if (kinds.has("public_api") || kinds.has("developers")) parts.push([10, "API or developer users"]);
  if (kinds.has("usage_pricing")) parts.push([10, "usage-based pricing"]);
  if (kinds.has("scale_claim")) parts.push([5, "claims scale"]);
  if (kinds.has("enterprise")) parts.push([5, "enterprise motion"]);
  if (anyGenMedia && providers.length) parts.push([5, "media models or providers mentioned on their site"]);
  const total = Math.min(100, parts.reduce((s, [n]) => s + n, 0));
  if (seller) parts.unshift([0, "also resells model access: qualify before pitching"]);
  const reason = parts.length ? parts.map(([n, t]) => (n ? `${t} (+${n})` : t)).join(", ") : "no generative media found on their pages";
  // Without a core signal, a single side-feature modality shouldn't drive the lead.
  const order = mods.slice(0, 2);
  return {
    score: total,
    kind: seller ? "hybrid" : "buyer",
    reason,
    leadWith: order.map((m) => LEAD_WITH[m]),
    buyingGroup: [...new Set(order.flatMap((m) => BUYING_GROUP[m]))],
    opener: order.length ? OPENER[order[0]] : null,
  };
}
