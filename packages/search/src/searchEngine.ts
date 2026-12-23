import type {
  RepositoryFile,
  IndexedSymbol,
  SearchQuery,
  SearchResult
} from "@repopilot/core";
import { Bm25Index, reciprocalRankFusion } from "./bm25";
import { splitIdentifier } from "./splitIdentifier";

export { splitIdentifier };

export interface SearchCorpus {
  files: RepositoryFile[];
  symbols: IndexedSymbol[];
  fileContents?: Map<string, string>;
}

export interface ContextRetrievalOptions {
  query: string;
  targetFilePath?: string;
  maxTokens?: number; // default 4000 tokens
}

export interface ContextRetrievalResult {
  hasRelevantMatches: boolean;
  rankedFiles: { filePath: string; score: number; reasons: string[] }[];
  includedFiles: string[];
  omittedFiles: string[];
  omittedCount: number;
}

const STOP_WORDS = new Set([
  "a", "about", "above", "after", "again", "against", "all", "am", "an", "and", "any", "are",
  "as", "at", "be", "because", "been", "before", "being", "below", "between", "both", "but",
  "by", "can", "did", "do", "does", "doing", "don", "down", "during", "each", "few", "for",
  "from", "further", "had", "has", "have", "having", "he", "her", "here", "hers", "herself",
  "him", "himself", "his", "how", "i", "if", "in", "into", "is", "it", "its", "itself", "just",
  "me", "more", "most", "my", "myself", "no", "nor", "not", "now", "of", "off", "on", "once",
  "only", "or", "other", "our", "ours", "ourselves", "out", "over", "own", "s", "same", "she",
  "should", "so", "some", "such", "than", "that", "the", "their", "theirs", "them", "themselves",
  "then", "there", "these", "they", "this", "those", "through", "to", "too", "under", "until",
  "up", "very", "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom",
  "why", "with", "would", "you", "your", "yours", "yourself", "yourselves",
  // Question-template verbs/nouns that dilute code retrieval across real repositories
  "defined", "declared", "implemented", "located", "configured", "definition",
  "definitions", "helper", "helpers", "setup", "file", "files", "logic", "where"
]);

const TEST_PATH =
  /(^|\/)(tests?|__tests__|__mocks__|fixtures?)\/|(_test\.go|\.test\.[a-z0-9]+|\.spec\.[a-z0-9]+)$|(^|\/)test_[^/]+\.py$/i;
const GENERATED_PATH = /\.(min\.(js|css)|lock|map|po|pot|snap)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|go\.sum)$/i;
const EXAMPLE_PATH = /(^|\/)(examples?|demos?|benchmarks?)\//i;

export class SearchEngine {
  private bm25?: Bm25Index;

  constructor(private corpus: SearchCorpus) {}

  /** Full-text ranking is only meaningful once most of the repository has content loaded. */
  private hasFullText(): boolean {
    const loaded = this.corpus.fileContents?.size ?? 0;
    const textFiles = this.corpus.files.filter((f) => !f.isBinary).length;
    return loaded > 0 && loaded >= textFiles * 0.5;
  }

