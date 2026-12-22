# RepoPilot Real-World Full-Repository Benchmark Report

> Generated automatically by `npm run benchmark` (`scripts/benchmark.ts`) on **2026-12-22T16:40:51.367Z**  
> Environment: Node **v24.18.0** on **Windows_NT 10.0.26300 (x64)**, 16 CPU cores, 15.3 GB RAM · Mode: **Live full-repo tarballs + local dogfood**

## 1. Executive Summary (Zero Fabricated Metrics)

| Subsystem | Measured Result | Scope / Corpus |
| :--- | :--- | :--- |
| **Repositories Indexed** | **7** (7 full/dogfood, 0 offline mini) | **947** total files · **621** code files · **12469** symbols |
| **Full-Corpus Retrieval** | R@1 **80.8%** · R@3 **94.2%** · R@5 **98.1%** · MRR **0.884** | **52** queries across real distractor files |
| **Symbol Ranking Top-3** | **96.2%** | Queries with ground-truth `expectedSymbol` |
| **Citation Validator (Adversarial)** | Precision **100%** · Recall **100%** · Hallucination Rejection **100%** · Weak-Support Detection **100%** | 20 claims (8 valid, 4 weak, 8 hallucinated/hostile) |
| **Stack Trace & Hypothesis Engine** | Frames **100%** · Culprit R@1 **100%** (8/8) · Category **100%** (6/6) · p50 **0.461 ms** / p95 **5.421 ms** | 10 messy multi-language traces (Node, Py, Go, Rust, Java, C#) |
| **Unified Diff Verifier (Adversarial)** | **17/17** (**100%**) · p50 **0.157 ms** / p95 **3.255 ms** | Clean, multi-hunk, fuzzy, CRLF, 200-line, mismatch, invalid |

## 2. Per-Repository Full-Corpus Results

| Repository | Language | SHA | Source | Files | Symbols | Index Speed | Arch Graph | Retrieval R@5 / MRR |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| `Mohit-Rocky-25/RepoPilot` | TypeScript/Python | `HEAD-lo` | Local dogfood | 152 (152 code) | 5950 (39.14/file) | 3102.88 ms (48.99/s) | 54.78 ms (97n/100e) | — |
| `vercel/swr` | TypeScript | `8148ef0` | Full tarball | 346 (266 code) | 3203 (12.04/file) | 1146.28 ms (232.06/s) | 4.82 ms (96n/95e) | 100% (MRR 0.717) |
| `pallets/flask` | Python | `49943b5` | Full tarball | 236 (80 code) | 1622 (20.27/file) | 459.69 ms (174.03/s) | 5.4 ms (86n/85e) | 100% (MRR 0.833) |
| `gin-gonic/gin` | Go | `fb80bbd` | Full tarball | 130 (98 code) | 1458 (14.88/file) | 839.81 ms (116.69/s) | 3.35 ms (89n/88e) | 88.9% (MRR 0.833) |
| `developit/mitt` | TypeScript | `6b41670` | Full tarball | 13 (3 code) | 41 (13.67/file) | 25.38 ms (118.22/s) | 0.91 ms (10n/9e) | 100% (MRR 0.944) |
| `pallets/itsdangerous` | Python | `672971d` | Full tarball | 50 (14 code) | 144 (10.29/file) | 48.85 ms (286.6/s) | 1.36 ms (41n/40e) | 100% (MRR 1) |
| `uber-go/ratelimit` | Go | `9f5703f` | Full tarball | 20 (8 code) | 51 (6.38/file) | 22.3 ms (358.75/s) | 0.71 ms (18n/17e) | 100% (MRR 1) |

### Ingestion & Parser Diagnostics

| Repository | Download | Tar Extract | Archive / Extracted | Zero-Symbol Code | WASM / Heuristic | Query p50 / p95 / Max | Heap Δ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Mohit-Rocky-25/RepoPilot` | 0 ms | 175.29 ms | 0 KB / 1709.3 KB | 10/152 | 152 / 0 | — | +26.77 MB |
| `vercel/swr` | 1288.03 ms | 31.67 ms | 244.8 KB / 1052.5 KB | 17/266 | 266 / 0 | 28.817 / 43.714 / 43.714 ms | +7.77 MB |
| `pallets/flask` | 1186.96 ms | 20.46 ms | 722.9 KB / 1745.6 KB | 14/80 | 80 / 0 | 12.442 / 19.846 / 19.846 ms | -6.34 MB |
| `gin-gonic/gin` | 1704.28 ms | 8.26 ms | 193.1 KB / 872 KB | 0/98 | 0 / 98 | 15.109 / 17.012 / 17.012 ms | +7.82 MB |
| `developit/mitt` | 360.88 ms | 1.25 ms | 7.9 KB / 22.7 KB | 0/3 | 3 / 0 | 0.65 / 1.064 / 1.064 ms | +2.09 MB |
| `pallets/itsdangerous` | 800.73 ms | 4.48 ms | 84.7 KB / 275.9 KB | 2/14 | 14 / 0 | 1.053 / 1.709 / 1.709 ms | +6.04 MB |
| `uber-go/ratelimit` | 357.26 ms | 0.91 ms | 12.9 KB / 42.3 KB | 1/8 | 0 / 8 | 0.637 / 1.743 / 1.743 ms | +3.28 MB |

## 3. Failures & Adversarial Edge Cases Caught

### Retrieval Misses (Recall@5)
- **`[gin-8]`** (`gin-gonic/gin`): Where is DefaultEngine recovery setup helper defined? — expected `gin.go`, got top-5 `recovery.go`, `recovery_test.go`, `benchmarks_test.go`

### Citation Validator Failures
_None — 8/8 valid accepted, 8/8 hallucinated rejected, 4/4 weak flagged._

### Stack Trace & Hypothesis Engine Failures
_None — all 10 multi-language trace cases passed._

### Unified Diff Verifier Failures
_None — 16/16 diff verification cases passed._

## 4. Key Engineering Observations

1. Full-corpus retrieval missed **1/52** queries at Recall@5 (MRR **0.884**), revealing distractor interference that the old 3–8 file cherry-picked fixtures completely hid.
2. Slowest indexing corpus was **`Mohit-Rocky-25/RepoPilot`** (152 code files, 5950 symbols) in **3102.88 ms** (48.99 files/s, heap Δ +26.77 MB).
3. Highest zero-symbol code-file ratio occurred in **`pallets/flask`** (14/80 = **17.5%** — typically barrel re-exports, test configs, type-only files, or lexical gaps).

## 5. Honest Limitations & What This Benchmark Does NOT Measure

- Does **not** evaluate live LLM generation quality (Ollama / Gemini / OpenAI / Groq prose coherence) because benchmark runs are deterministic and API-key-free.
- Does **not** measure real browser IndexedDB persistence or WebGL 3D rendering frame rates (covered separately by Playwright E2E and mobile audit specs).
- Tree-sitter WASM covers TypeScript/JavaScript/Python; Go/Rust/Java/C# rely on lexical heuristics and have higher false-negative rates on complex generics or macros.
- Archive ingestion is capped at 25 MB / 1,500 files per session; monorepos exceeding those caps are intentionally truncated or rejected.
