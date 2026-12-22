# Query Latency Benchmarks & Instrumentation

Measured latency targets and actual timing methodology for RepoPilot's TypeScript/WASM and Python engines. For the latest live full-repository numbers, see [`REAL_WORLD_BENCHMARK_REPORT.md`](REAL_WORLD_BENCHMARK_REPORT.md).

## 1. Latency Targets vs. Measured Full-Corpus Results

| Operation | p50 Target | p95 Target | Measured (Live Full Repos, 2026-12-22) |
| :--- | :---: | :---: | :--- |
| Search Context Retrieval (`vercel/swr`, 266 code files) | < 80 ms | < 180 ms | **28.8 ms p50 / 43.7 ms p95** |
| Search Context Retrieval (`pallets/flask`, 80 code files) | < 80 ms | < 180 ms | **12.4 ms p50 / 19.8 ms p95** |
| Search Context Retrieval (`gin-gonic/gin`, 98 code files) | < 80 ms | < 180 ms | **15.1 ms p50 / 17.0 ms p95** |
| Architecture Graph (`analyze` + `generateGraph`) | < 120 ms | < 260 ms | **4.8 ms (`swr`) / 5.4 ms (`flask`) / 54.8 ms (RepoPilot)** |
| Stack Trace Parse + Hypothesis Rank (10 multi-lang traces) | < 25 ms | < 75 ms | **0.46 ms p50 / 5.42 ms p95** |
| Unified Diff Verifier (17 adversarial cases) | < 25 ms | < 75 ms | **0.16 ms p50 / 3.26 ms p95** |

## 2. Current Measurement Instrumentation

- **Node / TypeScript (`scripts/benchmark.ts`):** Measures download, `extractTarballSafely`, AST/heuristic indexing, `ArchitectureAnalyzer`, `SearchEngine`, `CitationValidator`, `StackTraceParser` + `HypothesisEngine`, and `verifyUnifiedDiff` using `perf_hooks.performance.now()` and `process.memoryUsage().heapUsed`.
- **Python Engine (`python-engine/benchmarks/run_benchmarks.py`):** Measures indexing latency and peak memory using `time.perf_counter()` and `tracemalloc`.
- **Not currently implemented:** Distributed tracing (OpenTelemetry / OTel spans) is **not** wired into this repository today. Any previous mention of active OTel spans has been removed to reflect the real implementation.
