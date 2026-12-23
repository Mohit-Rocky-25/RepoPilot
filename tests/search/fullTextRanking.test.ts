import { describe, it, expect } from "vitest";
import { Bm25Index, SearchEngine } from "@repopilot/search";
import { StackTraceParser } from "@repopilot/debugging";
import type { IndexedSymbol, RepositoryFile } from "@repopilot/core";
import { assessRetrievalConfidence } from "@/lib/codeContextRetriever";

const file = (path: string): RepositoryFile =>
  ({ path, type: "blob", size: 1, sha: "0000000", language: "Python", isBinary: false }) as RepositoryFile;

describe("full-text ranking", () => {
  it("finds a file by what its code says when the filename gives no hint", () => {
    const contents = new Map([
      ["pkg/adapters.py", "def send():\n    # retries and connection pooling\n    pool = connection_pool(retries=3)"],
      ["pkg/api.py", "def get(url):\n    return request(url)"],
      ["pkg/models.py", "class Response:\n    pass"]
    ]);
    const engine = new SearchEngine({ files: [...contents.keys()].map(file), symbols: [], fileContents: contents });
    const ranked = engine.retrieveContext({ query: "Where are retries and connection pooling set up?" }).rankedFiles;
    expect(ranked[0].filePath).toBe("pkg/adapters.py");
  });
});

describe("symbol search ties", () => {
  it("puts the class with the exact spelling before lowercase methods and tests", () => {
    const sym = (name: string, filePath: string, kind: string, signature: string) =>
      ({ name, filePath, kind, signature, startLine: 1, endLine: 2 }) as IndexedSymbol;
    const symbols = [
      sym("queryset", "admin/filters.py", "method", "def queryset(self, request)"),
      sym("QuerySet", "tests/test_query.py", "class", "class QuerySet"),
      sym("QuerySet", "db/query.py", "class", "class QuerySet(AltersData)")
    ];
    const engine = new SearchEngine({ files: symbols.map((s) => file(s.filePath)), symbols });
    expect(engine.search({ query: "QuerySet", type: "symbol" }).map((r) => r.filePath)).toEqual([
      "db/query.py",
      "tests/test_query.py",
      "admin/filters.py"
    ]);
  });
});

describe("assessRetrievalConfidence", () => {
  const symbol = (name: string) => ({ name, filePath: "a.py", startLine: 1, endLine: 2, kind: "class" }) as IndexedSymbol;
  it("is low when the named definition was not found", () => {
    expect(assessRetrievalConfidence("Where is CaseInsensitiveDict defined?", [symbol("Session")])).toBe("low");
  });
  it("is high when the named definition was found", () => {
    expect(assessRetrievalConfidence("Where is CaseInsensitiveDict defined?", [symbol("CaseInsensitiveDict")])).toBe("high");
  });
});

describe("stack trace path matching", () => {
  it("prefers the file sharing the most trailing folders", () => {
    const trace = 'Traceback (most recent call last):\n  File "/x/site-packages/flask/sansio/app.py", line 1014, in f\n    raise error\nValueError: x';
    const parsed = StackTraceParser.parse(trace, ["src/flask/app.py", "src/flask/sansio/app.py"]);
    expect(parsed.frames[0].filePath).toBe("src/flask/sansio/app.py");
  });
});
describe("Bm25Index.overlap", () => {
  it("reports how much of the query a document covers, counting words found nowhere", () => {
    const index = new Bm25Index([
      ["a.py", "alpha beta"],
      ["b.py", "gamma"]
    ]);
    const all = index.overlap(new Map([["alpha", 1], ["beta", 1]]), "a.py");
    expect(all.matched).toBeCloseTo(all.total);
    const half = index.overlap(new Map([["alpha", 1], ["zeta", 1]]), "a.py");
    expect(half.matched).toBeLessThan(half.total);
    expect(half.rarest).toBeGreaterThan(0);
    expect(index.overlap(new Map([["zeta", 1]]), "a.py").matched).toBe(0);
  });
});
