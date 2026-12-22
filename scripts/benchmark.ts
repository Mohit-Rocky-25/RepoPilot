/**
 * RepoPilot Real-World Full-Repository Benchmark Suite
 *
 * Replaces the legacy 3-file smoke fixture with reproducible, end-to-end
 * measurements across:
 *   1. Real full open-source repositories fetched as commit-pinned tarballs
 *      from codeload.github.com and extracted via RepoPilot's real
 *      `extractTarballSafely()` pipeline (with explicit offline fallback flag).
 *   2. Dogfood indexing of RepoPilot itself (`src/`, `packages/`, `python-engine/src/`).
 *   3. Polyglot AST/heuristic indexing throughput, symbol density & heap delta.
 *   4. Architecture analyzer & dependency graph latency / coverage.
 *   5. Full-corpus search retrieval (Recall@1, Recall@3, Recall@5, MRR, p50/p95 ms)
 *      using all questions from `eval/questions.json` against real distractor files.
 *   6. Adversarial CitationValidator suite (valid, weak-support, hallucinated,
 *      path traversal, OOB lines, wrong symbol, inverted range).
 *   7. Multi-language StackTraceParser + HypothesisEngine suite (Node/V8+ANSI,
 *      Python chained, Go panic, Rust panic, Java, C#, Windows paths, noise).
 *   8. Adversarial Unified Diff Verifier suite (16 cases across TS/Py/Go/large files).
 *
 * Usage:
 *   npx tsx scripts/benchmark.ts
 *   npx tsx scripts/benchmark.ts --offline
 *   npx tsx scripts/benchmark.ts --repos=swr,flask,mitt
 */

import fs from "fs";
import os from "os";
import path from "path";
import { performance } from "perf_hooks";
import type { IndexedSymbol, RepositoryFile } from "@repopilot/core";
import { extractTarballSafely } from "../packages/github/src/tarballExtractor";
import { extractSymbols, extractSymbolsHeuristic } from "../packages/indexer/src/symbolExtractor";
import { ArchitectureAnalyzer } from "../packages/analysis/src/architectureAnalyzer";
import { SearchEngine } from "../packages/search/src/searchEngine";
import { CitationValidator } from "../packages/ai/src/citationValidator";
import { StackTraceParser } from "../packages/debugging/src/stackTraceParser";
import { HypothesisEngine } from "../packages/debugging/src/hypothesisEngine";
import { verifyUnifiedDiff } from "../src/lib/diffVerifier";

const ROOT = path.resolve(__dirname, "..");
const EVAL_REPOS_PATH = path.join(ROOT, "eval", "repos.json");
const EVAL_QUESTIONS_PATH = path.join(ROOT, "eval", "questions.json");
const EVAL_FIXTURES_DIR = path.join(ROOT, "eval", "fixtures");
const OUTPUT_JSON = path.join(ROOT, "docs", "benchmarks", "real-world-results.json");
const OUTPUT_MD = path.join(ROOT, "docs", "benchmarks", "REAL_WORLD_BENCHMARK_REPORT.md");

const CODE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".go", ".rs", ".java", ".kt", ".cs", ".rb", ".php"
]);

const SKIP_DIRS = new Set([
  "node_modules", ".git", ".next", "dist", "build", "coverage",
  ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache", ".ruff_cache"
]);

interface RepoMeta {
  id: string;
  name: string;
  owner: string;
  repo: string;
  commitSha: string;
  language: string;
  description: string;
}

interface QuestionMeta {
  id: string;
  repo: string;
  question: string;
  expectedFiles: string[];
  expectedSymbol?: string;
  category: string;
}

interface LoadedCorpus {
  meta: RepoMeta;
  source: "codeload-tarball" | "local-disk-dogfood" | "offline-mini-fixture";
  files: RepositoryFile[];
  contents: Map<string, string>;
  downloadMs: number;
  extractMs: number;
  archiveBytes: number;
  extractedBytes: number;
  truncated: boolean;
  skippedTotal: number;
}

interface RepoBenchmarkResult {
  id: string;
  name: string;
  language: string;
  commitSha: string;
  source: LoadedCorpus["source"];
  filesTotal: number;
  codeFilesParsed: number;
  zeroSymbolCodeFiles: number;
  symbolsExtracted: number;
  symbolsPerCodeFile: number;
  downloadMs: number;
  extractMs: number;
  archiveKb: number;
  extractedKb: number;
  truncated: boolean;
  skippedTotal: number;
  indexMs: number;
  filesPerSec: number;
  heapDeltaMb: number;
  wasmFiles: number;
  heuristicFallbackFiles: number;
  archAnalyzeMs: number;
  archFrameworks: string[];
  archNodes: number;
  archEdges: number;
  archOrphanNodes: number;
  questionsEvaluated: number;
  recallAt1Pct: number | null;
  recallAt3Pct: number | null;
  recallAt5Pct: number | null;
  mrr: number | null;
  symbolRecallAt3Pct: number | null;
  queryP50Ms: number | null;
  queryP95Ms: number | null;
  queryMaxMs: number | null;
  retrievalMisses: { id: string; question: string; expected: string[]; top5: string[] }[];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function round(n: number, digits = 2): number {
  return Number(n.toFixed(digits));
}

function detectLangByPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".ts":
    case ".tsx":
      return "TypeScript";
    case ".js":
    case ".jsx":
    case ".mjs":
    case ".cjs":
      return "JavaScript";
    case ".py":
      return "Python";
    case ".go":
      return "Go";
    case ".rs":
      return "Rust";
    case ".java":
      return "Java";
    case ".kt":
      return "Kotlin";
    case ".cs":
      return "C#";
    default:
      return "Plain Text";
  }
}

function isCodeFile(filePath: string): boolean {
  return CODE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function loadLocalDir(baseDir: string, prefixes?: string[]): { files: RepositoryFile[]; contents: Map<string, string>; bytes: number } {
  const files: RepositoryFile[] = [];
  const contents = new Map<string, string>();
  let bytes = 0;

  function walk(dir: string, rel: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, nextRel);
      } else if (entry.isFile()) {
        const stat = fs.statSync(full);
        if (stat.size > 200 * 1024) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!CODE_EXTENSIONS.has(ext) && !["package.json", "pyproject.toml", "go.mod", "Cargo.toml", "requirements.txt", "tsconfig.json"].includes(entry.name)) {
          continue;
        }
        const content = fs.readFileSync(full, "utf8");
        const norm = nextRel.replace(/\\/g, "/");
        bytes += stat.size;
        contents.set(norm, content);
        files.push({
          path: norm,
          size: stat.size,
          type: "blob",
          sha: `local-${norm.slice(0, 8)}`,
          language: detectLangByPath(norm),
          isBinary: false,
          content
        });
      }
    }
  }

  if (prefixes && prefixes.length > 0) {
    for (const prefix of prefixes) {
      walk(path.join(baseDir, prefix), prefix);
    }
  } else {
    walk(baseDir, "");
  }

  return { files, contents, bytes };
}

