// One Claude call through OpenRouter. The model only reports facts, each with a verbatim quote.
// It never scores: src/score.ts does that after src/validate.ts drops unquoted facts.
import { MODALITIES, VOLUME_KINDS, type Facts } from "./types";
import type { Page } from "./fetch";

const quoted = (extra: Record<string, unknown>, required: string[]) => ({
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    properties: { ...extra, quote: { type: "string", description: "Exact words copied from the pages, 8 to 200 characters." } },
    required: [...required, "quote"],
  },
});

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    what_they_ship: quoted({ claim: { type: "string", description: "One plain sentence about what the company sells." } }, ["claim"]),
    core_gen_media: quoted({ is_core: { type: "boolean" } }, ["is_core"]),
    modalities: quoted({ modality: { type: "string", enum: [...MODALITIES] } }, ["modality"]),
    volume: quoted({ kind: { type: "string", enum: [...VOLUME_KINDS] } }, ["kind"]),
    sells_inference: quoted({ is_seller: { type: "boolean" } }, ["is_seller"]),
    own_models: quoted({ trains_own: { type: "boolean" } }, ["trains_own"]),
  },
  required: ["what_they_ship", "core_gen_media", "modalities", "volume", "sells_inference", "own_models"],
};

const SYSTEM = `You read a company's own web pages and report facts for a sales rep at an AI inference API company.
Rules:
- Every item carries a quote copied character for character from the pages. If you can't quote it, leave it out.
- what_they_ship: at most 2 items.
- core_gen_media: one item. is_core is true only if generating or transforming images, video, audio or 3D with AI is what users come for, not a side feature.
- modalities: at most 8 items, one per modality. Only modalities their product actually uses AI for. image_generation, image_editing, video, audio (voice, music, lip sync), llm (text generation), 3d, media_processing (upscaling, background removal), moderation (moderating user media).
- volume: at most 6 items. public_api (they offer an API), developers (developers are users), usage_pricing (priced per image, second, credit or call), scale_claim (numbers of users or generations), enterprise (enterprise plan or sales).
- sells_inference: one item. is_seller is true only if the company sells model inference, GPU compute or a model API to other companies as its business (an inference provider). A company that uses AI inside its own app is not a seller.
- own_models: one item. trains_own is true only if selling access to the company's own foundation models (an API to models it trained) is its main business, the way a model lab sells its models. It is false when the company's main product is an app or a platform, even if it has a model of its own among others it offers. Fine-tuning for customers, custom models for one client, or running other companies' models doesn't count.
- Report nothing you'd have to guess. Empty arrays are fine.`;

export type Usage = { tokens: number; costUsd: number | null };

export async function extractFacts(hostname: string, pages: Page[], apiKey: string, model: string, fetcher: typeof fetch = fetch): Promise<{ facts: Facts; usage: Usage }> {
  // Two attempts: a 429/5xx or a cut-off JSON answer gets one retry, anything else fails at once.
  // Lists are capped in the prompt and max_tokens leaves room: busy sites (picsart.com) used to cut the reply off.
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await callOnce(hostname, pages, apiKey, model, fetcher);
    } catch (e) {
      lastError = e;
      if (!(e instanceof RetryableError) || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastError;
}

export class RetryableError extends Error {}

async function callOnce(hostname: string, pages: Page[], apiKey: string, model: string, fetcher: typeof fetch): Promise<{ facts: Facts; usage: Usage }> {
  const body = pages.map((p) => `### ${p.url}\n${p.text}`).join("\n\n");
  const res = await fetcher("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "x-title": "call-prep-worker" },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 4000,
      usage: { include: true },
      response_format: { type: "json_schema", json_schema: { name: "facts", strict: true, schema: SCHEMA } },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `Company: ${hostname}\n\nPages:\n\n${body}` },
      ],
    }),
  });
  if (res.status === 429 || res.status >= 500) throw new RetryableError(`OpenRouter ${res.status}`);
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data: any = await res.json();
  const raw = data?.choices?.[0]?.message?.content ?? "";
  let facts: Facts;
  try { facts = parseFacts(raw); } catch { throw new RetryableError("Model returned invalid JSON"); }
  return { facts, usage: { tokens: data?.usage?.total_tokens ?? 0, costUsd: data?.usage?.cost ?? null } };
}

export function parseFacts(raw: string): Facts {
  const json = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  const arr = (x: unknown) => (Array.isArray(x) ? x.filter((i) => i && typeof i.quote === "string") : []);
  return {
    what_they_ship: arr(json.what_they_ship).filter((i: any) => typeof i.claim === "string").slice(0, 2),
    core_gen_media: arr(json.core_gen_media).filter((i: any) => typeof i.is_core === "boolean").slice(0, 1),
    modalities: arr(json.modalities).filter((i: any) => (MODALITIES as readonly string[]).includes(i.modality)).slice(0, 8),
    volume: arr(json.volume).filter((i: any) => (VOLUME_KINDS as readonly string[]).includes(i.kind)).slice(0, 6),
    sells_inference: arr(json.sells_inference).filter((i: any) => typeof i.is_seller === "boolean").slice(0, 1),
    own_models: arr(json.own_models).filter((i: any) => typeof i.trains_own === "boolean").slice(0, 1),
  };
}
