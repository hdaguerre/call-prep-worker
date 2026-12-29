// Assembles a brief: read the site, extract facts, drop unquoted ones, score in code.
import { readSite } from "./fetch";
import { extractFacts } from "./facts";
import { keepQuoted } from "./validate";
import { providersMentioned, score } from "./score";
import type { Facts } from "./types";

export type Brief = {
  hostname: string;
  createdAt: string;
  pages: string[];
  facts: Facts;
  dropped: number;
  providers: string[];
  fit: ReturnType<typeof score>;
  hubspotPreview: Record<string, string | number>;
  usage: { model: string; tokens: number; costUsd: number | null };
};

// gate is asked once the site has been read, right before the model call; false stops the brief there.
// It keeps the daily cap from being used up by domains that never reach the model.
export async function buildBrief(
  hostname: string,
  env: { OPENROUTER_API_KEY: string; MODEL: string },
  fetcher: typeof fetch = fetch,
  gate?: () => Promise<boolean>,
): Promise<Brief | { error: string; capped?: true }> {
  const { pages, blocked } = await readSite(hostname, fetcher);
  if (blocked) return { error: `${hostname} blocks automated readers, so there's no brief. Try a company whose site allows them.` };
  if (!pages.length) return { error: `Couldn't read https://${hostname}/ (no HTML page, or it redirects off-site).` };
  if (gate && !(await gate())) return { error: "Daily limit reached.", capped: true };
  const corpus = pages.map((p) => p.text).join("\n");
  const { facts: rawFacts, usage } = await extractFacts(hostname, pages, env.OPENROUTER_API_KEY, env.MODEL, fetcher);
  let dropped = 0;
  const keep = <T extends { quote: string }>(xs: T[]) => { const r = keepQuoted(xs, corpus); dropped += r.dropped.length; return r.kept; };
  const facts: Facts = {
    what_they_ship: keep(rawFacts.what_they_ship),
    core_gen_media: keep(rawFacts.core_gen_media),
    modalities: keep(rawFacts.modalities),
    volume: keep(rawFacts.volume),
    sells_inference: keep(rawFacts.sells_inference),
    own_models: keep(rawFacts.own_models),
  };
  const providers = providersMentioned(corpus, hostname);
  const fit = score(facts, providers);
  return {
    hostname,
    createdAt: new Date().toISOString(),
    pages: pages.map((p) => p.url),
    facts,
    dropped,
    providers,
    fit,
    hubspotPreview: {
      domain: hostname,
      gen_media_modalities: [...new Set(facts.modalities.map((m) => m.modality))].join(";"),
      fit_score: fit.score,
      fit_reason: fit.reason,
      providers_mentioned: providers.join(";"),
      brief_generated_at: new Date().toISOString().slice(0, 10),
    },
    usage: { model: env.MODEL, ...usage },
  };
}
