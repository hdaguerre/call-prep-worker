// The fit score is decided here, in code, from facts that already passed the quote check.
// Rubric (max 100). Signals nearly every gen-media company shows (API, pricing, scale, enterprise) are worth little;
// the ones that separate accounts (what they run, how many vendors they already juggle) are worth more, so it ranks.
//   generative media is the product, not a side feature ........ 30
//   modalities, weighted by what a call costs to run ........... max 35
//     video 12, audio 6, image generation 6, 3D 5, image editing 4, LLM 2, media processing 2, moderation 2
//   public API or developers as users ........................... 10
//   usage-based pricing (per image, second, credit) ............. 5
//   scale claim ("millions of ...") ............................. 5
//   enterprise plan or sales motion ............................. 5
//   vendors named on the site: 1 → 4, 2 → 6, 3+ → 8, a reseller platform (fal.ai, Replicate) → 10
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

// The opener is built from this company's own checked facts, so two video apps don't get the same line.
// Priority: a reseller platform they name, then the model families they name, then their own words.
const PLATFORMS = new Set(["fal.ai", "Replicate"]);

const UNIT: Record<Modality, string> = {
  image_generation: "per image", image_editing: "per edit", video: "per second of video", audio: "per minute of audio",
  llm: "per million tokens", "3d": "per asset", media_processing: "per processed image", moderation: "per checked upload",
};

const ASK: Record<Modality, string> = {
  image_generation: "ask how they weigh cost per image against latency at their volume",
  image_editing: "ask what a slow or failed edit costs them, and what they pay per edit",
  video: "ask what they pay per second of video today, and how they pick models when quality and price move",
  audio: "ask how many voice providers they stitch together, and what they pay per minute of audio",
  llm: "ask whether text and media sit on separate vendors, and what they pay per million tokens",
  "3d": "ask what they use for 3D today and what they pay per asset",
  media_processing: "ask who runs those models for them and what they pay per processed image",
  moderation: "ask how they check uploads at volume, and what it costs per checked upload",
};

const names = (xs: string[]) => {
  const shown = xs.slice(0, 3);
  const rest = xs.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0];
};

const shorten = (s: string, max = 110) => {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : max).replace(/[\s,.;:]+$/, "")}\u2026`;
};

function opener(lead: Modality, f: Facts, providers: string[]): string {
  const quote = f.what_they_ship[0]?.quote ?? f.modalities.find((m) => m.modality === lead)?.quote;
  // Their own words come first, so the line can only belong to this company.
  const own = quote ? `\u201c${shorten(quote, 90)}\u201d, and ` : "";
  const platform = providers.find((p) => PLATFORMS.has(p));
  if (platform) {
    return `${own}they name ${platform} on their site, so they already buy inference through a platform; ask what they pay ${UNIT[lead]} there, and what switching would take`;
  }
  if (providers.length > 1) {
    return `${own}their site names ${names(providers)}, so they already juggle several model vendors; ask how many keys and invoices that is today, and what they pay ${UNIT[lead]}`;
  }
  if (providers.length === 1) {
    return `${own}their site names ${providers[0]}; ask who serves it for them today and what they pay ${UNIT[lead]}`;
  }
  return quote ? `their site says \u201c${shorten(quote)}\u201d; ${ASK[lead]}` : ASK[lead];
}

// What a call costs to run, roughly: video is the most expensive thing an inference API serves.
const WEIGHT: Record<Modality, number> = {
  video: 12, audio: 6, image_generation: 6, "3d": 5, image_editing: 4, llm: 2, media_processing: 2, moderation: 2,
};

// A mention, not proof of use, but a reseller they name is a displacement opening, and several names mean several vendors.
function vendorSignal(providers: string[]): [number, string] {
  const platform = providers.find((p) => PLATFORMS.has(p));
  if (platform) return [10, `names a reseller platform on their site: ${platform}`];
  const n = providers.length;
  return [n >= 3 ? 8 : n === 2 ? 6 : 4, `names ${n} media model${n === 1 ? "" : "s"} or provider${n === 1 ? "" : "s"} on their site`];
}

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
  if (core) parts.push([30, "generative media is the product"]);
  const mods = [...new Set(f.modalities.map((m) => m.modality))];
  if (mods.length) parts.push([Math.min(35, mods.reduce((n, m) => n + WEIGHT[m], 0)), `${mods.length} modalit${mods.length === 1 ? "y" : "ies"}${mods.includes("video") ? " with video" : ""}`]);
  const anyGenMedia = core || mods.length > 0;
  const kinds = new Set(anyGenMedia ? f.volume.map((v) => v.kind) : []);
  if (kinds.has("public_api") || kinds.has("developers")) parts.push([10, "API or developer users"]);
  if (kinds.has("usage_pricing")) parts.push([5, "usage-based pricing"]);
  if (kinds.has("scale_claim")) parts.push([5, "claims scale"]);
  if (kinds.has("enterprise")) parts.push([5, "enterprise motion"]);
  if (anyGenMedia && providers.length) parts.push(vendorSignal(providers));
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
    opener: order.length ? opener(order[0], f, providers) : null,
  };
}
