# Changelog

All notable changes to **RepoPilot** are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- MCP server at `/api/mcp`: coding agents can search a public repository, find definitions, see what a file affects, get a reading order and find the files behind an issue.
- Replace `github.com` with the site's address to open a repository, file, issue or pull request here. There is an "Open in RepoPilot" badge for READMEs.
- Answers have a link that opens the same repository, commit and question for somebody else.
- "What depends on this file?" in the explorer: the files that use it, the names they take, and the tests to run first.
- "Where to start" in the explorer: up to seven files that explain most of a project, in order, each with a reason.
- Read a pull request: paste a link to see what each changed file affects, which changes have no test alongside them, and which tests to run.
- `npm run eval:impact` checks the suggested tests on 270 past commits; CI runs 15 of them.
- Start an issue: paste a GitHub issue and get the files it is most likely about, with exact lines, reasons, a reading order and related tests. The home page accepts issue links too.
- Folder map: folders and files as boxes with real import counts, grouped by how much other code depends on them. The 3D view is still there.
- Select a name in the code to see where it is defined and used, or Ctrl/⌘ + click to go to the definition. It follows imports in JavaScript, TypeScript, Python and Go, and says when it can only match the name. Local folders are searched in the browser.
- `npm run eval:navigation` compares go to definition with the languages' own tools on eight projects; CI runs four of them.
- `npm run eval:issues` tests the issue guide on 300 fixed bug reports; CI runs a short version.

### Changed
- The architecture, security, contributing and deployment pages describe the current code. The architecture page explains how the issue guide ranks files.
- `npm run eval` writes one report, `docs/eval-results.md`, and calls its last figure an answer score.
- The README is shorter, with screenshots and links to try. The full accuracy results moved to `docs/benchmarks/ACCURACY.md`.
- Tests run on Vitest 5, and Node types match Node 24. `npm audit` reports nothing. Working on the project needs Node 22.12 or newer.
- Dependabot groups small updates and leaves major ones of the framework to be done by hand.
- Questions about a local folder, and stack traces from it, are worked out in the browser. Cloud AI modes get only the files that fit the question, and the page says so.
- A question typed in Search gets an answer; names and words still search.
- Search in local folders uses Tree-sitter, with Go, Rust and Java added in the browser.
- The Python engine is frozen: it still works and is still tested, but gets no new features.
- When a repository has more than 1,500 files, real tests are kept before test data, docs and playgrounds.
- Workplace and Saved Workspaces are one page, Saved. Patch review is a step inside Debug. Old addresses redirect.
- Opening a file gives it its own address, so Back returns to the file and line before it, and a shared link includes the line.
- The file tree and the code scroll inside the page instead of stretching it.
- The sidebar and the phone menu share one shorter list of pages.
- Repositories with archives up to 60 MB can be opened (was 25 MB), which includes matplotlib.

### Fixed
- The map named "Plain Text" as the primary language of projects with many docs, such as Flask. It now names the main programming language.
- A link to a branch or a short commit imported the repository again and again until the rate limit stopped it.
- The import window said no code leaves your machine, but asking about a local folder sent up to 180 KB of it to the server, and stack traces sent the files they named.
- Light tints of theme colours, used about 150 times, produced no colour at all.
- TypeScript interfaces with generic call signatures and no semicolons, as in SWR, lost most of the symbols after them.
- The highlighted line in the code viewer had no background colour, and the phone menu bar was see-through.
- `#private` names in JavaScript were coloured as comments.
- Search and answers crashed on TypeScript-heavy repositories such as vite and hono. Node 24 needed 2.5 GB to optimise the TypeScript parser, more than a Vercel function has; parsing now peaks near 300 MB.
- Dragging the 2D map did nothing; it now moves the map.
- Files on the 3D map hang under their own folder instead of the top one.

### Removed
- Design notes for features that were never built, and old audit and benchmark reports whose figures are out of date.
- The onboarding card on the Workplace page and the setting behind it.

---

## [1.3.0] - 2026-12-23