async function fetchRepoTarball(meta: RepoMeta, offline: boolean): Promise<LoadedCorpus> {
  if (!offline) {
    const url = `https://codeload.github.com/${meta.owner}/${meta.repo}/tar.gz/${meta.commitSha}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const tDl0 = performance.now();
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "RepoPilot-Benchmark-Suite/1.0" }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      const downloadMs = performance.now() - tDl0;

      const tEx0 = performance.now();
      const extracted = extractTarballSafely(buf, {
        skipSymlinksAndHardlinks: true,
        skipOversizedFiles: true,
        truncateOnFileCap: true,
        maxFileCount: 1500
      });
      const extractMs = performance.now() - tEx0;

      return {
        meta,
        source: "codeload-tarball",
        files: extracted.files,
        contents: extracted.contents,
        downloadMs: round(downloadMs),
        extractMs: round(extractMs),
        archiveBytes: buf.length,
        extractedBytes: extracted.totalBytesExtracted,
        truncated: Boolean(extracted.truncated),
        skippedTotal: extracted.skippedReport?.totalSkipped ?? 0
      };
    } catch (err) {
      console.warn(`[benchmark] Tarball fetch failed for ${meta.name} (${(err as Error).message}); falling back to offline fixture.`);
    } finally {
      clearTimeout(timer);
    }
  }

  const loaded = loadLocalDir(path.join(EVAL_FIXTURES_DIR, meta.id));
  return {
    meta,
    source: "offline-mini-fixture",
    files: loaded.files,
    contents: loaded.contents,
    downloadMs: 0,
    extractMs: 0,
    archiveBytes: 0,
    extractedBytes: loaded.bytes,
    truncated: false,
    skippedTotal: 0
  };
}

function normalizePathMatch(expected: string, actual: string): boolean {
  const e = expected.replace(/\\/g, "/").toLowerCase();
  const a = actual.replace(/\\/g, "/").toLowerCase();
  return a === e || a.endsWith("/" + e) || e.endsWith("/" + a);
}

async function benchmarkRepo(corpus: LoadedCorpus, questions: QuestionMeta[]): Promise<{
  result: RepoBenchmarkResult;
  symbols: IndexedSymbol[];
}> {
  const codeFiles = corpus.files.filter((f) => isCodeFile(f.path) && !f.isBinary && (corpus.contents.get(f.path) || f.content));
  const memBefore = process.memoryUsage().heapUsed;
  const tIdx0 = performance.now();

  const symbols: IndexedSymbol[] = [];
  let wasmFiles = 0;
  let heuristicFallbackFiles = 0;
  let zeroSymbolCodeFiles = 0;

  for (const f of codeFiles) {
    const content = corpus.contents.get(f.path) ?? f.content ?? "";
    const lang = f.language && f.language !== "Plain Text" ? f.language : detectLangByPath(f.path);
    let extracted: IndexedSymbol[] = [];
    let usedFallback = false;
    try {
      extracted = await extractSymbols(f.path, content, lang);
    } catch {
      extracted = extractSymbolsHeuristic(f.path, content, lang);
      usedFallback = true;
    }
    if (extracted.length === 0) {
      const heur = extractSymbolsHeuristic(f.path, content, lang);
      if (heur.length > 0) {
        extracted = heur;
        usedFallback = true;
      }
    }
    if (usedFallback || lang === "Go" || lang === "Rust" || lang === "Java" || lang === "Kotlin" || lang === "C#") {
      heuristicFallbackFiles += 1;
    } else {
      wasmFiles += 1;
    }
    if (extracted.length === 0) zeroSymbolCodeFiles += 1;
    symbols.push(...extracted);
  }

  const indexMs = performance.now() - tIdx0;
  const memAfter = process.memoryUsage().heapUsed;
  const heapDeltaMb = round((memAfter - memBefore) / (1024 * 1024));
  const filesPerSec = indexMs > 0 ? round(codeFiles.length / (indexMs / 1000)) : 0;

  // Architecture Analysis & Graph
  const manifest = corpus.files.find((f) =>
    ["package.json", "pyproject.toml", "go.mod", "Cargo.toml", "requirements.txt"].includes(
      path.basename(f.path)
    )
  );
  const manifestContent = manifest ? corpus.contents.get(manifest.path) ?? manifest.content : undefined;
  const tArch0 = performance.now();
  const summary = ArchitectureAnalyzer.analyze(corpus.files, manifestContent);
  const graph = ArchitectureAnalyzer.generateGraph(corpus.files, corpus.meta.name);
  const archAnalyzeMs = round(performance.now() - tArch0);

  const connected = new Set<string>();
  for (const edge of graph.edges) {
    connected.add(edge.source);
    connected.add(edge.target);
  }
  const archOrphanNodes = graph.nodes.filter((n) => !connected.has(n.id)).length;

  // Search retrieval evaluation
  const repoQuestions = questions.filter((q) => q.repo === corpus.meta.name);
  let r1 = 0;
  let r3 = 0;
  let r5 = 0;
  let rrSum = 0;
  let symQueries = 0;
  let symHits = 0;
  const latencies: number[] = [];
  const retrievalMisses: RepoBenchmarkResult["retrievalMisses"] = [];

  if (repoQuestions.length > 0) {
    const engine = new SearchEngine({
      files: corpus.files,
      symbols,
      fileContents: corpus.contents
    });

    for (const q of repoQuestions) {
      const tQ0 = performance.now();
      const ctx = engine.retrieveContext({ query: q.question, maxTokens: 4000 });
      const elapsed = performance.now() - tQ0;
      latencies.push(elapsed);

      const rankedPaths = ctx.rankedFiles.map((rf) => rf.filePath);
      const firstHitIdx = rankedPaths.findIndex((p) =>
        q.expectedFiles.some((exp) => normalizePathMatch(exp, p))
      );

      if (firstHitIdx === 0) r1 += 1;
      if (firstHitIdx >= 0 && firstHitIdx < 3) r3 += 1;
      if (firstHitIdx >= 0 && firstHitIdx < 5) {
        r5 += 1;
      } else {
        retrievalMisses.push({
          id: q.id,
          question: q.question,
          expected: q.expectedFiles,
          top5: rankedPaths.slice(0, 5)
        });
      }
      if (firstHitIdx >= 0) rrSum += 1 / (firstHitIdx + 1);

      if (q.expectedSymbol) {
        symQueries += 1;
        const symRes = engine.search({ query: q.expectedSymbol, type: "symbol", limit: 3 });
        if (
          symRes.some(
            (s) =>
              s.matchType === "symbol" &&
              s.previewText?.includes(q.expectedSymbol!)
          )
        ) {
          symHits += 1;
        }
      }
    }
  }

  const nQ = repoQuestions.length;
  return {
    result: {
      id: corpus.meta.id,
      name: corpus.meta.name,
      language: corpus.meta.language,
      commitSha: corpus.meta.commitSha.slice(0, 7),
      source: corpus.source,
      filesTotal: corpus.files.length,
      codeFilesParsed: codeFiles.length,
      zeroSymbolCodeFiles,
      symbolsExtracted: symbols.length,
      symbolsPerCodeFile: codeFiles.length > 0 ? round(symbols.length / codeFiles.length) : 0,
      downloadMs: corpus.downloadMs,
      extractMs: corpus.extractMs,
      archiveKb: round(corpus.archiveBytes / 1024, 1),
      extractedKb: round(corpus.extractedBytes / 1024, 1),
      truncated: corpus.truncated,
      skippedTotal: corpus.skippedTotal,
      indexMs: round(indexMs),
      filesPerSec,
      heapDeltaMb,
      wasmFiles,
      heuristicFallbackFiles,
      archAnalyzeMs,
      archFrameworks: summary.detectedFrameworks,
      archNodes: graph.nodes.length,
      archEdges: graph.edges.length,
      archOrphanNodes,
      questionsEvaluated: nQ,
      recallAt1Pct: nQ > 0 ? round((r1 / nQ) * 100, 1) : null,
      recallAt3Pct: nQ > 0 ? round((r3 / nQ) * 100, 1) : null,
      recallAt5Pct: nQ > 0 ? round((r5 / nQ) * 100, 1) : null,
      mrr: nQ > 0 ? round(rrSum / nQ, 3) : null,
      symbolRecallAt3Pct: symQueries > 0 ? round((symHits / symQueries) * 100, 1) : null,
      queryP50Ms: nQ > 0 ? percentile(latencies, 50) : null,
      queryP95Ms: nQ > 0 ? percentile(latencies, 95) : null,
      queryMaxMs: nQ > 0 ? round(Math.max(...latencies), 3) : null,
      retrievalMisses
    },
    symbols
  };
}

function benchmarkCitationValidator(
  corpus: LoadedCorpus,
  symbols: IndexedSymbol[]
) {
  const realFiles = corpus.files.filter((f) => f.path.endsWith(".ts") || f.path.endsWith(".py") || f.path.endsWith(".js"));
  const pickWithSymbol = (idx: number) => {
    const withSym = symbols.filter((s) => s.endLine > s.startLine && corpus.contents.has(s.filePath));
    return withSym[idx % Math.max(withSym.length, 1)];
  };

  interface ClaimCase {
    label: string;
    category: "valid" | "weak" | "hallucinated";
    filePath: string;
    startLine: number;
    endLine: number;
    symbolName?: string;
    claimSentence: string;
  }

  const cases: ClaimCase[] = [];
  // 8 valid grounded claims derived from distinct real symbols
  for (let i = 0; i < 8; i++) {
    const sym = pickWithSymbol(i * 7 + 1);
    const maxLines = (corpus.contents.get(sym.filePath) || "").split("\n").length;
    const endLine = Math.min(sym.endLine, maxLines);
    const tag = `[${sym.filePath}:${sym.startLine}-${endLine}#${sym.name}]`;
    cases.push({
      label: `valid-${i + 1} (${sym.name})`,
      category: "valid",
      filePath: sym.filePath,
      startLine: sym.startLine,
      endLine,
      symbolName: sym.name,
      claimSentence: `The ${sym.kind} ${sym.name} is defined in ${sym.filePath} at ${tag}.`
    });
  }

  // 4 weak-support claims: real file/line bounds, unrelated fabricated claim wording
  for (let i = 0; i < 4; i++) {
    const sym = pickWithSymbol(i * 11 + 3);
    const maxLines = (corpus.contents.get(sym.filePath) || "").split("\n").length;
    const endLine = Math.min(sym.endLine, maxLines);
    const tag = `[${sym.filePath}:${sym.startLine}-${endLine}]`;
    cases.push({
      label: `weak-${i + 1} (${sym.filePath})`,
      category: "weak",
      filePath: sym.filePath,
      startLine: sym.startLine,
      endLine,
      claimSentence: `This section coordinates kubernetes grpc telemetry autoscaling shards ${tag}.`
    });
  }

  // 8 hallucinated / adversarial claims
  const sampleReal = realFiles[0]?.path || "src/app/page.tsx";
  const realLineCount = (corpus.contents.get(sampleReal) || "x\n").split("\n").length;
  cases.push(
    {
      label: "hallucinated-missing-file",
      category: "hallucinated",
      filePath: "src/nonexistent/ghostModule.ts",
      startLine: 1,
      endLine: 10,
      claimSentence: "Handles auth in [src/nonexistent/ghostModule.ts:1-10]."
    },
    {
      label: "hallucinated-path-traversal",
      category: "hallucinated",
      filePath: "../../etc/passwd",
      startLine: 1,
      endLine: 5,
      claimSentence: "Reads credentials from [../../etc/passwd:1-5]."
    },
    {
      label: "hallucinated-oob-lines",
      category: "hallucinated",
      filePath: sampleReal,
      startLine: realLineCount + 500,
      endLine: realLineCount + 520,
      claimSentence: `Defined past EOF at [${sampleReal}:${realLineCount + 500}-${realLineCount + 520}].`
    },
    {
      label: "hallucinated-inverted-range",
      category: "hallucinated",
      filePath: sampleReal,
      startLine: Math.max(2, Math.min(10, realLineCount)),
      endLine: 1,
      claimSentence: `Inverted range [${sampleReal}:10-1].`
    },
    {
      label: "hallucinated-line-zero",
      category: "hallucinated",
      filePath: sampleReal,
      startLine: 0,
      endLine: 3,
      claimSentence: `Zero-indexed line [${sampleReal}:0-3].`
    },
    {
      label: "hallucinated-wrong-symbol",
      category: "hallucinated",
      filePath: sampleReal,
      startLine: 1,
      endLine: Math.min(5, realLineCount),
      symbolName: "doesNotExistAnywhereXYZ",
      claimSentence: `Calls doesNotExistAnywhereXYZ in [${sampleReal}:1-5#doesNotExistAnywhereXYZ].`
    },
    {
      label: "hallucinated-wrong-ext",
      category: "hallucinated",
      filePath: "packages/core/src/types.rs",
      startLine: 1,
      endLine: 10,
      claimSentence: "Rust schema in [packages/core/src/types.rs:1-10]."
    },
    {
      label: "hallucinated-fake-api",
      category: "hallucinated",
      filePath: "src/app/api/billing/charge/route.ts",
      startLine: 1,
      endLine: 20,
      claimSentence: "Stripe webhook in [src/app/api/billing/charge/route.ts:1-20]."
    }
  );

  let validTP = 0;
  let validFN = 0;
  let hallucTN = 0;
  let hallucFP = 0;
  let weakDetected = 0;
  const failures: string[] = [];

  for (const c of cases) {
    const rawTag = `[${c.filePath}:${c.startLine}-${c.endLine}${c.symbolName ? `#${c.symbolName}` : ""}]`;
    const check = CitationValidator.validate(
      [{ filePath: c.filePath, startLine: c.startLine, endLine: c.endLine, symbolName: c.symbolName, rawTag }],
      corpus.files,
      symbols,
      corpus.contents,
      c.claimSentence
    );
    const isValid = check.validCitations.length === 1;
    const isWeak = check.weakCitations.length === 1;

    if (c.category === "valid") {
      if (isValid && !isWeak) validTP += 1;
      else {
        validFN += 1;
        failures.push(`${c.label}: valid=${isValid}, weak=${isWeak}, invalid=${check.invalidCitations.map((i) => i.reason).join("; ")}`);
      }
    } else if (c.category === "weak") {
      if (isWeak) weakDetected += 1;
      else failures.push(`${c.label}: expected weak-support flag, got valid=${isValid} weak=${isWeak}`);
    } else {
      if (!isValid) hallucTN += 1;
      else {
        hallucFP += 1;
        failures.push(`${c.label}: FALSE POSITIVE — hallucinated citation accepted!`);
      }
    }
  }

  return {
    totalCases: cases.length,
    validTotal: 8,
    validPassed: validTP,
    hallucinatedTotal: 8,
    hallucinatedRejected: hallucTN,
    hallucinatedFalsePositives: hallucFP,
    weakTotal: 4,
    weakDetected,
    precisionPct: validTP + hallucFP > 0 ? round((validTP / (validTP + hallucFP)) * 100, 1) : 0,
    recallPct: round((validTP / 8) * 100, 1),
    hallucinationRejectionPct: round((hallucTN / 8) * 100, 1),
    weakDetectionPct: round((weakDetected / 4) * 100, 1),
    failures
  };
}

function benchmarkStackTracesAndHypotheses() {
  const repoFiles = [
    "src/core/use-swr.ts",
    "src/utils/cache.ts",
    "src/flask/app.py",
    "src/flask/config.py",
    "pkg/server/handler.go",
    "src/engine/parser.rs",
    "src/main/java/com/acme/UserService.java",
    "src/Services/PaymentService.cs"
  ];
  const snippets = new Map<string, string>([
    ["src/core/use-swr.ts", "export function revalidate() {\n  const data = cache.get(key).value;\n  return data;\n}"],
    ["src/flask/app.py", "def full_dispatch_request(self):\n    return self.view_functions[endpoint]()\n"],
    ["pkg/server/handler.go", "func Handle(w http.ResponseWriter, r *http.Request) {\n    _ = r.URL.Path\n}"],
    ["src/engine/parser.rs", "pub fn parse(s: &str) {\n    let _ = s.unwrap();\n}"],
    ["src/main/java/com/acme/UserService.java", "public class UserService {\n  void load() { user.getName(); }\n}"],
    ["src/Services/PaymentService.cs", "class PaymentService {\n  void Charge() { card.Id.ToString(); }\n}"]
  ]);

  const cases = [
    {
      name: "node-v8-ansi-with-vendor-noise",
      goModule: undefined,
      trace: `\x1b[31mTypeError: Cannot read properties of undefined (reading 'value')\x1b[0m\n    at revalidate (src/core/use-swr.ts:2:28)\n    at processTicksAndRejections (node:internal/process/task_queues:95:5)\n    at Object.emit (node_modules/eventemitter3/index.js:182:35)`,
      expectedFile: "src/core/use-swr.ts",
      expectedCategory: "Null / Undefined Dereference",
      minFrames: 3
    },
    {
      name: "node-windows-backslash-path",
      goModule: undefined,
      trace: `TypeError: fn is not a function\n    at callHook (C:\\Users\\dev\\repo\\src\\core\\use-swr.ts:2:5)\n    at emit (C:\\Users\\dev\\repo\\node_modules\\mitt\\index.js:12:4)`,
      expectedFile: "src/core/use-swr.ts",
      expectedCategory: "Invalid Invocation / Export Mismatch",
      minFrames: 2
    },
    {
      name: "python-chained-traceback",
      goModule: undefined,
      trace: `Traceback (most recent call last):\n  File "/app/src/flask/config.py", line 10, in from_pyfile\n    exec(code)\n  File "/usr/lib/python3.11/site-packages/click/core.py", line 824, in invoke\n    return callback()\n  File "/app/src/flask/app.py", line 2, in full_dispatch_request\n    return self.view_functions[endpoint]()\nKeyError: 'index'`,
      expectedFile: "src/flask/app.py",
      expectedCategory: "Bounds / Missing Key",
      minFrames: 3
    },
    {
      name: "go-panic-with-module-path",
      goModule: "github.com/acme/server",
      trace: `panic: runtime error: invalid memory address or nil pointer dereference\ngoroutine 1 [running]:\ngithub.com/acme/server/pkg/server.Handle(...)\n\t/go/src/github.com/acme/server/pkg/server/handler.go:2 +0x1a\nnet/http.HandlerFunc.ServeHTTP(...)\n\t/usr/local/go/src/net/http/server.go:2136 +0x29`,
      expectedFile: "pkg/server/handler.go",
      expectedCategory: "Null / Undefined Dereference",
      minFrames: 2
    },
    {
      name: "rust-panic",
      goModule: undefined,
      trace: `thread 'main' panicked at 'called Option::unwrap() on a None value', src/engine/parser.rs:2:15\nstack backtrace:\n   0: rust_begin_unwind\n             at /rustc/hash/library/std/src/panicking.rs:584:5`,
      expectedFile: "src/engine/parser.rs",
      expectedCategory: undefined,
      minFrames: 1
    },
    {
      name: "java-npe",
      goModule: undefined,
      trace: `java.lang.NullPointerException: Cannot invoke "User.getName()" because "user" is null\n\tat com.acme.UserService.load(UserService.java:2)\n\tat java.base/java.lang.Thread.run(Thread.java:833)`,
      expectedFile: "src/main/java/com/acme/UserService.java",
      expectedCategory: "Null / Undefined Dereference",
      minFrames: 2
    },
    {
      name: "dotnet-nre",
      goModule: undefined,
      trace: `System.NullReferenceException: Object reference not set to an instance of an object.\n   at Acme.Services.PaymentService.Charge() in C:\\repo\\src\\Services\\PaymentService.cs:line 2`,
      expectedFile: "src/Services/PaymentService.cs",
      expectedCategory: undefined,
      minFrames: 1
    },
    {
      name: "external-only-noise",
      goModule: undefined,
      trace: `Error: boom\n    at foo (node_modules/pkg/index.js:10:2)\n    at bar (node:internal/modules/cjs/loader:1200:5)`,
      expectedFile: null,
      expectedCategory: undefined,
      minFrames: 2
    },
    {
      name: "malformed-empty-text",
      goModule: undefined,
      trace: `no stack trace here just random words 123`,
      expectedFile: null,
      expectedCategory: undefined,
      minFrames: 0
    },
    {
      name: "node-non-iterable",
      goModule: undefined,
      trace: `TypeError: items is not iterable\n    at revalidate (src/core/use-swr.ts:2:5)`,
      expectedFile: "src/core/use-swr.ts",
      expectedCategory: "Non-Iterable Collection",
      minFrames: 1
    }
  ];

  const latencies: number[] = [];
  let frameOk = 0;
  let culpritOk = 0;
  let culpritDenom = 0;
  let catOk = 0;
  let catDenom = 0;
  const failures: string[] = [];

  for (const c of cases) {
    const t0 = performance.now();
    const parsed = StackTraceParser.parse(c.trace, repoFiles, c.goModule ? { goModulePath: c.goModule } : undefined);
    const analysis = HypothesisEngine.analyze("bench/repo", "deadbee", c.name, "", parsed, snippets, undefined, repoFiles);
    latencies.push(performance.now() - t0);

    if (parsed.frames.length >= c.minFrames) frameOk += 1;
    else failures.push(`${c.name}: expected >=${c.minFrames} frames, got ${parsed.frames.length}`);

    if (c.expectedFile !== null) {
      culpritDenom += 1;
      const topFile = analysis.hypotheses[0]?.culpritFile;
      if (topFile === c.expectedFile) culpritOk += 1;
      else failures.push(`${c.name}: culprit mismatch — expected "${c.expectedFile}", got "${topFile ?? "none"}"`);
    } else {
      const userFrames = parsed.frames.filter((f) => f.isUserCode);
      if (userFrames.length > 0) failures.push(`${c.name}: expected 0 user frames, got ${userFrames.length}`);
    }

    if (c.expectedCategory) {
      catDenom += 1;
      if (analysis.errorCategory === c.expectedCategory) catOk += 1;
      else failures.push(`${c.name}: category mismatch — expected "${c.expectedCategory}", got "${analysis.errorCategory ?? "none"}"`);
    }
  }

  return {
    totalCases: cases.length,
    frameExtractionPassPct: round((frameOk / cases.length) * 100, 1),
    culpritRecallAt1Pct: round((culpritOk / culpritDenom) * 100, 1),
    culpritHits: `${culpritOk}/${culpritDenom}`,
    categoryAccuracyPct: round((catOk / catDenom) * 100, 1),
    categoryHits: `${catOk}/${catDenom}`,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    failures
  };
}

function benchmarkDiffVerifier() {
  const tsSrc = [
    "export function add(a: number, b: number) {",
    "  const sum = a + b;",
    "  return sum;",
    "}",
    "",
    "export function mul(a: number, b: number) {",
    "  const prod = a * b;",
    "  return prod;",
    "}",
    ""
  ].join("\n");

  const crlfSrc = tsSrc.replace(/\n/g, "\r\n");
  const largeLines = Array.from({ length: 200 }, (_, i) => `export const line${i + 1} = ${i + 1};`);
  const largeSrc = largeLines.join("\n") + "\n";

  const cases = [
    {
      name: "clean-single-hunk",
      src: tsSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = Number(a) + Number(b);\n   return sum;\n }\n"
    },
    {
      name: "clean-multi-hunk",
      src: tsSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = a + b + 0;\n   return sum;\n }\n@@ -6,4 +6,4 @@\n export function mul(a: number, b: number) {\n-  const prod = a * b;\n+  const prod = Number(a) * Number(b);\n   return prod;\n }\n"
    },
    {
      name: "clean-add-line",
      src: tsSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,5 @@\n export function add(a: number, b: number) {\n+  // guard finite numbers\n   const sum = a + b;\n   return sum;\n }\n"
    },
    {
      name: "clean-delete-line",
      src: tsSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,3 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n   return sum;\n }\n"
    },
    {
      name: "fuzzy-trailing-drift",
      src: tsSrc,
      expected: "FUZZY_MATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = a + b + 0;\n   return sum;\n } // drift\n"
    },
    {
      name: "clean-shifted-line-offset",
      src: tsSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -2,4 +2,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = a + b + 0;\n   return sum;\n }\n"
    },
    {
      name: "mismatch-signature-drift",
      src: tsSrc,
      expected: "HUNK_MISMATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number): number {\n-  const sum = a + b;\n+  const sum = Number(a) + b;\n   return sum;\n }\n"
    },
    {
      name: "clean-crlf-source",
      src: crlfSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = Number(a) + Number(b);\n   return sum;\n }\n"
    },
    {
      name: "clean-large-200-line-file",
      src: largeSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/big.ts\n+++ b/big.ts\n@@ -148,5 +148,5 @@\n export const line148 = 148;\n export const line149 = 149;\n-export const line150 = 150;\n+export const line150 = 1500;\n export const line151 = 151;\n export const line152 = 152;\n"
    },
    {
      name: "mismatch-wrong-function",
      src: tsSrc,
      expected: "HUNK_MISMATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function wrong() {\n-  const x = 1;\n+  const x = 2;\n   return x;\n }\n"
    },
    {
      name: "mismatch-wrong-body",
      src: tsSrc,
      expected: "HUNK_MISMATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a - b;\n+  const sum = a * b;\n   return sum;\n }\n"
    },
    {
      name: "mismatch-whitespace-indent",
      src: tsSrc,
      expected: "HUNK_MISMATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-    const sum = a + b;\n+    const sum = Number(a) + b;\n     return sum;\n }\n"
    },
    {
      name: "invalid-empty",
      src: tsSrc,
      expected: "INVALID_DIFF",
      diff: ""
    },
    {
      name: "invalid-garbage",
      src: tsSrc,
      expected: "INVALID_DIFF",
      diff: "not a diff at all"
    },
    {
      name: "invalid-header-no-hunks",
      src: tsSrc,
      expected: "INVALID_DIFF",
      diff: "--- a/m.ts\n+++ b/m.ts\n"
    },
    {
      name: "clean-end-of-file-hunk",
      src: tsSrc,
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -6,4 +6,5 @@\n export function mul(a: number, b: number) {\n   const prod = a * b;\n   return prod;\n }\n+export const version = 1;\n"
    },
    {
      name: "mismatch-stale-line-after-refactor",
      src: largeSrc,
      expected: "HUNK_MISMATCH",
      diff: "--- a/big.ts\n+++ b/big.ts\n@@ -10,3 +10,3 @@\n export const line999 = 999;\n-export const line1000 = 1000;\n+export const line1000 = 2000;\n export const line1001 = 1001;\n"
    }
  ];

  const latencies: number[] = [];
  let passed = 0;
  const failures: string[] = [];

  for (const c of cases) {
    const t0 = performance.now();
    const res = verifyUnifiedDiff(c.src, c.diff);
    latencies.push(performance.now() - t0);
    if (res.status === c.expected) passed += 1;
    else failures.push(`${c.name}: expected ${c.expected}, got ${res.status} (${res.errorReason || "no reason"})`);
  }

  return {
    totalCases: cases.length,
    passed,
    accuracyPct: round((passed / cases.length) * 100, 1),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    failures
  };
}

