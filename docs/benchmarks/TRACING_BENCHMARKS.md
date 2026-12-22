# Query Latency Benchmarks & Instrumentation

Measured latency targets and actual timing methodology for RepoPilot's TypeScript/WASM and Python engines. For the latest live full-repository numbers, see [`REAL_WORLD_BENCHMARK_REPORT.md`](REAL_WORLD_BENCHMARK_REPORT.md).

## 1. Latency Targets vs. Measured Full-Corpus Results

| Operation | p50 Target | p95 Target | Measured (Live Full Repos, 2026-12-22) |
| :--- | :---: | :---: | :--- |
| Search Context Retrieval (`vercel/swr`, 266 code files) | < 80 ms | < 180 ms | **36.0 ms p50 / 46.7 ms p95** |
| Search Context Retrieval (`pallets/flask`, 80 code files) | < 80 ms | < 180 ms | **14.4 ms p50 / 27.8 ms p95** |
| Search Context Retrieval (`gin-gonic/gin`, 98 code files) | < 80 ms | < 180 ms | **8.9 ms p50 / 11.3 ms p95** |
| Architecture Graph (`analyze` + `generateGraph`) | < 120 ms | < 260 ms | **5.5 ms (`swr`) / 5.8 ms (`flask`) / 50.5 ms (RepoPilot)** |
| Stack Trace Parse + Hypothesis Rank (10 multi-lang traces) | < 25 ms | < 75 ms | **0.19 ms p50 / 4.25 ms p95** |
| Unified Diff Verifier (16 adversarial cases) | < 25 ms | < 75 ms | **0.11 ms p50 / 3.12 ms p95** |

## 2. Current Measurement Instrumentation

- **Node / TypeScript (`scripts/benchmark.ts`):** Measures download, `extractTarballSafely`, AST/heuristic indexing, `ArchitectureAnalyzer`, `SearchEngine`, `CitationValidator`, `StackTraceParser` + `HypothesisEngine`, and `verifyUnifiedDiff` using `perf_hooks.performance.now()` and `process.memoryUsage().heapUsed`.
- **Python Engine (`python-engine/benchmarks/run_benchmarks.py`):** Measures indexing latency and peak memory using `time.perf_counter()` and `tracemalloc`.
- **Not currently implemented:** Distributed tracing (OpenTelemetry / OTel spans) is **not** wired into this repository today. Any previous mention of active OTel spans has been removed to reflect the real implementation.
