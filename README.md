# RepoPilot

**Find where things live in an unfamiliar codebase: full-text and symbol search, an import map, and answers that cite real lines.**

[![CI](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-0270B8.svg)](tsconfig.json)
[![Python Engine Coverage](https://img.shields.io/badge/Python%20Coverage-92.2%25-0F766E.svg)](python-engine/)
[![Open in RepoPilot](https://repo-pilot-git.vercel.app/badge.svg)](https://repo-pilot-git.vercel.app/Mohit-Rocky-25/RepoPilot)
[![License: MIT](https://img.shields.io/badge/License-MIT-16A34A.svg)](LICENSE)

[Live Website (`repo-pilot-git.vercel.app`)](https://repo-pilot-git.vercel.app) · [Real-World Benchmarks](docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md) · [Design System](DESIGN.md) · [Security Policy](SECURITY.md) · [Deployment](DEPLOYMENT.md) · [Contributing](CONTRIBUTING.md)

---

## 1. Overview

RepoPilot lets developers inspect unfamiliar public GitHub repositories or local folders directly in the browser without cloning, mandatory API keys, or persistent server databases.

- **Deterministic core (zero AI required):** Directory browsing, Tree-sitter symbols (TypeScript, JavaScript, Python, Go, Rust, Java, Kotlin, C++), symbol plus BM25 full-text retrieval, import graphs for TypeScript, JavaScript, Python, Go and Rust, stack-trace parsing, and in-memory unified diff verification all work offline with zero API spend.
- **Commit-SHA pinned references:** GitHub imports resolve branches to an immutable commit SHA so explorer paths, `/architecture?owner=&repo=&sha=` deep links, stack frames, and answer coordinates (`path:start-end#symbol`) stay reproducible. Citations are verified to exist in the pinned commit; invalid citations are stripped and relevance is flagged, not guaranteed.
- **Optional AI modes:** Pair deterministic retrieval with **Local Ollama**, a browser-isolated **Bring-Your-Own API key** (`sessionStorage` only), or an optional hosted free tier when `HOSTED_AI_API_KEY` is configured on the deployment host.
- **Strict read-only safety:** Untrusted repository code is never executed. Candidate patches are checked purely in memory and clearly labeled for human review.

---

## 2. Workspaces & Routes

| Workspace | Route | Key Capabilities |
| :--- | :--- | :--- |
| **Landing & Quick Import** | `/` | Editorial `Newsreader` + `Inter` + `JetBrains Mono` workbench intro, live repo URL import, local folder trigger, quick-try chips (`vercel/swr`, `pallets/flask`, `gin-gonic/gin`), interactive 3-tab preview, and measured full-repo benchmark table |
| **Code Explorer** | `/explore` | Dual-pane file tree, syntax-highlighted `<CodeViewer>` with line anchors. Select any name in the code to see where it is defined and used; Ctrl or ⌘ + click goes to the definition. "What depends on this file?" lists the files that use it and the tests to run first. "Where to start" gives up to seven files to read, in order. AST symbol jump chips, local folder picker (File System Access API / `webkitdirectory`), deep links carrying `?owner=&repo=&sha=` into `/architecture`, `/assistant`, and `/debugging` |
| **Architecture & 3D Map** | `/architecture` | Accepts direct `?owner=&repo=&sha=` links (`<Suspense>`), auto-runs `/api/architecture`, renders a folder map with real import counts (default; folders open on click, files show what uses them), a canvas-drawn 3D view, DOMParser-sanitized Mermaid diagrams, manifest briefs, and health checks |
| **Read a pull request** | `/pulls` | Paste a pull request link to see what each changed file affects, which changes have no test alongside them, and which tests to run first |
| **Search & Symbols** | `/search` | Symbol, path and full-text search over every indexed file, with language filters (`Ctrl+K` / `/`). A question typed here goes to the assistant |
| **Code Assistant** | `/assistant` | Grounded Q&A workbench with 4,000-token bounded context, XML-delimited `<untrusted_repo_content>` isolation, 3-pass citation validation, and a live demo on `vercel/swr` (`?mode=sample`) |
| **Start an issue** | `/issues` | Paste a GitHub issue to get the files it is most likely about, exact lines, the reason for each, a reading order, related tests, and a warning when somebody is already on it. Says "not enough to go on" instead of guessing. No AI |
| **Debugging & Patches** | `/debugging`, `/debugging/patch` | Multi-language stack-trace parser (Node/V8 + ANSI + `node:internal`, Python bottom-up chained tracebacks, Go module panics, Rust, Java/JPMS, C#/.NET), open GitHub issue triage drawer, hypothesis ranking, in-memory diff verification (`diff` `fuzzFactor` 0/1), and PR Markdown export |
| **Saved work** | `/saved` | Optional IndexedDB workspace snapshots and recent repo history gated by a non-blocking privacy preferences banner (`rp_cookie_consent`) |
| **Auth & Settings** | `/login`, `/settings`, `/settings/ai` | Stateless Auth.js v5 GitHub & Google OAuth, rate-limit inspector, Ollama diagnostic probe, theme switcher (Light / Dark / System), and BYO AI provider config |

---

## 3. Present System Architecture

```mermaid
flowchart LR
  User["Browser UI (Next.js 15 App Router)"] --> Import["/api/github/import"]
  Import --> Cache{"Principal-scoped SHA Cache"}
  Cache -- "HIT (sha provided)" --> GenRL["Rate Limit: general (30/min fallback)"]
  Cache -- "MISS (uncached)" --> IngestRL["Rate Limit: ingest (5/min fallback)"]
  IngestRL --> Tarball["SSRF Guard & extractTarballSafely (60 MB / 1,500 files, source first)"]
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

## 4. Use it from a coding agent (MCP)

The site speaks the [Model Context Protocol](https://modelcontextprotocol.io), so Claude, Cursor and other agents can ask it about any public GitHub repository. There is nothing to install and no key to add:

```json
{
  "mcpServers": {
    "repopilot": { "url": "https://repo-pilot-git.vercel.app/api/mcp" }
  }
}
```

In Claude Code: `claude mcp add --transport http repopilot https://repo-pilot-git.vercel.app/api/mcp`

| Tool | What the agent gets |
| :--- | :--- |
| `where_to_start` | Up to seven files to read first, in order |
| `search_code` | Files, symbols and lines that match a name or some text |
| `find_definition` | Where a name is defined and every place that uses it |
| `what_depends_on` | The files that use a file, and the tests to run after changing it |
| `files_for_issue` | The files an issue is most likely about |

All of them only read. Every answer names the commit and links to lines on GitHub.

### Python engine (frozen)

`python-engine/` holds an earlier engine with its own index, command line and `stdio` MCP server. It repeats work the TypeScript engine now does better, so it gets no new features. It still works, its tests still run in CI, and the web app still uses it when it finds it at `NEXT_PUBLIC_PYTHON_ENGINE_URL` (`http://127.0.0.1:8000`). See [`python-engine/README.md`](python-engine/README.md).

---

## 5. Quick Start

**Prerequisites:** Node.js `22.12+` (Vercel and CI use 24), npm `10+` (optional: Python `3.11+` for `python-engine/`, [Ollama](https://ollama.com) for local models).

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
npm test               # Vitest suites 
npm run eval           # Fixture eval harness (6 repos, 52 questions)
npm run eval:unseen    # Retrieval on 10 repositories outside the tuning set
npm run samples:check  # Home page sample still matches GitHub
npm run benchmark      # Full-repo live tarball + adversarial suites
npm run build          # Next.js production build
npm run test:e2e       # Playwright Desktop Chrome & iPhone 14
```

### Retrieval on unseen repositories (`npm run eval:unseen`)

80 questions about 10 repositories that were not used to tune ranking, run through the same loading and retrieval code as the live assistant. Questions and commits: [`eval/unseen.json`](eval/unseen.json).

| System | Right file first | Right file in top 5 |
| :--- | :---: | :---: |
| **RepoPilot** | **73%** | **93%** |
| Keyword search only (BM25) | 50% | 88% |

"Where is X defined?" questions reach 100% in the top 5; "How does it do Y?" questions reach 85%. CI fails if the overall figure drops below 85%.

### Issue guide on fixed issues (`npm run eval:issues`)

349 issues, each read at the commit before its fix. A list counts as right when it holds a file that the fix changed.

| Issues | Right file first | Right file in top 5 |
| :--- | :---: | :---: |
| **Python: 237 bug reports** from [SWE-bench Lite](https://github.com/SWE-bench/SWE-bench) (Django, SymPy, scikit-learn, Matplotlib) | **62%** | **82%** |
| The same reports, keyword search only (BM25) | 50% | 73% |
| **JavaScript, TypeScript, Go and Rust: 112 issues** from 11 repositories | **52%** | **76%** |

When the guide says one file stands out (162 of 349), the right file is in the list 94% of the time and first 78% of the time. Otherwise it is in the list 74% of the time.

- Weights were set on 63 other Python reports from eight other repositories.
- The rule for "not enough to go on" was adjusted after a first run on 78 JavaScript, Go and Rust issues, which found it gave up too easily. The 112 issues above are different ones from the same repositories.
- The second set was run through the deployed API. Its issues, commits and results are in [`eval/issues-js-go-rust.json`](eval/issues-js-go-rust.json). There is no keyword baseline for it.

### Go to definition (`npm run eval:navigation`)

400 names picked at random from the source of each of eight projects, compared with what the language's own tools answer. The figures cover the 2,132 names that are defined in the repository.

| Language | Reference | Right definition | Among several offered | Right when it says it is sure |
| :--- | :--- | :---: | :---: | :---: |
| **Go** (cobra, echo, mux) | Go type checker | **97.3%** | 2.5% | 100% |
| **JavaScript and TypeScript** (zustand, koa, hono) | TypeScript language service | **89.2%** | 6.2% | 97.8% |
| **Python** (requests, click) | Jedi | **85.5%** | 1.3% | 89.1% |
| **All** | | **91.4%** | 3.7% | 96.7% |

- The rules were written against six other projects (SWR, Express, Axios, Flask, pytest and Gin). The first run on these eight gave 91.3%; two small fixes came after it.
- In Python most of the mistakes are fields that a class declares once with a type and again in `__init__`. RepoPilot shows the first, Jedi the second.
- On zustand, koa and hono the list of uses held 91.5% of the lines TypeScript finds, and 98.2% of what it listed was right (80 names each, counting those it was sure about).
- Rust, Java, Kotlin and C++ are matched by name only, and the page says so.

### Tests to run first (`npm run eval:impact`)

270 past commits from nine projects that changed code together with existing tests, each read as it was before the commit. A list counts as right when it holds a test that the commit changed.

| | Right test first | Right test in top 5 |
| :--- | :---: | :---: |
| **RepoPilot** | **62%** | **82%** |
| Looking for a test with the file's name | 41% | 55% |

- The weights were set on 180 commits from six other projects (74% in the top 5 there).
- Eight of the nine projects reach 67% to 100%. Pylint reaches 7%: most of its tests are plain sample files that nothing marks as tests.
- After a first run, one change was made: when a large repository is cut to 1,500 files, real tests are now kept before test data. That took vite from 27% to 77%.

### Live Full-Repository Benchmarks (`npm run benchmark`, 2026-12-23)

Evaluates **7 full corpora** (**946** total files, **621** code files, **6,229** symbols — 6 live commit-pinned `codeload.github.com` tarballs + `Mohit-Rocky-25/RepoPilot` dogfood) with zero fabricated citations. Full report: [`docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md`](docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md).

| Check | Result | Scope |
| :--- | :---: | :--- |
| Retrieval on the tuning set | R@1 `78.9%` · R@5 `96.2%` · MRR `0.867` | 52 questions, 7 repositories. Ranking was tuned on these, so use the unseen figures above to judge quality |
| Symbol in top 3 | `94.2%` | Questions with an expected symbol |
| Citation validator | `20/20` | 8 valid, 4 weak, 8 invented or hostile claims |
| Stack trace parsing | Frames `100%` · culprit first `8/8` | 10 traces in 6 languages |
| Diff verifier | `17/17` | Clean, shifted, mismatched and invalid patches |

> Legacy mini-fixture harness (`npm run eval` -> [`docs/eval-results.md`](docs/eval-results.md)) is retained for quick offline regression checks (fixed denominator bug `51/51 = 100%` and strict scoring `98/104 = 94.2%`), while `npm run benchmark` is the primary real-world measurement suite.

---

## 7. Comparison vs. Alternatives

| Dimension | RepoPilot | DeepWiki | Aider | Sourcegraph Cody (Enterprise only) |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Workflow** | Read-only browser AST explorer, 2D/3D maps, verified debugging | AI-generated repository documentation wiki | Terminal paired coding agent | IDE enterprise code assistant & search |
| **Setup & Onboarding** | Zero setup for public repos | Cloud repo ingestion | `pip install`, local clone, API key | IDE extension & server/account setup |
| **Offline Core Operation** | Browsing, AST symbols, 2D/3D maps, lexical search work offline | Cloud platform required | Tree-sitter map local; edits need LLM | Cloud or self-hosted server required |
| **Citation Verification** | 3-pass check (commit file, span bounds, support check) | Doc-level references | No line-span verification on output | Linked to SCIP graph |
| **Code Modification & Editing** *(RepoPilot Loses)* | **LOSS (Read-Only):** Generates reviewable unified diffs only | Generates docs only | **WIN:** Edits disk files, commits, runs tests | **WIN:** Direct in-editor refactoring |
| **Multi-Repo & Enterprise Scope** *(RepoPilot Loses)* | **LOSS (Single-Repo):** 60 MB / 1,500-file cap | Multi-repo doc workspaces | Single local git repo | **WIN:** Cross-repo org indexing |
| **Type-Aware Semantic Intelligence** *(RepoPilot Loses)* | **LOSS (AST & Heuristics):** Tree-sitter WASM + regex fallback; no compiler LSP | Static AST only | Tree-sitter PageRank map | **WIN:** Compiler-grade SCIP/LSIF graph |
| **Credential Boundary** | Auth.js `HttpOnly` JWT + browser-only `sessionStorage` BYO keys | Cloud-hosted index | Local CLI env vars | Enterprise cloud/on-prem |

### Summary of Where RepoPilot Loses
1. **No Autonomous Code Editing:** Intentionally read-only; use **Aider** or **Cody** when you want an agent writing directly to disk.
2. **No Compiler Type-Checker:** Uses Tree-sitter WASM (TS/JS/Python) and lexical heuristics (Go/Rust/Java/Kotlin/C#) rather than full LSIF/SCIP language servers.
3. **Single-Repository Cap:** Capped at `60 MB` tarballs / `1,500` files / `512 KB` per source file. Over the cap, source files are kept before tests, docs and translations (`64 KB` stack traces).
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
│   ├── app/              # Next.js 15 App Router pages & API route handlers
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
