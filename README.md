# RepoPilot

**Read-only codebase explorer, Tree-sitter WASM symbol indexer, 2D/3D architecture visualizer, and citation-verified debugging workbench.**

[![CI](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-0270B8.svg)](tsconfig.json)
[![Python Engine Coverage](https://img.shields.io/badge/Python%20Coverage-92.2%25-0F766E.svg)](python-engine/)
[![License: MIT](https://img.shields.io/badge/License-MIT-16A34A.svg)](LICENSE)

[Live Website (`repo-pilot-git.vercel.app`)](https://repo-pilot-git.vercel.app) · [Real-World Benchmarks](docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md) · [Design System](DESIGN.md) · [Security Policy](SECURITY.md) · [Deployment](DEPLOYMENT.md) · [Contributing](CONTRIBUTING.md)

---

## 1. Overview

RepoPilot lets developers inspect unfamiliar public GitHub repositories or local folders directly in the browser without cloning, mandatory API keys, or persistent server databases.

- **Deterministic core (zero AI required):** Directory browsing, Tree-sitter WASM AST indexing (TypeScript/TSX, JavaScript, Python) with lexical fallback (Go, Rust, Java, Kotlin, C#), production-weighted lexical + symbol retrieval, manifest-based architecture graphs, stack-trace parsing, and in-memory unified diff verification all work offline with zero API spend.
- **Commit-SHA pinned references:** GitHub imports resolve branches to an immutable commit SHA so explorer paths, `/architecture?owner=&repo=&sha=` deep links, stack frames, and answer coordinates (`path:start-end#symbol`) stay reproducible. Citations are verified to exist in the pinned commit; invalid citations are stripped and relevance is flagged, not guaranteed.
- **Optional AI modes:** Pair deterministic retrieval with **Local Ollama**, a browser-isolated **Bring-Your-Own API key** (`sessionStorage` only), or an optional hosted free tier when `HOSTED_AI_API_KEY` is configured on the deployment host.
- **Strict read-only safety:** Untrusted repository code is never executed. Candidate patches are checked purely in memory and clearly labeled for human review.

---

## 2. Workspaces & Routes

| Workspace | Route | Key Capabilities |
| :--- | :--- | :--- |
| **Landing & Quick Import** | `/` | Editorial `Newsreader` + `Inter` + `JetBrains Mono` workbench intro, live repo URL import, local folder trigger, quick-try chips (`vercel/swr`, `pallets/flask`, `gin-gonic/gin`), interactive 3-tab preview, and measured full-repo benchmark table |
| **Code Explorer** | `/explore` | Dual-pane file tree, syntax-highlighted `<CodeViewer>` with line anchors, AST symbol jump chips, local folder picker (File System Access API / `webkitdirectory`), deep links carrying `?owner=&repo=&sha=` into `/architecture`, `/assistant`, and `/debugging` |
| **Architecture & 3D Map** | `/architecture` | Accepts direct `?owner=&repo=&sha=` links (`<Suspense>`), auto-runs `/api/architecture`, renders interactive 2D dependency graph (default), Three.js WebGL 3D view, DOMParser-sanitized Mermaid diagrams, manifest briefs, and health checks |
| **Search & Symbols** | `/search` | Multi-modal symbol, path, and exact-text search with language filters (`Ctrl+K` / `/`) |
| **Code Assistant** | `/assistant` | Grounded Q&A workbench with 4,000-token bounded context, XML-delimited `<untrusted_repo_content>` isolation, 3-pass citation validation, and offline pre-recorded sample mode (`?mode=sample`) |
| **Debugging & Patches** | `/debugging`, `/patches` | Multi-language stack-trace parser (Node/V8 + ANSI + `node:internal`, Python bottom-up chained tracebacks, Go module panics, Rust, Java/JPMS, C#/.NET), open GitHub issue triage drawer, hypothesis ranking, in-memory diff verification (`diff` `fuzzFactor` 0/1), and PR Markdown export |
| **Workplace & History** | `/workplace`, `/history` | Optional IndexedDB workspace snapshots and recent repo history gated by a non-blocking privacy preferences banner (`rp_cookie_consent`) |
| **Auth & Settings** | `/login`, `/settings`, `/settings/ai` | Stateless Auth.js v5 GitHub & Google OAuth, rate-limit inspector, Ollama diagnostic probe, theme switcher (Light / Dark / System), and BYO AI provider config |

---

## 3. Present System Architecture

```mermaid
flowchart LR
  User["Browser UI (Next.js 14 App Router)"] --> Import["/api/github/import"]
  Import --> Cache{"Principal-scoped SHA Cache"}
  Cache -- "HIT (sha provided)" --> GenRL["Rate Limit: general (30/min fallback)"]
  Cache -- "MISS (uncached)" --> IngestRL["Rate Limit: ingest (5/min fallback)"]
  IngestRL --> Tarball["SSRF Guard & extractTarballSafely (25 MB / 1,500 files)"]
  GenRL --> Engine["Client & Domain Packages (packages/*)"]
  Tarball --> Engine
  Engine --> WASM["Tree-sitter WASM + Lexical Fallback"]
  Engine --> Arch["ArchitectureAnalyzer & 2D/3D Graph"]
  Engine --> Search["SearchEngine (production-weighted + symbol defs)"]
  Search --> Assistant["Bounded RAG + CitationValidator"]
  Engine --> Debug["StackTraceParser + HypothesisEngine + DiffVerifier"]
  User -. "Optional localhost probe (1s)" .-> PyEngine["python-engine (FastAPI + FTS5 + LibCST + MCP)"]
```

### Key Architectural Details
- **Stateless Auth & GitHub Quota Waterfall:** Auth.js v5 (`next-auth@beta`) stores encrypted `HttpOnly` JWT sessions (`AUTH_SECRET`) for GitHub (`read:user`) and Google OAuth. GitHub calls follow User Bearer → App OAuth Basic fallback → `ETag` `304` revalidation + `raw.githubusercontent.com` / `codeload.github.com` tarball fetch.
- **Cache-Aware Rate Limiting (`src/app/api/github/import/route.ts` & `src/lib/rateLimiter.ts`):** Distributed Upstash Redis rate limiting activates when `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are set. Otherwise, strict in-memory fallbacks protect the server (`ingest`: `5/min`, `general`: `30/min`, `ai`: `5/min`, `debug`: `10/min`). Cached immutable-SHA hits are checked **before** `ingest` and billed to `general`, preventing repo switching from triggering `429` lockouts.
- **Domain Packages (`packages/`):** Strict TypeScript + Zod contracts organized across `@repopilot/core`, `@repopilot/github`, `@repopilot/indexer`, `@repopilot/search`, `@repopilot/analysis`, `@repopilot/ai`, `@repopilot/debugging`, and `@repopilot/execution`.
- **Visual System (`src/styles/globals.css`, `tailwind.config.ts`, `src/app/layout.tsx`):**
  - **Typography:** `Newsreader` editorial serif (`h1`/`h2`, `adjustFontFallback: false`), `Inter` sans (UI/body), `JetBrains Mono` (code/paths/SHAs).
  - **Color Tokens:** Light Cool Cloud (`#F6F9FC`) and Dark Midnight Slate (`#070B12`) anchored by **Sky Blue** primary (`#0270B8` / `#7DD3FC`), paired with **Sea-Teal** (`#0F766E` / `#5EEAD4`) and **Royal Violet** (`#6D28D9` / `#C4B5FD`), plus semantic Emerald / Amber / Rose and high-contrast Midnight Navy code viewports (`#0F1722` / `#0B111B`).
  - **Privacy UI:** Non-blocking `role="region"` banner instead of a blocking dialog; cookieless Vercel Analytics activates only when `VERCEL === "1"`.

---

## 4. Optional Python Engine & MCP Server (`python-engine/`)

When running locally, the web app probes `NEXT_PUBLIC_PYTHON_ENGINE_URL` (`http://127.0.0.1:8000/health`, 1s timeout) and cleanly falls back to the browser/TypeScript engine if absent.

- **Capabilities:** Native Python `ast` + `tree-sitter-language-pack` indexing, SQLite `FTS5` BM25 + 128-dim vector Reciprocal Rank Fusion (`k=60`), LibCST comment-preserving patch generation, shallow-clone workspace ingestion (`REPOPILOT_ALLOWED_ROOTS` contained), and isolated temporary `git worktree` test verification (`validate_test_command` allowlist).
- **Quality Gates:** `ruff` clean, `mypy` strict (`24` files), `pytest` **`28/28` passing at `92.21%` coverage** (`>=90%` threshold).
- **MCP Server (`repopilot mcp`):** Exposes `index_repository`, `hybrid_search`, `map_traceback`, `triage_github_issues`, `investigate_github_issue`, and `generate_cst_patch` over `stdio`:

```json
{
  "mcpServers": {
    "repopilot": {
      "command": "repopilot",
      "args": ["mcp"]
    }
  }
}
```

---

## 5. Quick Start

**Prerequisites:** Node.js `18.18+`, npm `9+` (optional: Python `3.11+` for `python-engine/`, [Ollama](https://ollama.com) for local models).

```bash
git clone https://github.com/Mohit-Rocky-25/RepoPilot.git
cd RepoPilot
npm ci
cp .env.example .env.local   # Optional: public repos work without keys
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Env Variable | Purpose |
| :--- | :--- |
| `AUTH_SECRET`, `AUTH_GITHUB_ID/SECRET`, `AUTH_GOOGLE_ID/SECRET` | Auth.js v5 OAuth login & elevated GitHub quota |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Distributed rate limiting (replaces strict `5/min` in-memory `ingest` cap) |
| `ENABLE_HOSTED_AI_FREE_TIER`, `HOSTED_AI_API_KEY` | Optional server-hosted free AI tier (otherwise `configured: false`) |
| `REPOPILOT_ALLOWED_ROOTS` | Optional workspace root allowlist for `python-engine` API endpoints |

```bash
# Optional Python Engine
cd python-engine && pip install -e ".[dev]"
repopilot index ..
repopilot serve --port 8000

# Or Docker Compose (Web UI + Python Engine)
docker compose up --build
```

---

## 6. Verification & Real-World Benchmarks

```bash
npm run security:scan  # Secret scan
npm run theme:check    # Hardcoded hex scan + WCAG contrast tests (30 tests)
npm run typecheck      # Strict TypeScript check
npm run lint           # Next.js ESLint
npm test               # Vitest suites (53 files, 371 tests)
npm run eval           # Fixture eval harness (6 repos, 52 questions)
npm run benchmark      # Full-repo live tarball + adversarial suites
npm run build          # Next.js production build (32 pages)
npm run test:e2e       # Playwright Desktop Chrome & iPhone 14 (92 tests)
```

### Live Full-Repository Benchmarks (`npm run benchmark`, 2026-12-22)

Evaluates **7 full corpora** (**947** total files, **621** code files, **12,469** symbols — 6 live commit-pinned `codeload.github.com` tarballs + `Mohit-Rocky-25/RepoPilot` dogfood) with zero fabricated citations. Full report: [`docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md`](docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md).

| Subsystem | Before Fixes (Full Repos) | After Fixes (Full Repos) | Notes |
| :--- | :---: | :---: | :--- |
| **Full-Corpus Retrieval (52 queries)** | R@1 `28.8%` · R@3 `61.5%` · R@5 `75.0%` · MRR `0.480` | **R@1 `80.8%` · R@3 `94.2%` · R@5 `98.1%` · MRR `0.884`** | Down-ranked test/example/bench files, matched stems, added query stopwords, deduped exact symbols |
| **`vercel/swr` (`266` code files, `3,203` syms)** | R@5 `22.2%` · MRR `0.188` | **R@5 `100.0%` · MRR `0.717`** | `1,146 ms` index (`232.1 files/s`), `4.8 ms` arch graph |
| **`pallets/flask` (`80` code files, `1,622` syms)** | R@5 `88.9%` · MRR `0.384` | **R@5 `100.0%` · MRR `0.833`** | `460 ms` index (`174.0 files/s`), `5.4 ms` arch graph |
| **`gin-gonic/gin` (`98` code files, `1,458` syms)** | R@5 `66.7%` · MRR `0.344` | **R@5 `88.9%` · MRR `0.833`** | `840 ms` index (`116.7 files/s`), `3.4 ms` arch graph |
| **Symbol Ranking Top-3** | `94.2%` | **`96.2%`** | Across queries with `expectedSymbol` |
| **Adversarial Citation Validator (`20` claims)** | P `100%` · Rej `100%` · Weak `100%` | **P `100%` · R `100%` · Rej `100%` · Weak `100%`** | 8 valid, 4 weak-support, 8 hallucinated/traversal/OOB |
| **Stack Trace & Hypothesis (`10` traces)** | Frames `70.0%` · Culprit R@1 `87.5%` (`7/8`) | **Frames `100.0%` · Culprit R@1 `100.0%` (`8/8`)** | Added `node:` + JPMS `java.base/` parsing & Python bottom-up ranking |
| **Adversarial Diff Verifier (`17` cases)** | `15/16` (`93.8%`) | **`17/17` (`100%`)** | Includes safe `HUNK_MISMATCH` on changed signatures + shifted line offsets |

> Legacy mini-fixture harness (`npm run eval` -> [`docs/eval-results.md`](docs/eval-results.md)) is retained for quick offline regression checks (fixed denominator bug `51/51 = 100%` and strict scoring `98/104 = 94.2%`), while `npm run benchmark` is the primary real-world measurement suite.

---

## 7. Comparison vs. Alternatives

| Dimension | RepoPilot | DeepWiki | Aider | Sourcegraph Cody |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Workflow** | Read-only browser AST explorer, 2D/3D maps, verified debugging | AI-generated repository documentation wiki | Terminal paired coding agent | IDE enterprise code assistant & search |
| **Setup & Onboarding** | Zero setup for public repos | Cloud repo ingestion | `pip install`, local clone, API key | IDE extension & server/account setup |
| **Offline Core Operation** | Browsing, AST symbols, 2D/3D maps, lexical search work offline | Cloud platform required | Tree-sitter map local; edits need LLM | Cloud or self-hosted server required |
| **Citation Verification** | 3-pass check (commit file, span bounds, support check) | Doc-level references | No line-span verification on output | Linked to SCIP graph |
| **Code Modification & Editing** *(RepoPilot Loses)* | **LOSS (Read-Only):** Generates reviewable unified diffs only | Generates docs only | **WIN:** Edits disk files, commits, runs tests | **WIN:** Direct in-editor refactoring |
| **Multi-Repo & Enterprise Scope** *(RepoPilot Loses)* | **LOSS (Single-Repo):** 25 MB / 1,500-file cap | Multi-repo doc workspaces | Single local git repo | **WIN:** Cross-repo org indexing |
| **Type-Aware Semantic Intelligence** *(RepoPilot Loses)* | **LOSS (AST & Heuristics):** Tree-sitter WASM + regex fallback; no compiler LSP | Static AST only | Tree-sitter PageRank map | **WIN:** Compiler-grade SCIP/LSIF graph |
| **Credential Boundary** | Auth.js `HttpOnly` JWT + browser-only `sessionStorage` BYO keys | Cloud-hosted index | Local CLI env vars | Enterprise cloud/on-prem |

### Summary of Where RepoPilot Loses
1. **No Autonomous Code Editing:** Intentionally read-only; use **Aider** or **Cody** when you want an agent writing directly to disk.
2. **No Compiler Type-Checker:** Uses Tree-sitter WASM (TS/JS/Python) and lexical heuristics (Go/Rust/Java/Kotlin/C#) rather than full LSIF/SCIP language servers.
3. **Single-Repository Cap:** Capped at `25 MB` tarballs / `1,500` files / `100 KB` per source file (`64 KB` stack traces).
4. **Known Operational & Benchmark Gaps:** Without Upstash Redis env vars, uncached imports share a strict `5/min` per-instance fallback limit; without `HOSTED_AI_API_KEY`, Hosted Free AI reports `configured: false`. Benchmarks do not include OTel spans or live LLM prose grading. Single remaining full-repo retrieval miss: `gin-8` (`recovery.go` legitimately outscores `gin.go` for `"DefaultEngine recovery setup"`).

---

## 8. Choose Your AI Setup

| Mode | Quality | Cost & Limits | Privacy & Storage | Recommended Hardware |
| :--- | :--- | :--- | :--- | :--- |
| **Local Ollama** | Good code Q&A | Free (zero API fees) | Runs strictly on local machine | • **16 GB+ RAM:** 7B model (`qwen2.5-coder:7b`)<br>• **8 GB RAM:** 1.5B model (`qwen2.5-coder:1.5b`) |
| **Bring-Your-Own Key** | Highest synthesis quality | Provider per-token rates apply | Stored in browser `sessionStorage` only; never saved on server | Any device (cloud inference via HTTPS) |
| **Offline Mode** | Deterministic citations | Free | Zero outbound AI requests | Any device (runs in browser memory) |

```bash
# Local Ollama examples (configured in /settings/ai)
ollama run qwen2.5-coder:7b    # 16 GB+ RAM
ollama run qwen2.5-coder:1.5b  # 8 GB RAM
```

---

## 9. Project Structure

```text
RepoPilot/
├── src/
│   ├── app/              # Next.js 14 App Router pages & API route handlers
│   ├── components/       # Explorer, Architecture, Assistant, Debugging, UI primitives
│   ├── context/          # RepositoryContext, AuthContext, WorkspaceContext
│   ├── lib/              # Rate limiter, OAuth waterfall, diff verifier, engine client
│   └── styles/           # Sky Blue / Teal / Violet light & dark CSS variables
├── packages/             # core, github, indexer, search, analysis, ai, debugging, execution
├── python-engine/        # Optional FastAPI + Typer CLI + FTS5 + LibCST + MCP server
├── scripts/benchmark.ts  # Full-repo live tarball + adversarial benchmark suite
├── eval/                 # Pinned live SHAs (repos.json), 52 questions & offline fixtures
├── tests/                # Vitest unit/security/theme suites & Playwright E2E specs
└── docs/                 # Real-world benchmark reports, eval results, mobile & security audits
```

Released under the [MIT License](LICENSE). See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md), and [`CHANGELOG.md`](CHANGELOG.md).
