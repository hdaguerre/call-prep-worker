// Every brief is kept, with no expiry, and only the owner can read them back.
// run:<host>:<inverted time> holds a full brief; domain:<host> holds the latest run's summary, so a list
// of domains is one KV list call with no per-domain reads.
import type { Brief } from "./brief";

export type RunBy = "owner" | "visitor";
export type RunSummary = { key: string; createdAt: string; score: number; kind: Brief["fit"]["kind"]; by: RunBy };
export type DomainSummary = { host: string; createdAt: string; score: number; kind: Brief["fit"]["kind"]; by: RunBy; runs: number };

const RUN_KEY = /^run:[a-z0-9.-]+:\d{13}(-[0-9a-f]{6})?$/; // the suffix arrived later; older runs lack it
const MAX_TIME = 9_999_999_999_999;

// KV lists keys in ascending order, so an inverted timestamp puts the newest run first. The random suffix keeps
// two runs saved in the same millisecond from overwriting each other.
const runKey = (host: string, at: number) => {
  const suffix = [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `run:${host}:${String(MAX_TIME - at).padStart(13, "0")}-${suffix}`;
};

export async function saveRun(kv: KVNamespace, by: RunBy, brief: Brief): Promise<string> {
  const key = runKey(brief.hostname, Date.now());
  const summary = { createdAt: brief.createdAt, score: brief.fit.score, kind: brief.fit.kind, by };
  await kv.put(key, JSON.stringify(brief), { metadata: summary });
  // Read-then-write: two runs of one domain at the same instant could undercount by one. Fine for a run counter.
  const prev = await kv.get<DomainSummary>(`domain:${brief.hostname}`, "json");
  const domain: DomainSummary = { host: brief.hostname, ...summary, runs: (prev?.runs ?? 0) + 1 };
  await kv.put(`domain:${brief.hostname}`, JSON.stringify(domain), { metadata: domain });
  return key;
}

async function listAll<T>(kv: KVNamespace, prefix: string): Promise<{ name: string; metadata: T }[]> {
  const out: { name: string; metadata: T }[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list<T>({ prefix, cursor });
    for (const k of page.keys) if (k.metadata) out.push({ name: k.name, metadata: k.metadata });
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

export async function listDomains(kv: KVNamespace): Promise<DomainSummary[]> {
  const all = await listAll<DomainSummary>(kv, "domain:");
  return all.map((k) => k.metadata).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listRuns(kv: KVNamespace, host: string): Promise<RunSummary[]> {
  const all = await listAll<Omit<RunSummary, "key">>(kv, `run:${host}:`);
  return all.map((k) => ({ key: k.name, ...k.metadata }));
}

export async function getRun(kv: KVNamespace, key: string): Promise<Brief | null> {
  if (!RUN_KEY.test(key)) throw new Error("Not a run key.");
  return kv.get<Brief>(key, "json");
}

// Deleting is permanent. The domain summary is rebuilt from the runs left, skipping the deleted key in case
// KV's list still shows it for a moment.
export async function deleteRun(kv: KVNamespace, key: string): Promise<boolean> {
  if (!RUN_KEY.test(key)) throw new Error("Not a run key.");
  if ((await kv.get(key)) === null) return false;
  await kv.delete(key);
  const host = key.split(":")[1];
  const left = (await listRuns(kv, host)).filter((r) => r.key !== key);
  if (!left.length) await kv.delete(`domain:${host}`);
  else {
    const { key: _, ...latest } = left[0];
    const domain: DomainSummary = { host, ...latest, runs: left.length };
    await kv.put(`domain:${host}`, JSON.stringify(domain), { metadata: domain });
  }
  return true;
}

export async function deleteDomain(kv: KVNamespace, host: string): Promise<number> {
  const runs = await listRuns(kv, host);
  await Promise.all(runs.map((r) => kv.delete(r.key)));
  await kv.delete(`domain:${host}`);
  return runs.length;
}

// Both sides are hashed first, so the comparison takes the same time whatever the input's length.
export async function isOwner(req: Request, passcode: string | undefined): Promise<boolean> {
  if (!passcode) return false;
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return false;
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(auth.slice(7)), digest(passcode)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