  search(queryObj: {
    query: string;
    type?: "all" | "symbol" | "path" | "text";
    pathPrefix?: string;
    language?: string;
    caseSensitive?: boolean;
    limit?: number;
  }): SearchResult[] {
    const { query, type = "all", pathPrefix, language, caseSensitive = false, limit = 30 } =
      queryObj;
    const rawTrimmed = query.trim();
    const q = caseSensitive ? query : query.toLowerCase();
    const trimmed = q.trim();
    if (!trimmed) return [];

    const rawSplitTerms = trimmed
      .split(/[\s_.-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !STOP_WORDS.has(t));

    // Also split camelCase / PascalCase queries (e.g. "useSWR" -> ["use", "swr"]) when case-insensitive
    const camelExpandedTerms = caseSensitive
      ? []
      : splitIdentifier(rawTrimmed).filter(
          (t) =>
            t.length > 0 &&
            t !== trimmed &&
            t !== trimmed.replace(/[-_.]+/g, "") &&
            !STOP_WORDS.has(t)
        );

    const queryTerms = Array.from(
      new Set([...rawSplitTerms, ...(camelExpandedTerms.length > 1 ? camelExpandedTerms : [])])
    );
    const trimmedNoSep = trimmed.replace(/[-_.]+/g, "");

    const results: SearchResult[] = [];

    // Filter files based on pathPrefix and language
    const eligibleFiles = this.corpus.files.filter((file) => {
      if (pathPrefix && !file.path.startsWith(pathPrefix)) return false;
      if (language && file.language?.toLowerCase() !== language.toLowerCase()) return false;
      return true;
    });

    const eligibleFilePaths = new Set(eligibleFiles.map((f) => f.path));

    // 1. Search File Paths
    if (type === "all" || type === "path") {
      for (const file of eligibleFiles) {
        const target = caseSensitive ? file.path : file.path.toLowerCase();
        const fileName = target.split("/").pop() || "";
        const baseNameNoExt = fileName.replace(/\.[^.]+$/, "");
        const baseNameNoSep = baseNameNoExt.replace(/[-_.]+/g, "");
        const pathTokens = Array.from(
          new Set([...splitIdentifier(fileName), ...splitIdentifier(baseNameNoExt)])
        );

        if (target.endsWith("/" + trimmed) || target === trimmed) {
          results.push({
            filePath: file.path,
            lineNumber: 1,
            matchType: "path",
            previewText: file.path,
            score: 100
          });
        } else if (target.includes(trimmed) || (trimmedNoSep.length >= 3 && baseNameNoSep === trimmedNoSep)) {
          results.push({
            filePath: file.path,
            lineNumber: 1,
            matchType: "path",
            previewText: file.path,
            score: baseNameNoSep === trimmedNoSep ? 85 : 75
          });
        } else if (queryTerms.length > 0) {
          const matched = queryTerms.filter(
            (t) => pathTokens.includes(t) || target.includes(t)
          ).length;
          if (matched > 0) {
            const allMatched = matched === queryTerms.length;
            results.push({
              filePath: file.path,
              lineNumber: 1,
              matchType: "path",
              previewText: file.path,
              score: allMatched ? 65 : 40 + matched * 5
            });
          }
        }
      }
    }

    // 2. Search Symbols (with token splitting and multi-term ranking)
    if (type === "all" || type === "symbol") {
      for (const sym of this.corpus.symbols) {
        if (!eligibleFilePaths.has(sym.filePath)) continue;

        const name = caseSensitive ? sym.name : sym.name.toLowerCase();
        const symTokens = splitIdentifier(sym.name);

        // Exact symbol name match (3.0x symbol boost equivalence: 100)
        if (name === trimmed) {
          results.push({
            filePath: sym.filePath,
            lineNumber: sym.startLine,
            matchType: "symbol",
            previewText: sym.signature || `${sym.kind} ${sym.name}`,
            symbolKind: sym.kind,
            score: 100
          });
          continue;
        }

        // Substring match of full query in symbol name
        if (name.includes(trimmed)) {
          results.push({
            filePath: sym.filePath,
            lineNumber: sym.startLine,
            matchType: "symbol",
            previewText: sym.signature || `${sym.kind} ${sym.name}`,
            symbolKind: sym.kind,
            score: 85
          });
          continue;
        }

        // Multi-term / Token-split matching
        if (queryTerms.length > 0) {
          let matchedCount = 0;
          let exactTokenMatches = 0;

          for (const term of queryTerms) {
            if (symTokens.includes(term)) {
              matchedCount++;
              exactTokenMatches++;
            } else if (symTokens.some((t) => t.includes(term))) {
              matchedCount++;
            }
          }

          if (matchedCount > 0) {
            const allMatched = matchedCount === queryTerms.length;
            // Rank symbols higher when ALL query terms match split tokens (e.g. auth + callback in handleAuthCallback)
            const score = allMatched
              ? 80 + exactTokenMatches * 5
              : 45 + matchedCount * 10;

            results.push({
              filePath: sym.filePath,
              lineNumber: sym.startLine,
              matchType: "symbol",
              previewText: sym.signature || `${sym.kind} ${sym.name}`,
              symbolKind: sym.kind,
              score
            });
          }
        }
      }
    }

    // 3. Search Raw Text in fileContents (or hydrated file.content entries)
    if (type === "all" || type === "text") {
      const contentEntries = new Map<string, string>(
        this.corpus.fileContents ? this.corpus.fileContents.entries() : []
      );
      for (const file of eligibleFiles) {
        if (file.content && !contentEntries.has(file.path)) {
          contentEntries.set(file.path, file.content);
        }
      }

      for (const [filePath, content] of contentEntries.entries()) {
        if (!eligibleFilePaths.has(filePath)) continue;

        const lines = content.split("\n");
        lines.forEach((line, idx) => {
          const targetLine = caseSensitive ? line : line.toLowerCase();
          if (targetLine.includes(trimmed)) {
            const previewText = line.trim();
            results.push({
              filePath,
              lineNumber: idx + 1,
              matchType: "exact",
              previewText,
              score: 60
            });
          }
        });
      }
    }

    // Ties: the exact spelling first, then definitions of types, then source before tests
    const exactName = new RegExp(`(^|[^A-Za-z0-9_])${rawTrimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_])`);
    const tieBreak = (r: SearchResult) =>
      (exactName.test(r.previewText) ? 0 : 4) +
      (r.symbolKind === "class" || r.symbolKind === "interface" ? 0 : 2) +
      (TEST_PATH.test(r.filePath) || EXAMPLE_PATH.test(r.filePath) ? 1 : 0);
    results.sort((a, b) => b.score - a.score || tieBreak(a) - tieBreak(b));

    return results.slice(0, limit);
  }

  /**
   * BM25-style lexical context retrieval with multi-factor boosts:
   * - Symbol matches (3.0x boost for exact matches, token-split match bonuses)
   * - Path / filename matches (token-split and exact)
   * - Entry points (index/main/app) (1.5x multiplier)
   * - Manifest files (package.json, Cargo.toml, go.mod) (1.3x multiplier)
   * Shows included files and omitted count under configurable token bounds.
   */
  retrieveContext(options: ContextRetrievalOptions): ContextRetrievalResult {
    const { query, targetFilePath, maxTokens = 4000 } = options;

    const rawTerms = query
      .toLowerCase()
      .replace(/[^\w\s/.-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 1 && !STOP_WORDS.has(t));

    // Tokenize terms further to support compound identifiers
    const terms = Array.from(new Set(rawTerms.flatMap((t) => splitIdentifier(t))));

    const scoredFiles: { filePath: string; score: number; reasons: string[] }[] = [];

    // Map symbols by file
    const symbolsByFile = new Map<string, IndexedSymbol[]>();
    for (const sym of this.corpus.symbols) {
      const list = symbolsByFile.get(sym.filePath) || [];
      list.push(sym);
      symbolsByFile.set(sym.filePath, list);
    }

    const wantsNonProd =
      /\b(test|tests|testing|spec|specs|mock|mocks|fixture|fixtures|example|examples|demo|demos|bench|benchmark|benchmarks)\b/i.test(
        query
      );

    for (const file of this.corpus.files) {
      if (file.isBinary) continue;

      let score = 0;
      const reasons: string[] = [];
      const lowerPath = file.path.toLowerCase();
      const fileName = lowerPath.split("/").pop() || "";
      const fileStem = fileName.replace(/\.[^.]+$/, "");

      // 1. Direct Target File boost
      if (targetFilePath && file.path === targetFilePath) {
        score += 200;
        reasons.push("Explicit target file");
      }

      // 2. Lexical term matches against path (exact filename stem beats partial/dir matches)
      const pathTokens = splitIdentifier(fileName);
      for (const term of terms) {
        if (fileName === term || fileStem === term) {
          score += 65;
          reasons.push(`Exact filename match for "${term}"`);
        } else if (pathTokens.includes(term)) {
          score += 35;
          reasons.push(`Filename token match for "${term}"`);
        } else if (fileName.includes(term)) {
          score += 30;
          reasons.push(`Partial filename match for "${term}"`);
        } else if (lowerPath.includes(term)) {
          score += 18;
          reasons.push(`Path directory match for "${term}"`);
        }
      }

      // 3. Symbol matches boost (exact definition strongly wins; dedup exact & cap repeated partial hits per term)
      const fileSymbols = symbolsByFile.get(file.path);
      if (fileSymbols) {
        const exactHitTerms = new Set<string>();
        const partialHitsByTerm = new Map<string, number>();
        for (const sym of fileSymbols) {
          const lowerSym = sym.name.toLowerCase();
          const symTokens = splitIdentifier(sym.name);
          const isTopLevelKind =
            sym.kind === "function" ||
            sym.kind === "class" ||
            sym.kind === "interface" ||
            sym.kind === "type" ||
            sym.kind === "method";
          for (const term of terms) {
            if (lowerSym === term) {
              if (!exactHitTerms.has(term)) {
                score += isTopLevelKind ? 95 : 40;
                reasons.push(`Symbol "${sym.name}" exact match (3.0x boost)`);
                exactHitTerms.add(term);
              }
            } else if (symTokens.includes(term)) {
              const seen = partialHitsByTerm.get(term) ?? 0;
              if (seen < 3) {
                score += (seen === 0 ? 40 : 12) * (isTopLevelKind ? 1 : 0.6);
                reasons.push(`Symbol "${sym.name}" token match for "${term}"`);
              }
              partialHitsByTerm.set(term, seen + 1);
            } else if (lowerSym.includes(term)) {
              const seen = partialHitsByTerm.get(term) ?? 0;
              if (seen < 2) {
                score += 18 * (isTopLevelKind ? 1 : 0.6);
                reasons.push(`Symbol "${sym.name}" partial match for "${term}"`);
              }
              partialHitsByTerm.set(term, seen + 1);
            }
          }
        }
      }

      // 4. Entry point boost (1.5x for root/src entry points, 1.15x for nested module indexes)
      const isRootEntryPoint =
        /^(index|main|app|server|entry|root)\.[a-z0-9]+$/i.test(lowerPath) ||
        /^src\/(index|main|app)\.[a-z0-9]+$/i.test(lowerPath);
      const isNestedIndex = /^(index|main|app|server|entry|root)\.[a-z0-9]+$/i.test(fileName);
      if (isRootEntryPoint) {
        score *= 1.5;
        if (score > 0) reasons.push("Key entry point boost");
      } else if (isNestedIndex) {
        score *= 1.15;
        if (score > 0) reasons.push("Module entry point boost");
      }

      // 5. Manifest boost (1.3x)
      const isManifest = /^(package\.json|cargo\.toml|go\.mod|pyproject\.toml|pom\.xml|requirements\.txt)$/i.test(
        fileName
      );
      if (isManifest) {
        score *= 1.3;
        if (score > 0) reasons.push("Project manifest boost");
      }

      // 6. Production vs test/example/benchmark weighting (unless query asks for tests/examples)
      if (!wantsNonProd && score > 0) {
        const isTestFile =
          /(^|\/)(test|tests|__tests__|__mocks__|fixtures?)\//i.test(lowerPath) ||
          /(_test\.go|\.test\.[a-z0-9]+|\.spec\.[a-z0-9]+|\/test_[^/]+\.py)$/i.test(lowerPath) ||
          /^test_[^/]+\.py$/i.test(fileName);
        const isExampleOrBench =
          /(^|\/)(examples?|demos?|benchmarks?)\//i.test(lowerPath) ||
          /_bench_test\.go$/i.test(lowerPath);
        if (isTestFile) {
          score *= 0.25;
          reasons.push("Test file down-ranked for implementation query");
        } else if (isExampleOrBench) {
          score *= 0.45;
          reasons.push("Example/benchmark file down-ranked for implementation query");
        } else if (/(^|\/)src\//i.test(lowerPath) || /^[^/]+\.(go|py|ts|js|rs)$/i.test(lowerPath)) {
          score *= 1.15;
        }
      }

      if (score > 0) {
        scoredFiles.push({
          filePath: file.path,
          score: Math.round(score),
          reasons
        });
      }
    }

    // Sort by descending score
    scoredFiles.sort((a, b) => b.score - a.score);

    if (this.hasFullText()) {
      this.bm25 ??= new Bm25Index(
        Array.from(this.corpus.fileContents!).filter(([path]) => !GENERATED_PATH.test(path))
      );
      const fullText = this.bm25.score(query, (path) =>
        wantsNonProd ? 1 : TEST_PATH.test(path) ? 0.25 : EXAMPLE_PATH.test(path) ? 0.45 : 1
      );
      const fused = reciprocalRankFusion([
        scoredFiles.map((f) => f.filePath),
        fullText.map((f) => f.filePath)
      ]);
      const byPath = new Map(scoredFiles.map((f) => [f.filePath, f]));
      for (const { filePath } of fullText) {
        const entry = byPath.get(filePath);
        if (entry) entry.reasons.push("Full-text match");
        else {
          const added = { filePath, score: 0, reasons: ["Full-text match"] };
          scoredFiles.push(added);
          byPath.set(filePath, added);
        }
      }
      // Rescale to 0-200 so callers can keep adding symbol and text bonuses on the same scale.
      const best = Math.max(...fused.values(), Number.EPSILON);
      for (const f of scoredFiles) {
        const pinned = targetFilePath && f.filePath === targetFilePath ? 200 : 0;
        f.score = Number((pinned + ((fused.get(f.filePath) ?? 0) / best) * 200).toFixed(3));
      }
      scoredFiles.sort((a, b) => b.score - a.score);
    }

    const hasRelevantMatches = scoredFiles.length > 0;

    // Allocate chunks up to token budget (approx 400 tokens per file context snippet)
    const tokensPerFile = 400;
    const maxFiles = Math.max(1, Math.floor(maxTokens / tokensPerFile));

    const includedFiles = scoredFiles.slice(0, maxFiles).map((f) => f.filePath);
    const omittedFiles = scoredFiles.slice(maxFiles).map((f) => f.filePath);

    return {
      hasRelevantMatches,
      rankedFiles: scoredFiles,
      includedFiles,
      omittedFiles,
      omittedCount: omittedFiles.length
    };
  }
}
