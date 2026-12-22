# RepoPilot Real-World Full-Repository Benchmark Report

> Generated automatically by `npm run benchmark` (`scripts/benchmark.ts`) on **2026-12-22T16:30:24.407Z**  
> Environment: Node **v24.18.0** on **Windows_NT 10.0.26300 (x64)**, 16 CPU cores, 15.3 GB RAM · Mode: **Live full-repo tarballs + local dogfood**

## 1. Executive Summary (Zero Fabricated Metrics)

| Subsystem | Measured Result | Scope / Corpus |
| :--- | :--- | :--- |
| **Repositories Indexed** | **7** (7 full/dogfood, 0 offline mini) | **947** total files · **621** code files · **12465** symbols |
| **Full-Corpus Retrieval** | R@1 **73.1%** · R@3 **92.3%** · R@5 **92.3%** · MRR **0.81** | **52** queries across real distractor files |
| **Symbol Ranking Top-3** | **94.2%** | Queries with ground-truth `expectedSymbol` |
| **Citation Validator (Adversarial)** | Precision **100%** · Recall **100%** · Hallucination Rejection **100%** · Weak-Support Detection **100%** | 20 claims (8 valid, 4 weak, 8 hallucinated/hostile) |
| **Stack Trace & Hypothesis Engine** | Frames **100%** · Culprit R@1 **100%** (8/8) · Category **100%** (6/6) · p50 **0.192 ms** / p95 **4.248 ms** | 10 messy multi-language traces (Node, Py, Go, Rust, Java, C#) |
| **Unified Diff Verifier (Adversarial)** | **15/16** (**93.8%**) · p50 **0.113 ms** / p95 **3.117 ms** | Clean, multi-hunk, fuzzy, CRLF, 200-line, mismatch, invalid |

## 2. Per-Repository Full-Corpus Results

| Repository | Language | SHA | Source | Files | Symbols | Index Speed | Arch Graph | Retrieval R@5 / MRR |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| `Mohit-Rocky-25/RepoPilot` | TypeScript/Python | `HEAD-lo` | Local dogfood | 152 (152 code) | 5946 (39.12/file) | 3407.53 ms (44.61/s) | 50.49 ms (97n/100e) | — |
| `vercel/swr` | TypeScript | `8148ef0` | Full tarball | 346 (266 code) | 3203 (12.04/file) | 1069.2 ms (248.78/s) | 5.49 ms (96n/95e) | 66.7% (MRR 0.386) |
| `pallets/flask` | Python | `49943b5` | Full tarball | 236 (80 code) | 1622 (20.27/file) | 444.24 ms (180.08/s) | 5.78 ms (86n/85e) | 100% (MRR 0.741) |
| `gin-gonic/gin` | Go | `fb80bbd` | Full tarball | 130 (98 code) | 1458 (14.88/file) | 609.86 ms (160.69/s) | 2.87 ms (89n/88e) | 88.9% (MRR 0.833) |
| `developit/mitt` | TypeScript | `6b41670` | Full tarball | 13 (3 code) | 41 (13.67/file) | 21.09 ms (142.27/s) | 0.54 ms (10n/9e) | 100% (MRR 0.944) |
| `pallets/itsdangerous` | Python | `672971d` | Full tarball | 50 (14 code) | 144 (10.29/file) | 46.83 ms (298.97/s) | 1.31 ms (41n/40e) | 100% (MRR 1) |
| `uber-go/ratelimit` | Go | `9f5703f` | Full tarball | 20 (8 code) | 51 (6.38/file) | 22.16 ms (360.97/s) | 0.53 ms (18n/17e) | 100% (MRR 1) |

### Ingestion & Parser Diagnostics

| Repository | Download | Tar Extract | Archive / Extracted | Zero-Symbol Code | WASM / Heuristic | Query p50 / p95 / Max | Heap Δ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Mohit-Rocky-25/RepoPilot` | 0 ms | 91.8 ms | 0 KB / 1707.4 KB | 10/152 | 152 / 0 | — | +28.75 MB |
| `vercel/swr` | 6312.25 ms | 20.28 ms | 244.8 KB / 1052.5 KB | 17/266 | 266 / 0 | 36.017 / 46.714 / 46.714 ms | +2.31 MB |
| `pallets/flask` | 17297 ms | 20.51 ms | 722.9 KB / 1745.6 KB | 14/80 | 80 / 0 | 14.408 / 27.76 / 27.76 ms | +0.58 MB |
| `gin-gonic/gin` | 1176.94 ms | 8.5 ms | 193.1 KB / 872 KB | 0/98 | 0 / 98 | 8.862 / 11.31 / 11.31 ms | +9.35 MB |
| `developit/mitt` | 2205.3 ms | 2.12 ms | 7.9 KB / 22.7 KB | 0/3 | 3 / 0 | 0.319 / 0.537 / 0.537 ms | +2.2 MB |
| `pallets/itsdangerous` | 772.59 ms | 5.1 ms | 84.7 KB / 275.9 KB | 2/14 | 14 / 0 | 1.22 / 2.113 / 2.113 ms | +6.14 MB |
| `uber-go/ratelimit` | 1300.92 ms | 1.03 ms | 12.9 KB / 42.3 KB | 1/8 | 0 / 8 | 0.761 / 1.897 / 1.897 ms | +3.16 MB |

## 3. Failures & Adversarial Edge Cases Caught

### Retrieval Misses (Recall@5)
- **`[swr-4]`** (`vercel/swr`): Where are global SWRConfig options and context defined? — expected `_internal/utils/config.ts`, `src/utils/config.ts`, `core/use-swr.ts`, got top-5 `src/_internal/utils/config-context.ts`, `src/index/use-swr.ts`, `src/infinite/index.ts`, `src/mutation/index.ts`, `src/_internal/types.ts`
- **`[swr-6]`** (`vercel/swr`): Where are SWR TypeScript type definitions declared? — expected `core/types.ts`, `_internal/types.ts`, `src/types.ts`, got top-5 `src/_internal/utils/hash.ts`, `src/infinite/index.ts`, `src/subscription/index.ts`, `src/index/use-swr.ts`, `src/infinite/types.ts`
- **`[swr-8]`** (`vercel/swr`): Where is mergeConfigurations helper defined for merging SWR options? — expected `_internal/utils/config.ts`, `core/types.ts`, got top-5 `src/infinite/index.ts`, `src/mutation/index.ts`, `src/subscription/index.ts`, `src/_internal/utils/helper.ts`, `src/mutation/types.ts`
- **`[gin-8]`** (`gin-gonic/gin`): Where is DefaultEngine recovery setup helper defined? — expected `gin.go`, got top-5 `recovery.go`, `test_helpers.go`, `recovery_test.go`, `binding/form_mapping_test.go`, `benchmarks_test.go`

### Citation Validator Failures
_None — 8/8 valid accepted, 8/8 hallucinated rejected, 4/4 weak flagged._

### Stack Trace & Hypothesis Engine Failures
_None — all 10 multi-language trace cases passed._

### Unified Diff Verifier Failures
- fuzzy-leading-drift: expected FUZZY_MATCH, got HUNK_MISMATCH (Hunk context lines do not match the pinned-SHA source file.)

## 4. Key Engineering Observations

1. Full-corpus retrieval missed **4/52** queries at Recall@5 (MRR **0.81**), revealing distractor interference that the old 3–8 file cherry-picked fixtures completely hid.
2. Slowest indexing corpus was **`Mohit-Rocky-25/RepoPilot`** (152 code files, 5946 symbols) in **3407.53 ms** (44.61 files/s, heap Δ +28.75 MB).
3. Highest zero-symbol code-file ratio occurred in **`pallets/flask`** (14/80 = **17.5%** — typically barrel re-exports, test configs, type-only files, or lexical gaps).
4. Adversarial Diff Verifier surfaced **1** failure(s) across 16 patch cases.

## 5. Honest Limitations & What This Benchmark Does NOT Measure

- Does **not** evaluate live LLM generation quality (Ollama / Gemini / OpenAI / Groq prose coherence) because benchmark runs are deterministic and API-key-free.
- Does **not** measure real browser IndexedDB persistence or WebGL 3D rendering frame rates (covered separately by Playwright E2E and mobile audit specs).
- Tree-sitter WASM covers TypeScript/JavaScript/Python; Go/Rust/Java/C# rely on lexical heuristics and have higher false-negative rates on complex generics or macros.
- Archive ingestion is capped at 25 MB / 1,500 files per session; monorepos exceeding those caps are intentionally truncated or rejected.
