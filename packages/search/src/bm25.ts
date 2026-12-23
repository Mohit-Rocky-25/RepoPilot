import { splitIdentifier } from "./splitIdentifier";

const K1 = 1.2;
const B = 0.75;
/** Path tokens are repeated so a filename hit counts more than one mention in the body. */
const PATH_WEIGHT = 3;

const QUERY_STOP_WORDS = new Set(
  ("a an and are as at be by can do does for from how i if in into is it its of on or that the their this to " +
    "up what when where which who why will with between defined declared implemented located").split(" ")
);

export function tokenizeCode(text: string): string[] {
  const words = text.match(/[A-Za-z_][A-Za-z0-9_]*|[0-9]+/g) ?? [];
  const out: string[] = [];
  for (const word of words) {
    for (const part of splitIdentifier(word)) out.push(part);
  }
  return out;
}

/** Standard BM25 over full file text plus path tokens. */
export class Bm25Index {
  private termFreqs = new Map<string, Map<string, number>>();
  private lengths = new Map<string, number>();
  private docFreqs = new Map<string, number>();
  private avgLength = 1;

  constructor(docs: Iterable<[string, string]>) {
    let total = 0;
    for (const [path, content] of docs) {
      const freqs = new Map<string, number>();
      let length = 0;
      const add = (token: string, weight: number) => {
        freqs.set(token, (freqs.get(token) ?? 0) + weight);
        length += weight;
      };
      for (const token of tokenizeCode(content)) add(token, 1);
      for (const token of tokenizeCode(path)) add(token, PATH_WEIGHT);
      for (const token of freqs.keys()) this.docFreqs.set(token, (this.docFreqs.get(token) ?? 0) + 1);
      this.termFreqs.set(path, freqs);
      this.lengths.set(path, length);
      total += length;
    }
    this.avgLength = Math.max(1, total / Math.max(1, this.termFreqs.size));
  }

  private idf(term: string): number {
    const df = this.documentFrequency(term);
    return Math.log(1 + (this.termFreqs.size - df + 0.5) / (df + 0.5));
  }

  /** In how many documents a token appears. */
  documentFrequency(token: string): number {
    return this.docFreqs.get(token) ?? 0;
  }

  has(filePath: string, token: string): boolean {
    return this.termFreqs.get(filePath)?.has(token) ?? false;
  }

  /** How much of a query's information one document covers; words found nowhere count as missing. */
  overlap(query: Map<string, number>, filePath: string): { matched: number; total: number; rarest: number } {
    const freqs = this.termFreqs.get(filePath);
    let matched = 0;
    let total = 0;
    for (const [term, weight] of query) {
      if (QUERY_STOP_WORDS.has(term)) continue;
      const value = weight * this.idf(term);
      total += value;
      if (freqs?.has(term)) matched += value;
    }
    return { matched, total, rarest: this.idf("\0") };
  }

  /** A plain string weighs every distinct term equally; pass a map to weigh terms yourself. */
  score(
    query: string | Map<string, number>,
    weightForPath: (path: string) => number = () => 1
  ): { filePath: string; score: number }[] {
    const terms = Array.from(
      typeof query === "string" ? new Map(tokenizeCode(query).map((t) => [t, 1])) : query
    ).filter(([t]) => !QUERY_STOP_WORDS.has(t));
    const results: { filePath: string; score: number }[] = [];
    for (const [filePath, freqs] of this.termFreqs) {
      const norm = 1 - B + (B * (this.lengths.get(filePath) ?? 0)) / this.avgLength;
      let score = 0;
      for (const [term, weight] of terms) {
        const tf = freqs.get(term);
        if (!tf) continue;
        score += weight * this.idf(term) * ((tf * (K1 + 1)) / (tf + K1 * norm));
      }
      if (score > 0) results.push({ filePath, score: score * weightForPath(filePath) });
    }
    return results.sort((a, b) => b.score - a.score);
  }
}

/** Reciprocal rank fusion with the usual k = 60. */
export function reciprocalRankFusion(rankings: string[][], k = 60): Map<string, number> {
  const fused = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, i) => fused.set(id, (fused.get(id) ?? 0) + 1 / (k + i + 1)));
  }
  return fused;
}
