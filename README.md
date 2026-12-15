# RepoPilot

**Read-only codebase explorer, Tree-sitter WASM symbol indexer, 2D/3D architecture visualizer, and citation-verified debugging workbench.**

[![CI](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-3178C6.svg)](tsconfig.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-27A644.svg)](LICENSE)

[Live App (`repo-pilot-git.vercel.app`)](https://repo-pilot-git.vercel.app) · [Design System](DESIGN.md) · [Security Policy](SECURITY.md) · [Deployment](DEPLOYMENT.md) · [Contributing](CONTRIBUTING.md)

---

## 1. Overview

RepoPilot indexes public GitHub repositories and local folders in-browser without requiring paid LLM subscriptions, mandatory API keys, or persistent server databases.

- **Deterministic core:** Directory browsing, Tree-sitter WASM AST symbol extraction (TypeScript/TSX, JavaScript, Python, Go, Rust, with heuristic fallback for other languages), BM25 + symbol ranking, and manifest-based architecture graphs work offline with zero AI configuration.
- **Commit-SHA pinned references:** GitHub imports resolve branches to a single immutable commit SHA so every file link, stack frame, and answer coordinate (`path:start-end#symbol`) remains reproducible. Citations are verified to exist in the pinned commit; invalid citations are stripped and relevance is flagged, not guaranteed.
- **Optional AI layers:** Pair deterministic retrieval with local [Ollama](https://ollama.com) inference or a browser-isolated OpenAI-compatible API key (`sessionStorage` only).
- **Read-only static analysis:** Untrusted repository code is never executed automatically. Candidate fixes are validated in memory as unified diffs (`Unverified: review before applying`) for developer review.

---

## 2. Workspaces & Capabilities

| Workspace | Route | Key Capabilities |
| :--- | :--- | :--- |
| **Code Explorer** | `/explore` | Dual-pane directory tree, syntax viewer with line anchors, AST symbol jump chips, local folder picker (File System Access API / drag-and-drop), sub-folder filtering, Markdown/PDF audit export |
| **Architecture & 3D Map** | `/architecture` | Interactive 2D dependency graph (default) + Three.js WebGL 3D orbital projection, DOMParser-sanitized Mermaid diagrams, and manifest-derived framework & entry-point briefs |
| **Search & Symbols** | `/search` | Multi-modal BM25 lexical + exact symbol + path search with language filters (`Ctrl+K` / `/` shortcut) |
| **Code Assistant** | `/assistant` | Grounded Q&A workbench using 4,000-token bounded context, XML-delimited `<untrusted_repo_content>` isolation, and line-level citation verification |
| **Bug Investigation & Patches** | `/debugging`, `/patches` | Multi-language stack-trace parser (Node/V8, Python, Go, Rust), `/api/github/issues` authenticated open-issue triage board, culprit frame ranking, in-memory diff verification, and PR Markdown export |
| **Workplace & History** | `/workplace`, `/history` | Consent-gated (`rp_cookie_consent`) IndexedDB workspace snapshots and recent repository history |
| **Auth & Settings** | `/settings`, `/settings/ai` | Stateless Auth.js v5 GitHub & Google OAuth, rate-limit inspector, Ollama probe, and BYO AI endpoint configuration |

---

## 3. Architecture & Data Flow

```mermaid
flowchart LR
  Source["GitHub URL or Local Folder"] --> Gateway["SSRF Guard & Commit SHA Pin"]
  Gateway --> Indexer["Tree-sitter WASM + Heuristic Indexer"]
  Indexer --> Search["BM25 + Symbol Index"]
  Indexer --> Graph["Manifest & 2D/3D Graph"]
  Search --> Assistant["Bounded RAG + Citation Verifier"]
  Search --> Debug["Stack Parser & Issue Triage"]
  Debug --> Patch["In-Memory Diff Verifier"]
```

### Auth, Quota Waterfall & Modular Packages

- **Stateless Auth & GitHub Waterfall:** Authentication runs via Auth.js v5 (`next-auth@beta`) encrypted `HttpOnly` JWT cookies (`AUTH_SECRET`) with GitHub (`read:user`) and Google OAuth. API calls follow a 3-tier `5,000 req/hr` waterfall: authenticated User Bearer token → App OAuth Basic credentials fallback → `ETag` `304` revalidation + direct `raw.githubusercontent.com` fetching, with branded `403` (`/forbidden`) and `404` boundaries.
- **Domain Packages (`packages/`):** Strict TypeScript + Zod contracts split cleanly across `@repopilot/core`, `@repopilot/github`, `@repopilot/indexer`, `@repopilot/search`, `@repopilot/analysis`, `@repopilot/ai`, `@repopilot/debugging`, and `@repopilot/execution`.
- **Theming (`DESIGN.md`):** Light/Dark GDG-inspired CSS variable system (`src/styles/globals.css`) with FOUC prevention, canvas/Mermaid theme synchronization, and `npm run theme:check` contrast validation.

---

## 4. Python Engine & MCP Server (`python-engine/`)

When running locally, the web client probes `NEXT_PUBLIC_PYTHON_ENGINE_URL` (`http://127.0.0.1:8000/health`, 1s timeout) and upgrades seamlessly to the FastAPI + Typer companion service; otherwise it operates cleanly using the TypeScript/WASM browser engine.

- **Capabilities:** Native Python `ast` + `tree-sitter-language-pack` indexing, hybrid SQLite `FTS5` BM25 + 128-dim vector search via Reciprocal Rank Fusion (`k=60`), LibCST comment-preserving patch generation, shallow-clone workspace ingestion (`POST /workspace/ingest`), and isolated temporary `git worktree` verification (`repopilot verify-patch`).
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

### Web App (Local)

```bash
git clone https://github.com/Mohit-Rocky-25/RepoPilot.git
cd RepoPilot
npm ci
cp .env.example .env.local   # Optional: works out-of-the-box for public repos
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Set `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `AUTH_GOOGLE_ID`, and `AUTH_GOOGLE_SECRET` in `.env.local` to enable OAuth login and server-side `5,000 req/hr` GitHub quota; configure `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` for distributed rate limiting in production.

### Optional Python Engine or Docker Compose

```bash
# Python Engine CLI & FastAPI server
cd python-engine && pip install -e ".[dev]"
repopilot index ..
repopilot triage vercel/swr --difficulty beginner
repopilot serve --port 8000

# Or start Web UI + Python Engine together
docker compose up --build
```

---

## 6. Verification & Benchmarks

```bash
npm run typecheck      # TypeScript strict check
npm run lint           # Next.js ESLint
npm run theme:check    # Hex token scan + theme contrast tests (31 tests)
npm test               # Vitest unit/integration/security suites (52 files, 367 tests)
npm run eval           # Retrieval & citation validity harness (6 repos, 52 questions)
npm run security:scan  # Repository secret scan
npm run build          # Production Next.js build
```

| Suite / Metric | Measured Result | Source |
| :--- | :--- | :--- |
| **Retrieval Recall@5** | **98.1%** (51/52 across 6 pinned repos) | [`docs/eval-results.md`](docs/eval-results.md) |
| **Symbol Ranking Top-3 Recall** | **98.1%** (51/51) | [`docs/eval-results.md`](docs/eval-results.md) |
| **Citation Strict Validity** | **100.0%** (52/52; 7.7% weak-support flagged) | [`docs/eval-results.md`](docs/eval-results.md) |
| **Citation Grounding Precision (Python)** | **100.0%** (20 claims: 10 grounded, 10 hallucinated rejected) | [`BENCHMARK_REPORT.md`](BENCHMARK_REPORT.md) |
| **Traceback Root-Cause Recall@1 (Python)** | **100.0%** (15/15 exact enclosing symbols) | [`BENCHMARK_REPORT.md`](BENCHMARK_REPORT.md) |
| **Polyglot Indexing (500 files, 700 symbols)** | **4335.39 ms** (`2.08 MiB` peak Python memory) | [`BENCHMARK_REPORT.md`](BENCHMARK_REPORT.md) |

---

## 7. Comparison vs. Alternatives

| Dimension | RepoPilot | DeepWiki | Aider | Sourcegraph Cody |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Workflow** | Read-only browser AST explorer, 2D/3D maps, verified debugging | AI-generated repository documentation wiki | Terminal paired coding agent | IDE enterprise code assistant & search |
| **Setup & Onboarding** | Zero setup for public repos | Cloud repo ingestion | `pip install`, local clone, API key | IDE extension & server/account setup |
| **Offline Core Operation** | Browsing, AST symbols, 2D/3D maps, BM25 search work offline | Cloud platform required | Tree-sitter map local; edits need LLM | Cloud or self-hosted server required |
| **Citation Verification** | 3-pass check (commit file, span bounds, support check) | Doc-level references | No line-span verification on output | Linked to SCIP graph |
| **Code Modification & Editing** *(RepoPilot Loses)* | **LOSS (Read-Only):** Generates reviewable unified diffs only | Generates docs only | **WIN:** Edits disk files, commits, runs tests | **WIN:** Direct in-editor refactoring |
| **Multi-Repo & Enterprise Scope** *(RepoPilot Loses)* | **LOSS (Single-Repo):** 25 MB / 1,500-file cap | Multi-repo doc workspaces | Single local git repo | **WIN:** Cross-repo org indexing |
| **Type-Aware Semantic Intelligence** *(RepoPilot Loses)* | **LOSS (AST & Heuristics):** Tree-sitter WASM + regex fallback; no compiler LSP | Static AST only | Tree-sitter PageRank map | **WIN:** Compiler-grade SCIP/LSIF graph |
| **Credential Boundary** | Auth.js `HttpOnly` JWT + browser-only `sessionStorage` BYO keys | Cloud-hosted index | Local CLI env vars | Enterprise cloud/on-prem |

### Summary of Where RepoPilot Loses
1. **No Autonomous Code Editing:** Intentionally read-only; use **Aider** or **Cody** when you want an agent writing directly to disk.
2. **No Compiler Type-Checker:** Uses Tree-sitter WASM and heuristic extractors rather than full LSIF/SCIP language servers.
3. **Single-Repository Cap:** Capped at `25 MB` tarballs / `1,500` files / `100 KB` per source file to keep browser indexing fast.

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

## 9. Security & Known Limitations

- **SSRF & Network Safety:** URLs resolve DNS prior to fetch and run 32-bit IP checks blocking RFC1918 subnets, loopback (except port `11434` for Ollama), IPv4-mapped IPv6, and cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`).
- **Path & Archive Guards:** Multi-pass URL decoding rejects traversal (`../`, null bytes), homoglyphs, and oversized archives (`25 MB` tarball / `1,500` files / `100 KB` file / `64 KB` stack-trace caps).
- **XSS & Prompt Boundaries:** Mermaid SVGs are sanitized via `DOMParser`; code snippets passed to LLMs are wrapped inside `<untrusted_repo_content>` XML boundaries; secrets/paths are stripped via `sanitizeErrorMessage`.
- **Consent & Quotas:** Optional IndexedDB repository history and SHA cache are gated by the blocking `rp_cookie_consent` modal; serverless rate limiting falls back to per-instance memory unless Upstash Redis env vars are provided.
- **Public Repos Only & Mobile:** Only public GitHub repositories are indexed; mobile browsers without File System Access API (`showDirectoryPicker`) fall back to `webkitdirectory` or GitHub URL ingestion with conservative memory caps.

Full threat model details and vulnerability disclosure steps live in [`SECURITY.md`](SECURITY.md).

---

## 10. Project Structure & Contributing

```text
RepoPilot/
├── src/
│   ├── app/            # Next.js 14 App Router pages & route handlers
│   ├── components/     # Workspace panes, 2D/3D maps, CookieConsent, UI primitives
│   ├── context/        # Shared RepositoryContext state
│   ├── lib/            # SSRF/security guards, OAuth waterfall, client engine adapter
│   └── styles/         # Theme CSS variables and modal backdrop rules
├── packages/           # core, github, indexer, search, analysis, ai, debugging, execution
├── python-engine/      # Optional FastAPI + Typer CLI + FTS5 + LibCST + MCP server
├── tests/              # Vitest suites & Playwright E2E/responsiveness specs
├── docs/               # Evaluation reports, ADRs, architecture & security specs
├── DESIGN.md           # Light/Dark GDG design specification & contrast matrices
├── DEPLOYMENT.md       # Vercel & self-hosted deployment guide
└── CONTRIBUTING.md     # Contribution setup, PR checklist & priority areas
```

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and [`CHANGELOG.md`](CHANGELOG.md). Released under the [MIT License](LICENSE).
