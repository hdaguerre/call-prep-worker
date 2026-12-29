// Runs the labeled domains through a running Worker and writes check/results.json and check/results.md.
// Usage: node --experimental-strip-types scripts/check.ts [baseUrl]   (default http://localhost:8787)
import { readFileSync, writeFileSync } from "node:fs";

const base = process.argv[2] ?? "http://localhost:8787";
const labels: { domain: string; expected: "fit" | "no fit" }[] = JSON.parse(readFileSync("check/labels.json", "utf8"));
const LINE = 50;
const rows: any[] = [];

for (const { domain, expected } of labels) {
  const r = await fetch(`${base}/api/brief`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domain }) });
  const x: any = await r.json();
  if (!r.ok) { rows.push({ domain, expected, error: x.error }); console.log(domain, "ERROR", x.error); continue; }
  const predicted = x.fit.score >= LINE ? "fit" : "no fit";
  rows.push({ domain, expected, score: x.fit.score, predicted, right: predicted === expected, dropped: x.dropped, pages: x.pages.length, reason: x.fit.reason, costUsd: x.usage.costUsd, cached: x.cached });
  console.log(domain, x.fit.score, predicted === expected ? "right" : "WRONG", `dropped=${x.dropped}`);
}

writeFileSync("check/results.json", JSON.stringify(rows, null, 2));
const ok = rows.filter((r) => r.right).length;
const dropped = rows.reduce((s, r) => s + (r.dropped ?? 0), 0);
const cost = rows.reduce((s, r) => s + (r.cached ? 0 : r.costUsd ?? 0), 0);
const md = [
  `**${ok} of ${rows.length}** landed on the right side of the ${LINE}-point line. ${dropped} facts dropped by the quote check. Model spend: $${cost.toFixed(4)}.`,
  "",
  "| Domain | Expected | Score | Right? | Facts dropped | Reason |",
  "|---|---|---|---|---|---|",
  ...rows.map((r) => r.error ? `| ${r.domain} | ${r.expected} | error | | | ${r.error} |` : `| ${r.domain} | ${r.expected} | ${r.score} | ${r.right ? "yes" : "no"} | ${r.dropped} | ${r.reason} |`),
].join("\n");
writeFileSync("check/results.md", md + "\n");
console.log("\n" + md);
