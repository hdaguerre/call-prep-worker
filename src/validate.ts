// Drops any fact whose quote is not on the pages we read. The model reports; this checks.

export function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...")
    .replace(/\s+/g, " ")
    .trim();
}

export function quoteFound(quote: string, corpus: string): boolean {
  const q = normalise(quote ?? "");
  return q.length >= 8 && normalise(corpus).includes(q);
}

export function keepQuoted<T extends { quote: string }>(items: T[], corpus: string): { kept: T[]; dropped: T[] } {
  const kept: T[] = [], dropped: T[] = [];
  for (const it of items ?? []) (quoteFound(it.quote, corpus) ? kept : dropped).push(it);
  return { kept, dropped };
}
