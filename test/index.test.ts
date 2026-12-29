import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeKV } from "./fake-kv";

const buildBrief = vi.fn();
vi.mock("../src/brief", () => ({ buildBrief: (...a: unknown[]) => buildBrief(...a) }));
const { default: worker } = await import("../src/index");

const PASS = "a-long-test-passcode-1234";
const briefFor = (hostname: string) => ({ hostname, createdAt: new Date().toISOString(), fit: { score: 70, kind: "buyer" } });

function setup({ passcode }: { passcode?: string } = { passcode: PASS }) {
  const { kv, store } = fakeKV();
  const env = { ASSETS: { fetch: async () => new Response("page") }, CACHE: kv, OPENROUTER_API_KEY: "k", MODEL: "m", DAILY_CAP: "30", HISTORY_PASSCODE: passcode };
  const call = (path: string, init: RequestInit & { owner?: boolean } = {}) => {
    const headers = new Headers(init.headers);
    if (init.owner) headers.set("authorization", `Bearer ${PASS}`);
    return worker.fetch(new Request(`https://x${path}`, { ...init, headers }), env as any);
  };
  const brief = (body: object, owner = false) =>
    call("/api/brief", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" }, owner });
  const runKeys = () => [...store.keys()].filter((k) => k.startsWith("run:"));
  return { call, brief, runKeys, store };
}

beforeEach(() => {
  buildBrief.mockReset();
  buildBrief.mockImplementation(async (h: string) => briefFor(h));
});

describe("saving runs", () => {
  it("saves every new brief", async () => {
    const s = setup();
    expect((await s.brief({ domain: "a.com" })).status).toBe(200);
    expect(s.runKeys()).toHaveLength(1);
  });
  it("doesn't save a cached brief again", async () => {
    const s = setup();
    await s.brief({ domain: "a.com" });
    const again: any = await (await s.brief({ domain: "a.com" })).json();
    expect(again.cached).toBe(true);
    expect(s.runKeys()).toHaveLength(1);
  });
  it("saves nothing when the brief fails", async () => {
    const s = setup();
    buildBrief.mockResolvedValueOnce({ error: "blocked" });
    expect((await s.brief({ domain: "a.com" })).status).toBe(422);
    buildBrief.mockRejectedValueOnce(new Error("upstream"));
    expect((await s.brief({ domain: "b.com" })).status).toBe(502);
    expect(s.runKeys()).toHaveLength(0);
  });
});

describe("running again", () => {
  it("skips the cache for the owner and keeps both runs", async () => {
    const s = setup();
    await s.brief({ domain: "a.com" });
    const r: any = await (await s.brief({ domain: "a.com", fresh: true }, true)).json();
    expect(r.cached).toBe(false);
    expect(buildBrief).toHaveBeenCalledTimes(2);
    expect(s.runKeys()).toHaveLength(2);
  });
  it("refuses a visitor without spending anything", async () => {
    const s = setup();
    expect((await s.brief({ domain: "a.com", fresh: true })).status).toBe(401);
    expect(buildBrief).not.toHaveBeenCalled();
  });
  it("still counts against the daily cap", async () => {
    const s = setup();
    s.store.set(`cap:${new Date().toISOString().slice(0, 10)}`, { value: "30" });
    expect((await s.brief({ domain: "a.com", fresh: true }, true)).status).toBe(429);
    expect(buildBrief).not.toHaveBeenCalled();
  });
});

describe("history routes", () => {
  it("lists domains, a domain's runs, and one run for the owner", async () => {
    const s = setup();
    await s.brief({ domain: "a.com" });
    const domains = await (await s.call("/api/history", { owner: true })).json();
    expect(domains).toEqual([expect.objectContaining({ host: "a.com", runs: 1 })]);
    const runs: any = await (await s.call("/api/history/a.com", { owner: true })).json();
    expect(runs).toHaveLength(1);
    const run = await (await s.call(`/api/run/${encodeURIComponent(runs[0].key)}`, { owner: true })).json();
    expect(run).toMatchObject({ hostname: "a.com" });
  });
  it.each(["/api/history", "/api/history/a.com", "/api/run/run%3Aa.com%3A0000000000001"])("%s needs the passcode", async (path) => {
    const s = setup();
    const r = await s.call(path);
    expect(r.status).toBe(401);
    expect(await r.text()).not.toContain("a.com\"");
  });
  it("is switched off when no passcode is set", async () => {
    const s = setup({});
    expect((await s.call("/api/history", { headers: { authorization: "Bearer " } })).status).toBe(404);
  });
  it("refuses keys that aren't runs", async () => {
    const s = setup();
    expect((await s.call(`/api/run/${encodeURIComponent("cap:2026-12-29")}`, { owner: true })).status).toBe(400);
  });
  it("returns 404 for a run that doesn't exist", async () => {
    const s = setup();
    expect((await s.call(`/api/run/${encodeURIComponent("run:a.com:0000000000001")}`, { owner: true })).status).toBe(404);
  });
  it("rejects a malformed domain in the runs path", async () => {
    const s = setup();
    expect((await s.call("/api/history/not a domain", { owner: true })).status).toBe(400);
  });
});