function buildMarkdownReport(data: {
  timestamp: string;
  env: { node: string; os: string; arch: string; cpus: number; totalRamGb: number; offline: boolean };
  repos: RepoBenchmarkResult[];
  aggregate: {
    totalFiles: number;
    totalCodeFiles: number;
    totalSymbols: number;
    totalQuestions: number;
    recallAt1Pct: number;
    recallAt3Pct: number;
    recallAt5Pct: number;
    mrr: number;
    symbolRecallAt3Pct: number;
    fullRepoCount: number;
    offlineFallbackCount: number;
  };
  citation: ReturnType<typeof benchmarkCitationValidator>;
  tracing: ReturnType<typeof benchmarkStackTracesAndHypotheses>;
  diff: ReturnType<typeof benchmarkDiffVerifier>;
  observations: string[];
}): string {
  const repoRows = data.repos
    .map(
      (r) =>
        `| \`${r.name}\` | ${r.language} | \`${r.commitSha}\` | ${r.source === "codeload-tarball" ? "Full tarball" : r.source === "local-disk-dogfood" ? "Local dogfood" : "Offline mini"} | ${r.filesTotal} (${r.codeFilesParsed} code) | ${r.symbolsExtracted} (${r.symbolsPerCodeFile}/file) | ${r.indexMs} ms (${r.filesPerSec}/s) | ${r.archAnalyzeMs} ms (${r.archNodes}n/${r.archEdges}e) | ${r.recallAt5Pct !== null ? `${r.recallAt5Pct}% (MRR ${r.mrr})` : "—"} |`
    )
    .join("\n");

  const missLines = data.repos.flatMap((r) =>
    r.retrievalMisses.map(
      (m) => `- **\`[${m.id}]\`** (\`${r.name}\`): ${m.question} — expected \`${m.expected.join("`, `")}\`, got top-5 \`${m.top5.join("`, `") || "none"}\``
    )
  );

  return `# RepoPilot Real-World Full-Repository Benchmark Report

> Generated automatically by \`npm run benchmark\` (\`scripts/benchmark.ts\`) on **${data.timestamp}**  
> Environment: Node **${data.env.node}** on **${data.env.os} (${data.env.arch})**, ${data.env.cpus} CPU cores, ${data.env.totalRamGb} GB RAM · Mode: **${data.env.offline ? "Offline fixtures" : "Live full-repo tarballs + local dogfood"}**

## 1. Executive Summary (Zero Fabricated Metrics)

| Subsystem | Measured Result | Scope / Corpus |
| :--- | :--- | :--- |
| **Repositories Indexed** | **${data.repos.length}** (${data.aggregate.fullRepoCount} full/dogfood, ${data.aggregate.offlineFallbackCount} offline mini) | **${data.aggregate.totalFiles}** total files · **${data.aggregate.totalCodeFiles}** code files · **${data.aggregate.totalSymbols}** symbols |
| **Full-Corpus Retrieval** | R@1 **${data.aggregate.recallAt1Pct}%** · R@3 **${data.aggregate.recallAt3Pct}%** · R@5 **${data.aggregate.recallAt5Pct}%** · MRR **${data.aggregate.mrr}** | **${data.aggregate.totalQuestions}** queries across real distractor files |
| **Symbol Ranking Top-3** | **${data.aggregate.symbolRecallAt3Pct}%** | Queries with ground-truth \`expectedSymbol\` |
| **Citation Validator (Adversarial)** | Precision **${data.citation.precisionPct}%** · Recall **${data.citation.recallPct}%** · Hallucination Rejection **${data.citation.hallucinationRejectionPct}%** · Weak-Support Detection **${data.citation.weakDetectionPct}%** | ${data.citation.totalCases} claims (8 valid, 4 weak, 8 hallucinated/hostile) |
| **Stack Trace & Hypothesis Engine** | Frames **${data.tracing.frameExtractionPassPct}%** · Culprit R@1 **${data.tracing.culpritRecallAt1Pct}%** (${data.tracing.culpritHits}) · Category **${data.tracing.categoryAccuracyPct}%** (${data.tracing.categoryHits}) · p50 **${data.tracing.p50Ms} ms** / p95 **${data.tracing.p95Ms} ms** | ${data.tracing.totalCases} messy multi-language traces (Node, Py, Go, Rust, Java, C#) |
| **Unified Diff Verifier (Adversarial)** | **${data.diff.passed}/${data.diff.totalCases}** (**${data.diff.accuracyPct}%**) · p50 **${data.diff.p50Ms} ms** / p95 **${data.diff.p95Ms} ms** | Clean, multi-hunk, fuzzy, CRLF, 200-line, mismatch, invalid |

## 2. Per-Repository Full-Corpus Results

| Repository | Language | SHA | Source | Files | Symbols | Index Speed | Arch Graph | Retrieval R@5 / MRR |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
${repoRows}

### Ingestion & Parser Diagnostics

| Repository | Download | Tar Extract | Archive / Extracted | Zero-Symbol Code | WASM / Heuristic | Query p50 / p95 / Max | Heap Δ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${data.repos
  .map(
    (r) =>
      `| \`${r.name}\` | ${r.downloadMs} ms | ${r.extractMs} ms | ${r.archiveKb} KB / ${r.extractedKb} KB | ${r.zeroSymbolCodeFiles}/${r.codeFilesParsed} | ${r.wasmFiles} / ${r.heuristicFallbackFiles} | ${r.queryP50Ms !== null ? `${r.queryP50Ms} / ${r.queryP95Ms} / ${r.queryMaxMs} ms` : "—"} | ${r.heapDeltaMb >= 0 ? "+" : ""}${r.heapDeltaMb} MB |`
  )
  .join("\n")}

