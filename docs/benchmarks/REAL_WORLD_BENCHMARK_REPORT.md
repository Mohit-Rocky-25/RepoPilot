# RepoPilot Real-World Full-Repository Benchmark Report

> Generated automatically by `npm run benchmark` (`scripts/benchmark.ts`) on **2026-12-23T04:56:36.444Z**  
> Environment: Node **v22.24.0** on **Linux 6.18.44-fc-v5705 (x64)**, 2 CPU cores, 7.8 GB RAM · Mode: **Live full-repo tarballs + local dogfood**

## 1. Executive Summary (Zero Fabricated Metrics)

| Subsystem | Measured Result | Scope / Corpus |
| :--- | :--- | :--- |
| **Repositories Indexed** | **7** (7 full/dogfood, 0 offline mini) | **946** total files · **621** code files · **6229** symbols |
| **Full-Corpus Retrieval** | R@1 **78.9%** · R@3 **92.3%** · R@5 **96.2%** · MRR **0.867** | **52** queries across real distractor files |
| **Symbol Ranking Top-3** | **94.2%** | Queries with ground-truth `expectedSymbol` |
| **Citation Validator (Adversarial)** | Precision **100%** · Recall **100%** · Hallucination Rejection **100%** · Weak-Support Detection **100%** | 20 claims (8 valid, 4 weak, 8 hallucinated/hostile) |
| **Stack Trace & Hypothesis Engine** | Frames **100%** · Culprit R@1 **100%** (8/8) · Category **100%** (6/6) · p50 **0.093 ms** / p95 **1.414 ms** | 10 messy multi-language traces (Node, Py, Go, Rust, Java, C#) |
| **Unified Diff Verifier (Adversarial)** | **17/17** (**100%**) · p50 **0.055 ms** / p95 **0.742 ms** | Clean, multi-hunk, fuzzy, CRLF, 200-line, mismatch, invalid |

## 2. Per-Repository Full-Corpus Results

| Repository | Language | SHA | Source | Files | Symbols | Index Speed | Arch Graph | Retrieval R@5 / MRR |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| `Mohit-Rocky-25/RepoPilot` | TypeScript/Python | `HEAD-lo` | Local dogfood | 151 (151 code) | 1437 (9.52/file) | 742.13 ms (203.47/s) | 13.69 ms (96n/133e) | — |
| `vercel/swr` | TypeScript | `8148ef0` | Full tarball | 346 (266 code) | 1280 (4.81/file) | 427.72 ms (621.9/s) | 4.31 ms (96n/95e) | 100% (MRR 0.772) |
| `pallets/flask` | Python | `49943b5` | Full tarball | 236 (80 code) | 1622 (20.27/file) | 149.15 ms (536.39/s) | 2.53 ms (86n/85e) | 88.9% (MRR 0.775) |
| `gin-gonic/gin` | Go | `fb80bbd` | Full tarball | 130 (99 code) | 1667 (16.84/file) | 349.49 ms (283.27/s) | 1.63 ms (89n/88e) | 88.9% (MRR 0.794) |
| `developit/mitt` | TypeScript | `6b41670` | Full tarball | 13 (3 code) | 28 (9.33/file) | 6.13 ms (489.22/s) | 0.3 ms (10n/9e) | 100% (MRR 1) |
| `pallets/itsdangerous` | Python | `672971d` | Full tarball | 50 (14 code) | 144 (10.29/file) | 14.28 ms (980.4/s) | 0.57 ms (41n/40e) | 100% (MRR 0.875) |
| `uber-go/ratelimit` | Go | `9f5703f` | Full tarball | 20 (8 code) | 51 (6.38/file) | 7.88 ms (1015.84/s) | 0.26 ms (18n/17e) | 100% (MRR 1) |

### Ingestion & Parser Diagnostics

| Repository | Download | Tar Extract | Archive / Extracted | Zero-Symbol Code | WASM / Heuristic | Query p50 / p95 / Max | Heap Δ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Mohit-Rocky-25/RepoPilot` | 0 ms | 5.82 ms | 0 KB / 1647.7 KB | 11/151 | 151 / 0 | — | +9.95 MB |
| `vercel/swr` | 660.63 ms | 9.81 ms | 244.8 KB / 1052.5 KB | 22/266 | 266 / 0 | 3.713 / 137.005 / 137.005 ms | +0.32 MB |
| `pallets/flask` | 139.58 ms | 9.9 ms | 722.9 KB / 1745.6 KB | 14/80 | 80 / 0 | 4.146 / 144.075 / 144.075 ms | +1.11 MB |
| `gin-gonic/gin` | 172.76 ms | 4.79 ms | 193.1 KB / 872 KB | 0/99 | 0 / 99 | 4.324 / 111.877 / 111.877 ms | +25.95 MB |
| `developit/mitt` | 70.03 ms | 0.31 ms | 7.9 KB / 22.7 KB | 0/3 | 3 / 0 | 0.144 / 5.417 / 5.417 ms | +2.03 MB |
| `pallets/itsdangerous` | 63.33 ms | 1.29 ms | 84.7 KB / 275.9 KB | 2/14 | 14 / 0 | 0.506 / 12.117 / 12.117 ms | +5.86 MB |
| `uber-go/ratelimit` | 55.04 ms | 0.38 ms | 12.9 KB / 42.3 KB | 1/8 | 0 / 8 | 0.213 / 4.921 / 4.921 ms | +3.16 MB |

## 3. Failures & Adversarial Edge Cases Caught

### Retrieval Misses (Recall@5)
- **`[flask-2]`** (`pallets/flask`): Where is Blueprint modular routing implemented? — expected `src/flask/blueprints.py`, `flask/blueprints.py`, got top-5 `src/flask/debughelpers.py`, `src/flask/wrappers.py`, `src/flask/sansio/app.py`, `docs/blueprints.rst`, `src/flask/app.py`
- **`[gin-8]`** (`gin-gonic/gin`): Where is DefaultEngine recovery setup helper defined? — expected `gin.go`, got top-5 `recovery.go`, `benchmarks_test.go`, `recovery_test.go`, `CHANGELOG.md`, `docs/doc.md`

### Citation Validator Failures
_None — 8/8 valid accepted, 8/8 hallucinated rejected, 4/4 weak flagged._

### Stack Trace & Hypothesis Engine Failures
_None — all 10 multi-language trace cases passed._

### Unified Diff Verifier Failures
_None — 16/16 diff verification cases passed._

## 4. Key Engineering Observations

1. Full-corpus retrieval missed **2/52** queries at Recall@5 (MRR **0.867**), revealing distractor interference that the old 3–8 file cherry-picked fixtures completely hid.
2. Slowest indexing corpus was **`Mohit-Rocky-25/RepoPilot`** (151 code files, 1437 symbols) in **742.13 ms** (203.47 files/s, heap Δ +9.95 MB).
3. Highest zero-symbol code-file ratio occurred in **`pallets/flask`** (14/80 = **17.5%** — typically barrel re-exports, test configs, type-only files, or lexical gaps).

## 5. Honest Limitations & What This Benchmark Does NOT Measure

- Does **not** evaluate live LLM generation quality (Ollama / Gemini / OpenAI / Groq prose coherence) because benchmark runs are deterministic and API-key-free.
- Does **not** measure real browser IndexedDB persistence or WebGL 3D rendering frame rates (covered separately by Playwright E2E and mobile audit specs).
- Tree-sitter WASM covers TypeScript/JavaScript/Python; Go/Rust/Java/C# rely on lexical heuristics and have higher false-negative rates on complex generics or macros.
- Archive ingestion is capped at 25 MB / 1,500 files per session; monorepos exceeding those caps are intentionally truncated or rejected.
