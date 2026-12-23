# Contributing to RepoPilot

Thank you for your interest in contributing to **RepoPilot**! RepoPilot is an open-source codebase intelligence, 3D architecture visualization, and evidence-grounded debugging platform built with **Next.js 15 App Router, TypeScript strict mode, Zod, and Vitest**.

We welcome contributions from software engineers, researchers, and open-source advocates worldwide.

---

## 1. Code of Conduct

We are committed to providing a welcoming, inclusive, and harassment-free environment for all contributors. Please treat everyone with respect and kindness.

---

## 2. Development Setup

### Prerequisites
- **Python**: v3.11+ (for `python-engine/`)
- **Node.js**: v22.12 or later (for the Next.js Web UI)
- **npm**: v10.x or later
- **Git**

### Python Engine Setup & Verification (`python-engine/`)

```bash
cd python-engine
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -e ".[dev]"

# Run quality gates
ruff check src tests
mypy src tests
pytest --cov=repopilot --cov-report=term-missing --cov-fail-under=90
```

### Web UI Setup & Verification (Root)

```bash
# 1. Install dependencies cleanly
npm ci

# 2. Run lint, typecheck, unit tests, and production build
npm run lint
npm run typecheck
npm test
npm run build

# 3. Start local development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser (or run `docker compose up --build` to start both `python-engine` on `:8000` and `web` on `:3000`).

---

## 3. Architecture & Monorepo Layout

RepoPilot organizes its core logic into focused packages under `packages/` with strict domain boundaries:

```
packages/
├── core/         # Core domain entities, interfaces, and Zod validation schemas
├── github/       # GitHub API client, SSRF-defended safeFetch, tarball extractor, token validator
├── indexer/      # Tree-sitter WASM AST symbol extractors (TS, JS, Py, Go, Rust, Java, C++, Kotlin)
├── search/       # Inverted index, identifier splitting (camelCase/snake_case), BM25 lexical search
├── analysis/     # Framework detection, entry point discovery, and 2D/3D spatial graph generation
├── ai/           # Bounded context prompt builder, Ollama provider, and 3-pass citation validator
├── debugging/    # Stack trace parser, candidate diff generator, lightweight TS type checker
└── execution/    # Execution policy enforcing read-only static analysis boundaries
```

The web application UI resides in `src/app/` using the Next.js 15 App Router.

---

## 4. Quality Gates & Testing Standards

All pull requests must pass automated CI checks. Before submitting a PR or pushing commits, run:

```bash
# 1. TypeScript Strict Typecheck
npm run typecheck

# 2. Next.js ESLint
npm run lint

# 3. Vitest Unit & Integration Suite
npm test

# 4. Secret & Credential Scanning
npm run security:scan

# 5. Playwright End-to-End Tests
npm run test:e2e
```

### Core Contribution Rules
1. **Never Break Existing Tests:** All 356 test cases across all 50 Vitest suites must pass.
2. **Add Tests for Every Behavior Change:** Every bug fix or new capability must include unit or integration tests that fail before the change and pass after.
3. **Honest Claims:** Documentation and UI claims must be strictly verified by automated tests. No claim may be stronger than what tests prove.
4. **Zero Untrusted Code Execution:** RepoPilot strictly treats third-party repository code as untrusted data. Never execute repository build scripts, test suites, or package install hooks on the server.
5. **Feature Flags for Large Features:** Large or experimental capabilities (e.g. multi-repo workspaces, hosted distributed Redis limits) must ship behind clean environment flags or safe fallbacks.
6. **Stateless HttpOnly Auth & Browser-Isolated BYO Keys:** OAuth credentials must stay inside stateless Auth.js v5 (`next-auth@beta`) encrypted `HttpOnly` JWT cookies (`AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`). Optional BYO AI keys must remain isolated in browser memory/`sessionStorage` without server database persistence, and optional IndexedDB caching must respect `rp_cookie_consent`.

---

## 5. Commit & Pull Request Guidelines

### Commit Messages
We follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:
- `feat(scope): add Java AST symbol extractor`
- `fix(security): reject SSRF DNS rebinding on redirect hops`
- `test(ai): add 3-pass citation support check test`
- `docs(readme): add known limitations section`

### Opening a Pull Request
1. Branch from `main`: `git checkout -b feat/your-feature-name`.
2. Commit in logical, well-tested units.
3. Verify all checks pass locally (`typecheck`, `lint`, `test`, `security:scan`).
4. Push your branch and open a Pull Request with a clear description of the problem, the solution, and tests added.