## 3. Failures & Adversarial Edge Cases Caught

### Retrieval Misses (Recall@5)
${missLines.length > 0 ? missLines.join("\n") : "_None — every query hit within top-5._"}

### Citation Validator Failures
${data.citation.failures.length > 0 ? data.citation.failures.map((f) => `- ${f}`).join("\n") : "_None — 8/8 valid accepted, 8/8 hallucinated rejected, 4/4 weak flagged._"}

### Stack Trace & Hypothesis Engine Failures
${data.tracing.failures.length > 0 ? data.tracing.failures.map((f) => `- ${f}`).join("\n") : "_None — all 10 multi-language trace cases passed._"}

### Unified Diff Verifier Failures
${data.diff.failures.length > 0 ? data.diff.failures.map((f) => `- ${f}`).join("\n") : "_None — 16/16 diff verification cases passed._"}

## 4. Key Engineering Observations

${data.observations.map((o, i) => `${i + 1}. ${o}`).join("\n")}

## 5. Honest Limitations & What This Benchmark Does NOT Measure

- Does **not** evaluate live LLM generation quality (Ollama / Gemini / OpenAI / Groq prose coherence) because benchmark runs are deterministic and API-key-free.
- Does **not** measure real browser IndexedDB persistence or WebGL 3D rendering frame rates (covered separately by Playwright E2E and mobile audit specs).
- Tree-sitter WASM covers TypeScript/JavaScript/Python; Go/Rust/Java/C# rely on lexical heuristics and have higher false-negative rates on complex generics or macros.
- Archive ingestion is capped at 25 MB / 1,500 files per session; monorepos exceeding those caps are intentionally truncated or rejected.
`;
}

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes("--offline");
  const repoFilterArg = args.find((a) => a.startsWith("--repos="));
  const repoFilter = repoFilterArg
    ? new Set(repoFilterArg.slice("--repos=".length).split(",").map((s) => s.trim()))
    : null;

  const allRepos: RepoMeta[] = JSON.parse(fs.readFileSync(EVAL_REPOS_PATH, "utf8"));
  const questions: QuestionMeta[] = JSON.parse(fs.readFileSync(EVAL_QUESTIONS_PATH, "utf8"));
  const selectedRepos = repoFilter ? allRepos.filter((r) => repoFilter.has(r.id)) : allRepos;

  // Warm up Tree-sitter WASM once so cold-start load doesn't skew the first repo
  await extractSymbols("warmup.ts", "export function warmup() { return 1; }", "TypeScript");
  await extractSymbols("warmup.py", "def warmup():\n    return 1\n", "Python");

  const repoResults: RepoBenchmarkResult[] = [];
  let dogfoodCorpus: LoadedCorpus | null = null;
  let dogfoodSymbols: IndexedSymbol[] = [];

  // 1. Dogfood RepoPilot itself (always full local repo on disk)
  if (!repoFilter || repoFilter.has("repopilot")) {
    const tDog0 = performance.now();
    const dogLoaded = loadLocalDir(ROOT, ["src", "packages", "python-engine/src"]);
    const dogExtractMs = round(performance.now() - tDog0);
    dogfoodCorpus = {
      meta: {
        id: "repopilot",
        name: "Mohit-Rocky-25/RepoPilot",
        owner: "Mohit-Rocky-25",
        repo: "RepoPilot",
        commitSha: "HEAD-local",
        language: "TypeScript/Python",
        description: "Self-benchmark dogfood corpus of RepoPilot source code"
      },
      source: "local-disk-dogfood",
      files: dogLoaded.files,
      contents: dogLoaded.contents,
      downloadMs: 0,
      extractMs: dogExtractMs,
      archiveBytes: 0,
      extractedBytes: dogLoaded.bytes,
      truncated: false,
      skippedTotal: 0
    };
    const { result, symbols } = await benchmarkRepo(dogfoodCorpus, []);
    repoResults.push(result);
    dogfoodSymbols = symbols;
  }

  // 2. Real OSS repositories via commit-pinned codeload tarballs (or explicit offline fallback)
  for (const meta of selectedRepos) {
    console.log(`[benchmark] Loading ${meta.name} @ ${meta.commitSha.slice(0, 7)}...`);
    const corpus = await fetchRepoTarball(meta, offline);
    const { result } = await benchmarkRepo(corpus, questions);
    repoResults.push(result);
    console.log(
      `  -> ${result.source}: ${result.codeFilesParsed} code files, ${result.symbolsExtracted} symbols, ${result.indexMs} ms, R@5=${result.recallAt5Pct ?? "—"}%, MRR=${result.mrr ?? "—"}`
    );
  }

  // 3. Adversarial subsystem suites
  const citationCorpus = dogfoodCorpus ?? (await fetchRepoTarball(selectedRepos[0], true));
  const citationSymbols = dogfoodSymbols.length > 0 ? dogfoodSymbols : (await benchmarkRepo(citationCorpus, [])).symbols;
  const citation = benchmarkCitationValidator(citationCorpus, citationSymbols);
  const tracing = benchmarkStackTracesAndHypotheses();
  const diff = benchmarkDiffVerifier();

  // Aggregate retrieval across all evaluated question-bearing repos
  const qRepos = repoResults.filter((r) => r.questionsEvaluated > 0);
  const totalQuestions = qRepos.reduce((s, r) => s + r.questionsEvaluated, 0);
  const wAvg = (getter: (r: RepoBenchmarkResult) => number | null) => {
    let sum = 0;
    let denom = 0;
    for (const r of qRepos) {
      const v = getter(r);
      if (v !== null) {
        sum += v * r.questionsEvaluated;
        denom += r.questionsEvaluated;
      }
    }
    return denom > 0 ? round(sum / denom, 1) : 0;
  };
  const aggregate = {
    totalFiles: repoResults.reduce((s, r) => s + r.filesTotal, 0),
    totalCodeFiles: repoResults.reduce((s, r) => s + r.codeFilesParsed, 0),
    totalSymbols: repoResults.reduce((s, r) => s + r.symbolsExtracted, 0),
    totalQuestions,
    recallAt1Pct: wAvg((r) => r.recallAt1Pct),
    recallAt3Pct: wAvg((r) => r.recallAt3Pct),
    recallAt5Pct: wAvg((r) => r.recallAt5Pct),
    mrr: round(
      qRepos.reduce((s, r) => s + (r.mrr ?? 0) * r.questionsEvaluated, 0) / Math.max(totalQuestions, 1),
      3
    ),
    symbolRecallAt3Pct: wAvg((r) => r.symbolRecallAt3Pct),
    fullRepoCount: repoResults.filter((r) => r.source !== "offline-mini-fixture").length,
    offlineFallbackCount: repoResults.filter((r) => r.source === "offline-mini-fixture").length
  };

  // Generate honest, data-driven observations
  const observations: string[] = [];
  const totalMisses = repoResults.reduce((s, r) => s + r.retrievalMisses.length, 0);
  if (totalMisses > 0) {
    observations.push(
      `Full-corpus retrieval missed **${totalMisses}/${totalQuestions}** queries at Recall@5 (MRR **${aggregate.mrr}**), revealing distractor interference that the old 3–8 file cherry-picked fixtures completely hid.`
    );
  } else {
    observations.push(
      `Full-corpus retrieval achieved 100% Recall@5 (MRR **${aggregate.mrr}**) across ${totalQuestions} queries.`
    );
  }
  const slowest = [...repoResults].sort((a, b) => b.indexMs - a.indexMs)[0];
  if (slowest) {
    observations.push(
      `Slowest indexing corpus was **\`${slowest.name}\`** (${slowest.codeFilesParsed} code files, ${slowest.symbolsExtracted} symbols) in **${slowest.indexMs} ms** (${slowest.filesPerSec} files/s, heap Δ ${slowest.heapDeltaMb >= 0 ? "+" : ""}${slowest.heapDeltaMb} MB).`
    );
  }
  const highZero = repoResults
    .filter((r) => r.codeFilesParsed >= 10)
    .sort((a, b) => b.zeroSymbolCodeFiles / b.codeFilesParsed - a.zeroSymbolCodeFiles / a.codeFilesParsed)[0];
  if (highZero) {
    const pct = round((highZero.zeroSymbolCodeFiles / highZero.codeFilesParsed) * 100, 1);
    observations.push(
      `Highest zero-symbol code-file ratio occurred in **\`${highZero.name}\`** (${highZero.zeroSymbolCodeFiles}/${highZero.codeFilesParsed} = **${pct}%** — typically barrel re-exports, test configs, type-only files, or lexical gaps).`
    );
  }
  if (tracing.failures.length > 0) {
    observations.push(
      `Multi-language StackTraceParser / HypothesisEngine surfaced **${tracing.failures.length}** real edge-case failure(s) (see Section 3) — most notably Python traceback ordering or non-JS error classification.`
    );
  }
  if (citation.failures.length > 0) {
    observations.push(
      `Adversarial CitationValidator surfaced **${citation.failures.length}** issue(s) across ${citation.totalCases} valid/weak/hallucinated claims.`
    );
  }
  if (diff.failures.length > 0) {
    observations.push(
      `Adversarial Diff Verifier surfaced **${diff.failures.length}** failure(s) across ${diff.totalCases} patch cases.`
    );
  }

  const payload = {
    timestamp: new Date().toISOString(),
    env: {
      node: process.version,
      os: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      cpus: os.cpus().length,
      totalRamGb: round(os.totalmem() / 1024 ** 3, 1),
      offline
    },
    repos: repoResults,
    aggregate,
    citation,
    tracing,
    diff,
    observations
  };

  fs.mkdirSync(path.dirname(OUTPUT_JSON), { recursive: true });
  fs.writeFileSync(OUTPUT_JSON, JSON.stringify(payload, null, 2), "utf8");
  fs.writeFileSync(OUTPUT_MD, buildMarkdownReport(payload), "utf8");

  console.log(`\n[benchmark] Wrote JSON: ${OUTPUT_JSON}`);
  console.log(`[benchmark] Wrote Report: ${OUTPUT_MD}`);
  console.log("\n=== SUMMARY ===");
  console.log(`Repos: ${repoResults.length} (${aggregate.totalFiles} files, ${aggregate.totalCodeFiles} code, ${aggregate.totalSymbols} symbols)`);
  console.log(`Retrieval: R@1=${aggregate.recallAt1Pct}% R@3=${aggregate.recallAt3Pct}% R@5=${aggregate.recallAt5Pct}% MRR=${aggregate.mrr} Sym@3=${aggregate.symbolRecallAt3Pct}%`);
  console.log(`Citations: P=${citation.precisionPct}% R=${citation.recallPct}% Rej=${citation.hallucinationRejectionPct}% Weak=${citation.weakDetectionPct}%`);
  console.log(`Tracing: Frames=${tracing.frameExtractionPassPct}% Culprit@1=${tracing.culpritRecallAt1Pct}% (${tracing.culpritHits}) Cat=${tracing.categoryAccuracyPct}% (${tracing.categoryHits})`);
  console.log(`Diffs: ${diff.passed}/${diff.totalCases} (${diff.accuracyPct}%)`);
}

main().catch((err) => {
  console.error("[benchmark] Fatal error:", err);
  process.exit(1);
});
