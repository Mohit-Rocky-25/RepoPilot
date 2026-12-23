# RepoPilot Real-World Full-Repository Benchmark Report

> Generated automatically by `npm run benchmark` (`scripts/benchmark.ts`) on **2026-12-23T04:47:59.106Z**  
> Environment: Node **v22.24.0** on **Linux 6.18.44-fc-v5705 (x64)**, 2 CPU cores, 7.8 GB RAM · Mode: **Live full-repo tarballs + local dogfood**

## 1. Executive Summary (Zero Fabricated Metrics)

| Subsystem | Measured Result | Scope / Corpus |
| :--- | :--- | :--- |
| **Repositories Indexed** | **7** (7 full/dogfood, 0 offline mini) | **946** total files · **621** code files · **12660** symbols |
| **Full-Corpus Retrieval** | R@1 **78.9%** · R@3 **92.3%** · R@5 **94.2%** · MRR **0.865** | **52** queries across real distractor files |
| **Symbol Ranking Top-3** | **96.2%** | Queries with ground-truth `expectedSymbol` |
| **Citation Validator (Adversarial)** | Precision **100%** · Recall **100%** · Hallucination Rejection **100%** · Weak-Support Detection **100%** | 20 claims (8 valid, 4 weak, 8 hallucinated/hostile) |
| **Stack Trace & Hypothesis Engine** | Frames **100%** · Culprit R@1 **100%** (8/8) · Category **100%** (6/6) · p50 **0.18 ms** / p95 **2.033 ms** | 10 messy multi-language traces (Node, Py, Go, Rust, Java, C#) |
| **Unified Diff Verifier (Adversarial)** | **17/17** (**100%**) · p50 **0.076 ms** / p95 **1.156 ms** | Clean, multi-hunk, fuzzy, CRLF, 200-line, mismatch, invalid |

## 2. Per-Repository Full-Corpus Results

| Repository | Language | SHA | Source | Files | Symbols | Index Speed | Arch Graph | Retrieval R@5 / MRR |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| `Mohit-Rocky-25/RepoPilot` | TypeScript/Python | `HEAD-lo` | Local dogfood | 151 (151 code) | 5932 (39.28/file) | 1611.78 ms (93.69/s) | 20.07 ms (96n/133e) | — |
| `vercel/swr` | TypeScript | `8148ef0` | Full tarball | 346 (266 code) | 3203 (12.04/file) | 560.2 ms (474.83/s) | 4.36 ms (96n/95e) | 88.9% (MRR 0.762) |
| `pallets/flask` | Python | `49943b5` | Full tarball | 236 (80 code) | 1622 (20.27/file) | 173.95 ms (459.9/s) | 2.65 ms (86n/85e) | 88.9% (MRR 0.775) |
| `gin-gonic/gin` | Go | `fb80bbd` | Full tarball | 130 (99 code) | 1667 (16.84/file) | 336.62 ms (294.1/s) | 1.56 ms (89n/88e) | 88.9% (MRR 0.794) |
| `developit/mitt` | TypeScript | `6b41670` | Full tarball | 13 (3 code) | 41 (13.67/file) | 10.02 ms (299.25/s) | 0.4 ms (10n/9e) | 100% (MRR 1) |
| `pallets/itsdangerous` | Python | `672971d` | Full tarball | 50 (14 code) | 144 (10.29/file) | 24.31 ms (575.88/s) | 0.85 ms (41n/40e) | 100% (MRR 0.875) |
| `uber-go/ratelimit` | Go | `9f5703f` | Full tarball | 20 (8 code) | 51 (6.38/file) | 11.59 ms (690.28/s) | 0.33 ms (18n/17e) | 100% (MRR 1) |

### Ingestion & Parser Diagnostics

| Repository | Download | Tar Extract | Archive / Extracted | Zero-Symbol Code | WASM / Heuristic | Query p50 / p95 / Max | Heap Δ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Mohit-Rocky-25/RepoPilot` | 0 ms | 15.55 ms | 0 KB / 1647.2 KB | 10/151 | 151 / 0 | — | +21.91 MB |
| `vercel/swr` | 287.8 ms | 9.51 ms | 244.8 KB / 1052.5 KB | 17/266 | 266 / 0 | 11.818 / 140.122 / 140.122 ms | +10.55 MB |
| `pallets/flask` | 163.29 ms | 8.84 ms | 722.9 KB / 1745.6 KB | 14/80 | 80 / 0 | 5.233 / 207.1 / 207.1 ms | +10.52 MB |
| `gin-gonic/gin` | 183.14 ms | 3.73 ms | 193.1 KB / 872 KB | 0/99 | 0 / 99 | 6.394 / 151.972 / 151.972 ms | +25.5 MB |
| `developit/mitt` | 63.23 ms | 0.53 ms | 7.9 KB / 22.7 KB | 0/3 | 3 / 0 | 0.245 / 4.588 / 4.588 ms | +2.08 MB |
| `pallets/itsdangerous` | 64.18 ms | 2.1 ms | 84.7 KB / 275.9 KB | 2/14 | 14 / 0 | 0.739 / 19.05 / 19.05 ms | +5.86 MB |
| `uber-go/ratelimit` | 63.71 ms | 0.44 ms | 12.9 KB / 42.3 KB | 1/8 | 0 / 8 | 0.304 / 7.902 / 7.902 ms | +3.16 MB |

## 3. Failures & Adversarial Edge Cases Caught

### Retrieval Misses (Recall@5)
- **`[swr-9]`** (`vercel/swr`): Where is the internal cache serializer helper defined? — expected `_internal/utils/cache.ts`, `core/types.ts`, got top-5 `src/_internal/utils/helper.ts`, `src/_internal/utils/mutate.ts`, `src/subscription/index.ts`, `src/_internal/index.ts`, `src/infinite/index.ts`
- **`[flask-2]`** (`pallets/flask`): Where is Blueprint modular routing implemented? — expected `src/flask/blueprints.py`, `flask/blueprints.py`, got top-5 `src/flask/debughelpers.py`, `src/flask/wrappers.py`, `src/flask/sansio/app.py`, `docs/blueprints.rst`, `src/flask/app.py`
- **`[gin-8]`** (`gin-gonic/gin`): Where is DefaultEngine recovery setup helper defined? — expected `gin.go`, got top-5 `recovery.go`, `benchmarks_test.go`, `recovery_test.go`, `CHANGELOG.md`, `docs/doc.md`

### Citation Validator Failures
_None — 8/8 valid accepted, 8/8 hallucinated rejected, 4/4 weak flagged._

### Stack Trace & Hypothesis Engine Failures
_None — all 10 multi-language trace cases passed._

### Unified Diff Verifier Failures
_None — 16/16 diff verification cases passed._

## 4. Key Engineering Observations

1. Full-corpus retrieval missed **3/52** queries at Recall@5 (MRR **0.865**), revealing distractor interference that the old 3–8 file cherry-picked fixtures completely hid.
2. Slowest indexing corpus was **`Mohit-Rocky-25/RepoPilot`** (151 code files, 5932 symbols) in **1611.78 ms** (93.69 files/s, heap Δ +21.91 MB).
3. Highest zero-symbol code-file ratio occurred in **`pallets/flask`** (14/80 = **17.5%** — typically barrel re-exports, test configs, type-only files, or lexical gaps).

## 5. Honest Limitations & What This Benchmark Does NOT Measure

- Does **not** evaluate live LLM generation quality (Ollama / Gemini / OpenAI / Groq prose coherence) because benchmark runs are deterministic and API-key-free.
- Does **not** measure real browser IndexedDB persistence or WebGL 3D rendering frame rates (covered separately by Playwright E2E and mobile audit specs).
- Tree-sitter WASM covers TypeScript/JavaScript/Python; Go/Rust/Java/C# rely on lexical heuristics and have higher false-negative rates on complex generics or macros.
- Archive ingestion is capped at 25 MB / 1,500 files per session; monorepos exceeding those caps are intentionally truncated or rejected.