### Fixed
- Search after a normal import matched file names only. It now searches the full text and symbols of every indexed file.
- The assistant read about 14 files chosen by name. It now ranks the whole archive with Tree-sitter symbols and BM25, and reports low confidence when a named definition was not found.
- The architecture map had no import edges and mostly showed tests. It now resolves JS/TS, Python, Go and Rust imports and shows source first.
- Documents such as `LICENSE` are no longer reported as entry points.
- Stack trace frames in installed packages map to the file with the longest shared path.
- Large repositories load source before tests and translations; files up to 512 KB are indexed.

### Changed
- Demos run live on `vercel/swr`. The invented samples, issues and review comment were removed, and the home page sample is checked against GitHub in CI.
- Upgraded to Next.js 15.5 and Zod 4. Production dependencies have no known advisories, and the audit step can now fail CI.

### Removed
- `/examples`, unused API routes (`/api/auth/sync`, `/api/auth/google/demo`, `/api/ai/status`, `/api/github/tree`), old prototypes and phase reports.

---

## [1.1.1] - 2026-12-14

### Improved
- **Blocking Cookie Consent Modal (`src/components/CookieConsent.tsx`)**: Upgraded consent UI to a centered top-layer `<dialog>.showModal()` gate with frosted backdrop, scroll containment, and clear differentiation between strictly necessary session storage and optional IndexedDB caching.
- **Landing Motion & UX (`src/app/page.tsx`)**: Added Framer Motion choreography, interactive pipeline preview, capabilities filter tabs, and benchmark count-ups respecting `prefers-reduced-motion`.
- **Documentation (`README.md`)**: Rewrote project documentation into a concise, accurate engineering guide aligned with `SECURITY.md` and `DESIGN.md`.

### Fixed
- **Debugging Issue Triage Rate Limits (`src/app/api/github/issues/route.ts`)**: Routed browser issue and linked-PR lookups through the authenticated server OAuth waterfall (`5,000 req/hr`) to eliminate unauthenticated HTTP `403` rate-limit failures on `/debugging`.

---

## [1.1.0] - 2026-12-06

### Added
- **Python AST / Tree-sitter / SQLite FTS5 / LibCST Engine (`python-engine/`)**:
  - `ast_indexer.py`: Native Python `ast.NodeVisitor` tracking scope stacks (`ClassName.method_name`), decorators, type annotations, `def` vs `async def`, line ranges, and outgoing `ast.Call` edges with graceful `SyntaxError` / `UnicodeDecodeError` handling.
  - `polyglot_indexer.py`: Unified `SymbolRecord` extraction across Python, TypeScript, TSX, JavaScript, JSX, Go, Rust, and Java using `tree-sitter-language-pack`.
  - `search_engine.py`: Deterministic `sqlite3` FTS5 BM25 ranked code & symbol search with language and path-prefix filters.
  - `trace_mapper.py`: Python and Node/V8 stack trace parser filtering vendor frames (`site-packages`, `node_modules`, `node:internal`) and mapping frames to the innermost enclosing AST/tree-sitter symbol.
  - `cst_patcher.py`: Comment- and docstring-preserving `libcst.CSTTransformer` patching with a mandatory `compile()` syntax gate and `difflib.unified_diff` output.
  - `github_client.py`: Async `httpx` GitHub client with strict SSRF host allowlist (`github.com`, `api.github.com`), commit SHA pinning, recursive tree `truncated` detection, and lazy raw blob fetching.
  - `cli.py` & `api.py`: Typer CLI (`repopilot index|search|trace|patch|serve`) and FastAPI backend (`GET /health`, `POST /index`, `/search`, `/trace`, `/patch`), verified with `ruff`, `mypy --strict`, `pytest` (93.75% coverage), and dogfooded on the RepoPilot repository (`223` files, `801` symbols).
- **Hybrid Next.js <-> Python Engine Integration & Docker**:
  - Added `src/lib/engineClient.ts` probing `NEXT_PUBLIC_PYTHON_ENGINE_URL` (`1000ms` timeout) with a `"Python AST/LibCST Engine: Connected"` status badge in `Header.tsx` and clean offline fallback when deployed on Vercel Free Tier.
  - Added root `docker-compose.yml` and `python-engine/Dockerfile` to run both `python-engine` (`:8000`) and `web` (`:3000`) together.
