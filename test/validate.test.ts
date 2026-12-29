import { describe, it, expect } from "vitest";
import { keepQuoted, quoteFound } from "../src/validate";

const corpus = "Create stunning AI images in seconds.\nOur  API serves   millions of generations — every day.";

describe("quote check", () => {
  it("finds a quote across whitespace, case and dash differences", () => {
    expect(quoteFound("our API serves millions of generations - every day", corpus)).toBe(true);
  });
  it("drops a planted fact whose quote is not on the page", () => {
    const { kept, dropped } = keepQuoted(
      [
        { claim: "AI image tool", quote: "Create stunning AI images in seconds" },
        { claim: "Uses Runware", quote: "powered by Runware inference" },
      ],
      corpus,
    );
    expect(kept.map((k) => k.claim)).toEqual(["AI image tool"]);
    expect(dropped.map((d) => d.claim)).toEqual(["Uses Runware"]);
  });
  it("rejects quotes too short to prove anything", () => {
    expect(quoteFound("AI", corpus)).toBe(false);
  });
});
