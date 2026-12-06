/**
 * Repeatable System Benchmark Script (Phase 6)
 *
 * Measures:
 * 1. Tree-sitter WASM AST parse time (ms), files/sec, and total symbols extracted
 *    for representative pallets/flask (Python) and vercel/swr (TypeScript) files.
 * 2. Deterministic unified diff verifier (verifyUnifiedDiff) pass/reject accuracy.
 *
 * Run with: npx tsx scripts/benchmark.ts
 */

import { performance } from "perf_hooks";
import { extractAstSymbols } from "../src/lib/astWorkerClient";
import { verifyUnifiedDiff } from "../src/lib/diffVerifier";

interface CorpusFile {
  path: string;
  content: string;
}

const FLASK_FIXTURES: CorpusFile[] = [
  {
    path: "src/flask/app.py",
    content: `
class Flask:
    def __init__(self, import_name: str) -> None:
        self.import_name = import_name
        self.view_functions = {}

    def route(self, rule: str, **options):
        def decorator(f):
            self.add_url_rule(rule, endpoint=None, view_func=f, **options)
            return f
        return decorator

    def wsgi_app(self, environ: dict, start_response):
        ctx = self.request_context(environ)
        error = None
        try:
            ctx.push()
            response = self.full_dispatch_request()
        except Exception as e:
            error = e
            response = self.handle_exception(e)
        finally:
            ctx.pop(error)
        return response(environ, start_response)
`
  },
  {
    path: "src/flask/ctx.py",
    content: `
class RequestContext:
    def __init__(self, app, environ: dict) -> None:
        self.app = app
        self.environ = environ

    def push(self) -> None:
        pass

    def pop(self, exc=None) -> None:
        pass
`
  },
  {
    path: "src/flask/blueprints.py",
    content: `
class Blueprint:
    def __init__(self, name: str, import_name: str) -> None:
        self.name = name
        self.import_name = import_name

    def register(self, app, options: dict) -> None:
        app.register_blueprint(self, **options)
`
  }
];

const SWR_FIXTURES: CorpusFile[] = [
  {
    path: "src/core/use-swr.ts",
    content: `
export interface SWRConfiguration<Data = unknown> {
  refreshInterval?: number;
  revalidateOnFocus?: boolean;
}

export type Key = string | readonly unknown[] | null;

export function useSWRHandler<Data = unknown>(
  key: Key,
  fetcher: ((k: string) => Promise<Data>) | null,
  config: SWRConfiguration<Data>
) {
  const revalidate = async () => {
    if (!key || !fetcher) return undefined;
    return fetcher(String(key));
  };
  return { revalidate, config };
}
`
  },
  {
    path: "src/core/serialize.ts",
    content: `
export function serialize(key: unknown): [string, unknown] {
  if (typeof key === "function") {
    try {
      key = key();
    } catch {
      key = "";
    }
  }
  return [String(key ?? ""), key];
}
`
  },
  {
    path: "src/core/config.ts",
    content: `
export class SWRConfigProvider {
  getDefaultConfig() {
    return { revalidateOnFocus: true };
  }
}
`
  }
];

async function fetchCorpus(
  owner: string,
  repo: string,
  sha: string,
  paths: string[],
  fallback: CorpusFile[]
): Promise<{ files: CorpusFile[]; source: "raw.githubusercontent.com" | "local-fixture" }> {
  try {
    const fetched: CorpusFile[] = [];
    for (const p of paths) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${p}`, {
          signal: controller.signal
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        fetched.push({ path: p, content: await res.text() });
      } finally {
        clearTimeout(timer);
      }
    }
    return { files: fetched, source: "raw.githubusercontent.com" };
  } catch {
    return { files: fallback, source: "local-fixture" };
  }
}

async function benchmarkCorpus(name: string, files: CorpusFile[]) {
  const t0 = performance.now();
  let totalSymbols = 0;
  for (const f of files) {
    const syms = await extractAstSymbols(f.path, f.content);
    totalSymbols += syms.length;
  }
  const elapsedMs = performance.now() - t0;
  const filesPerSec = elapsedMs > 0 ? (files.length / (elapsedMs / 1000)) : 0;

  return {
    repo: name,
    filesParsed: files.length,
    totalSymbols,
    parseTimeMs: Number(elapsedMs.toFixed(2)),
    filesPerSec: Number(filesPerSec.toFixed(2))
  };
}

function benchmarkDiffVerifier() {
  const src = "export function add(a: number, b: number) {\n  const sum = a + b;\n  return sum;\n}\n";
  const cases = [
    {
      expected: "VERIFIED_CLEAN",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = Number(a) + Number(b);\n   return sum;\n }\n"
    },
    {
      expected: "FUZZY_MATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function add(a: number, b: number) {\n-  const sum = a + b;\n+  const sum = a + b + 0;\n   return sum;\n } // drift\n"
    },
    {
      expected: "HUNK_MISMATCH",
      diff: "--- a/m.ts\n+++ b/m.ts\n@@ -1,4 +1,4 @@\n export function wrong() {\n-  const x = 1;\n+  const x = 2;\n   return x;\n }\n"
    },
    {
      expected: "INVALID_DIFF",
      diff: "not a diff"
    }
  ];

  let passed = 0;
  for (const c of cases) {
    const res = verifyUnifiedDiff(src, c.diff);
    if (res.status === c.expected) passed += 1;
  }

  return {
    totalCases: cases.length,
    passed,
    accuracyPct: Number(((passed / cases.length) * 100).toFixed(2))
  };
}

async function main() {
  const flask = await fetchCorpus(
    "pallets",
    "flask",
    "494dc50a255ee9885c490ff452bb193012920211",
    ["src/flask/app.py", "src/flask/ctx.py", "src/flask/blueprints.py"],
    FLASK_FIXTURES
  );
  const swr = await fetchCorpus(
    "vercel",
    "swr",
    "HEAD",
    ["src/core/use-swr.ts", "src/core/serialize.ts", "src/core/config.ts"],
    SWR_FIXTURES
  );

  // Warm up WASM runtime before timing
  await extractAstSymbols("warmup.ts", "export function warmup() { return 1; }");
  await extractAstSymbols("warmup.py", "def warmup():\n    return 1\n");

  const flaskMetrics = await benchmarkCorpus("pallets/flask", flask.files);
  const swrMetrics = await benchmarkCorpus("vercel/swr", swr.files);
  const diffMetrics = benchmarkDiffVerifier();

  console.log(
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        sources: { flask: flask.source, swr: swr.source },
        astBenchmarks: [flaskMetrics, swrMetrics],
        diffVerifier: diffMetrics
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