- **3-Tier Deterministic Citation Verifier & Offline Sample Mode**:
  - Upgraded `CitationValidator.validate` in `packages/ai/src/citationValidator.ts` so `verified: true` requires file existence at pinned SHA, valid line bounds, and an identifier/symbol token match in the cited span.
  - Enhanced `/assistant?mode=sample` with embedded `vercel/swr` pinned-SHA Q&A and inline line-numbered code previews (`SAMPLE_FILE_PREVIEWS`) that work 100% offline.
- **Ollama Local Diagnostics & Optional Supabase Schema**:
  - Added "Test Local Ollama Connection" in `/settings` (`http://localhost:11434/api/tags`, `2s` timeout) with `OLLAMA_ORIGINS="*" ollama serve` diagnostic guidance on failure.
  - Added `supabase/schema.sql` documenting optional `public.user_workspaces` table & RLS policies and updated `.env.example`.

### Fixed & Hardened
- **Auth & Open-Redirect Protection**: Audited Google OAuth PKCE & Supabase Google OAuth flows; added `sanitizeReturnUrl` in `src/lib/googleAuth.ts` and enforced it across `/api/auth/google/login`, `/api/auth/google/callback`, `/api/auth/google/demo`, `/api/auth/supabase/callback`, and `/login`.
- **GitHub Ingestion & IndexedDB Caching**: Enforced `https:` in `isAllowedGitHubHost`, surfaced `treeResponse.truncated === true` warning banners in `ShellLayout.tsx`, and wired IndexedDB index hydration/persistence across `/workplace`, `/explore`, and `/architecture`.
- **Accessibility & CI/CD**: Fixed `src/app/page.tsx` footer/links for WCAG 2.5.3 `axe-core` compliance (`28/28` Playwright E2E checks passing) and split `.github/workflows/ci.yml` into parallel `python-engine` and `web-app` quality-gate jobs.

---

## [1.0.0] - 2026-10-17

### Added
- **Interactive 3D Spatial Architecture Visualization**:
  - WebGL orbital perspective map (`/architecture`) using Three.js with orbit, pan, zoom, node selection, and dependency highlighting.
  - 2D Planar fallback mode for instant rendering on lower-power devices.
  - Automatic framework detection (Next.js, React, Express, FastAPI, Flask, etc.) and entry point discovery from repository manifests.
- **Precision Developer Design System**:
  - High information density dark UI with obsidian canvas (`#010102`), four-tiered surface elevation (`#0F1011` to `#191A1B`), crisp 1px borders (`#23252A`, `#34343A`, `#3E3E44`), and a restrained lavender-blue accent (`#5E6AD2`).
  - Dark-mode code viewer with syntax highlighting, exact line numbers, and active line highlighting.
- **Deterministic Code Navigation & Search**:
  - Dual-pane file explorer (`/explore`) with resizable tree navigation.
  - Multi-modal ranked code search (`/search`) with path matching, symbol boosts, and language filters.
  - Deterministic AST symbol extraction for TypeScript, JavaScript, Python, Go, and Rust.
- **Evidence-Grounded Code Assistant**:
  - Local AI integration (`/assistant`) connecting to local Ollama (`http://localhost:11434`) with bounded prompt contexts.
  - Automated citation verifier validating returned file paths and line ranges against real repository files.
  - 100% offline deterministic fallback mode when local Ollama is offline.
- **Bug Investigation & Patch Review Handoff**:
  - Runtime exception stack trace parser (`/debugging`) mapping error frames to repository source files.
  - Ranked root-cause hypotheses engine formulating testable explanations.
  - Active investigation handoff to Patch Review (`/patches`) with unified diff viewer, regression test checklist, and exportable Markdown pull request drafts.
- **Security & Privacy Sandbox**:
  - Strict SSRF protection rejecting non-GitHub hosts and private IP addresses.
  - Path traversal protection validating repository file lookups.
  - Zero automated code execution policy preventing arbitrary third-party script execution.
  - Client-side token storage keeping GitHub PATs purely in browser `LocalStorage`.

---

## [0.9.0] - 2026-10-16

### Added
- Initial modular monolith architecture with domain packages (`@repopilot/core`, `@repopilot/github`, `@repopilot/indexer`, `@repopilot/search`, `@repopilot/analysis`, `@repopilot/ai`, `@repopilot/debugging`, `@repopilot/execution`).
- Vitest test suite with 27 unit and integration tests across all domain engines.
- Public GitHub REST API integration with rate-limit tracking and commit revision pinning.
