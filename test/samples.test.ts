import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The public briefs are static snapshots of the top 10 lookalike prospects: the page lists index.json in rank order
// and opens each file read-only.
const dir = join(process.cwd(), "public", "samples");
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const index: { host: string; score: number; kind: string }[] = read("index.json");

describe("public sample briefs", () => {
  it("lists the top 10 lookalike prospects, highest score first", () => {
    expect(index).toHaveLength(10);
    const scores = index.map((s) => s.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("names every entry by a plain hostname", () => {
    for (const s of index) expect(s.host).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
  });

  it("matches each entry to its snapshot's hostname, score and kind", () => {
    for (const s of index) {
      const b = read(`${s.host}.json`);
      expect(b.hostname).toBe(s.host);
      expect(b.fit.score).toBe(s.score);
      expect(b.fit.kind).toBe(s.kind);
      expect(b.facts && Array.isArray(b.pages) && b.usage).toBeTruthy();
    }
  });

  it("ships no snapshot that the index doesn't list, and no cache marker", () => {
    const files = readdirSync(dir).filter((f) => f !== "index.json");
    expect(files.sort()).toEqual(index.map((s) => `${s.host}.json`).sort());
    for (const f of files) expect(read(f)).not.toHaveProperty("cached");
  });
});
