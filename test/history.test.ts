import { describe, it, expect, vi, afterEach } from "vitest";
import { saveRun, listDomains, listRuns, getRun, isOwner, deleteRun, deleteDomain } from "../src/history";
import { fakeKV } from "./fake-kv";
import type { Brief } from "../src/brief";

const brief = (hostname: string, score: number, kind: Brief["fit"]["kind"] = "buyer") =>
  ({ hostname, createdAt: new Date().toISOString(), fit: { score, kind } }) as unknown as Brief;

afterEach(() => vi.useRealTimers());

describe("saved runs", () => {
  it("saves a brief and lists it under its domain", async () => {
    const { kv } = fakeKV();
    const key = await saveRun(kv, "visitor", brief("a.com", 80));
    expect(key).toMatch(/^run:a\.com:\d{13}-[0-9a-f]{6}$/);
    expect(await getRun(kv, key)).toMatchObject({ hostname: "a.com", fit: { score: 80 } });
    expect(await listDomains(kv)).toEqual([expect.objectContaining({ host: "a.com", score: 80, kind: "buyer", runs: 1 })]);
  });
  it("keeps every run of a domain, newest first", async () => {
    const { kv } = fakeKV();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    await saveRun(kv, "visitor", brief("a.com", 40));
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
    await saveRun(kv, "visitor", brief("a.com", 90, "hybrid"));
    const runs = await listRuns(kv, "a.com");
    expect(runs.map((r) => r.score)).toEqual([90, 40]);
    expect(runs[0]).toMatchObject({ kind: "hybrid", createdAt: "2026-12-02T10:00:00.000Z" });
    expect((await listDomains(kv))[0]).toMatchObject({ score: 90, runs: 2 });
  });
  it("lists domains past one page of results, latest run first", async () => {
    const { kv } = fakeKV(2);
    vi.useFakeTimers();
    for (const [i, h] of ["a.com", "b.com", "c.com", "d.com", "e.com"].entries()) {
      vi.setSystemTime(new Date(Date.UTC(2026, 11, 1 + i)));
      await saveRun(kv, "visitor", brief(h, 10));
    }
    expect((await listDomains(kv)).map((d) => d.host)).toEqual(["e.com", "d.com", "c.com", "b.com", "a.com"]);
  });
  it("does not list one domain's runs under another that starts the same way", async () => {
    const { kv } = fakeKV();
    await saveRun(kv, "visitor", brief("a.com", 10));
    await saveRun(kv, "visitor", brief("a.com.br", 20));
    expect((await listRuns(kv, "a.com")).map((r) => r.score)).toEqual([10]);
  });
  it("keeps two runs saved in the same millisecond", async () => {
    const { kv } = fakeKV();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    await saveRun(kv, "visitor", brief("a.com", 10));
    await saveRun(kv, "owner", brief("a.com", 20));
    expect(await listRuns(kv, "a.com")).toHaveLength(2);
  });
  it("still reads runs saved before keys had a suffix", async () => {
    const { kv } = fakeKV();
    await kv.put("run:a.com:8201234567890", JSON.stringify({ hostname: "a.com" }));
    expect(await getRun(kv, "run:a.com:8201234567890")).toMatchObject({ hostname: "a.com" });
  });
  it("refuses to read keys that aren't runs", async () => {
    const { kv } = fakeKV();
    await expect(getRun(kv, "cap:2026-12-29")).rejects.toThrow();
    await expect(getRun(kv, "brief:v6:a.com")).rejects.toThrow();
  });
});

describe("deleting runs", () => {
  it("removes one run and points the domain at the newest run left", async () => {
    const { kv } = fakeKV();
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    await saveRun(kv, "owner", brief("a.com", 40));
    vi.setSystemTime(2_000);
    const newest = await saveRun(kv, "visitor", brief("a.com", 90));
    expect(await deleteRun(kv, newest)).toBe(true);
    expect((await listRuns(kv, "a.com")).map((r) => r.score)).toEqual([40]);
    expect(await listDomains(kv)).toMatchObject([{ host: "a.com", score: 40, by: "owner", runs: 1 }]);
  });
  it("drops the domain when its last run goes", async () => {
    const { kv } = fakeKV();
    const key = await saveRun(kv, "owner", brief("a.com", 40));
    await deleteRun(kv, key);
    expect(await listDomains(kv)).toEqual([]);
  });
  it("says so when the run isn't there", async () => {
    const { kv } = fakeKV();
    expect(await deleteRun(kv, "run:a.com:0000000000001-abcdef")).toBe(false);
  });
  it("refuses to delete keys that aren't runs", async () => {
    const { kv, store } = fakeKV();
    await kv.put("cap:2026-12-29", "3");
    await expect(deleteRun(kv, "cap:2026-12-29")).rejects.toThrow();
    expect(store.has("cap:2026-12-29")).toBe(true);
  });
  it("removes every run of a domain and leaves the others", async () => {
    const { kv } = fakeKV();
    await saveRun(kv, "owner", brief("a.com", 40));
    await saveRun(kv, "owner", brief("a.com", 50));
    await saveRun(kv, "owner", brief("a.co", 60));
    expect(await deleteDomain(kv, "a.com")).toBe(2);
    expect(await listRuns(kv, "a.com")).toEqual([]);
    expect((await listDomains(kv)).map((d) => d.host)).toEqual(["a.co"]);
  });
});

describe("isOwner", () => {
  const req = (auth?: string) => new Request("https://x/", { headers: auth ? { authorization: auth } : {} });
  it("accepts the right passcode", async () => {
    expect(await isOwner(req("Bearer s3cret-passcode"), "s3cret-passcode")).toBe(true);
  });
  it.each([
    ["a wrong passcode", "Bearer nope"],
    ["no header", undefined],
    ["a prefix of it", "Bearer s3cret"],
    ["no Bearer scheme", "s3cret-passcode"],
  ])("rejects %s", async (_n, auth) => {
    expect(await isOwner(req(auth), "s3cret-passcode")).toBe(false);
  });
  it("rejects everyone when no passcode is set", async () => {
    expect(await isOwner(req("Bearer "), undefined)).toBe(false);
    expect(await isOwner(req("Bearer "), "")).toBe(false);
  });
});
