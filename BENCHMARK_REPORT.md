# RepoPilot Benchmark Report

> Generated automatically by [`python-engine/benchmarks/run_benchmarks.py`](python-engine/benchmarks/run_benchmarks.py) on **2026-12-06 10:01:11 UTC**  
> Environment: Python 3.11.9 on Windows 10 (100% local, zero paid APIs)

## Summary Metrics

| Benchmark | Measured Result | Target / Sample |
| --- | --- | --- |
| **Citation Grounding Precision** | **100.0%** (Recall: 100.0%, Hallucination Rejection: 100.0%) | 20 claims (10 grounded, 10 hallucinated) |
| **Traceback-to-Root-Cause Recall@1** | **100.0%** (15/15 exact enclosing symbols) | 15 multi-frame tracebacks |
| **Indexing Latency (RepoPilot Engine)** | **1589.39 ms** (14 files, 136 symbols) | Peak Memory: **1.84 MiB** |
| **Indexing Latency (500-File Polyglot Repo)** | **4335.39 ms** (500 files, 700 symbols) | Peak Memory: **2.08 MiB** |
| **Failure-Mode Resilience** | **5/5 PASS** | 5 hostile edge cases |

## 1. Citation Grounding Precision

Evaluates the 3-tier deterministic citation validator (path existence, line bounds, and backticked symbol presence) against real files in this repository:

- Total Claims Evaluated: `20` (`10` valid grounded, `10` deliberately hallucinated)
- True Positives: `10` | False Positives: `0`
- True Negatives: `10` | False Negatives: `0`
- **Precision:** `100.0%`
- **Hallucination Rejection Rate:** `100.0%`

## 2. Traceback-to-Root-Cause Recall@1

Evaluates `map_traceback_to_symbols` across `15` multi-frame Python stack traces pointing to real symbols inside `python-engine/src/repopilot/`:

- Exact Root-Cause Enclosing Symbol Matches (`@1`): `15 / 15`
- **Recall@1:** `100.0%`

## 3. Indexing Latency & Peak Memory Ceiling

Measured using `time.perf_counter()` and `tracemalloc` covering both polyglot AST/tree-sitter indexing (`index_directory`) and SQLite FTS5 + 128-dim vector RRF indexing (`RepoSearchEngine`):

| Corpus | Files | Symbols | Total Index + Search Latency | Peak Python Memory (`tracemalloc`) |
| --- | ---: | ---: | ---: | ---: |
| RepoPilot Engine (`python-engine/src/repopilot`) | 14 | 136 | 1589.39 ms | 1.84 MiB |
| Synthetic Multi-Language Repo (Python/TS/Go/Rust) | 500 | 700 | 4335.39 ms | 2.08 MiB |

## 4. Failure-Mode Resilience Matrix

| Hostile Input / Failure Mode | Observed Behavior | Status |
| --- | --- | --- |
| Non-GitHub SSRF URL | Rejected (SSRFViolationError) | **PASS** |
| GitHub 403/429 Rate Limit | Handled (RateLimitError) | **PASS** |
| Oversized Binary (>1 MB) | Skipped=1, Indexed=1 | **PASS** |
| Malformed Syntax File | Indexed without crash; patch syntax_valid=False | **PASS** |
| Offline Ollama Endpoint | Clean diagnostic error (URLError) | **PASS** |
