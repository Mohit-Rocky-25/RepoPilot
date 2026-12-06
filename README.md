# RepoPilot

<div align="center">
  <a href="https://repo-pilot-git.vercel.app">
    <img src="assets/repopilot_banner.svg" alt="RepoPilot Banner" width="100%" style="border-radius: 12px; border: 1px solid #23252A;" />
  </a>
  <br />
  <br />

  <p align="center">
    <strong>Open-Source Codebase Intelligence, 3D Architecture Visualization, and Evidence-Grounded Debugging Platform</strong>
  </p>

  <p align="center">
    <a href="https://repo-pilot-git.vercel.app">
      <img src="https://img.shields.io/badge/Live_App-repo--pilot--git.vercel.app-5E6AD2?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Demo" />
    </a>
  </p>

  <p align="center">
    <strong>🌐 Official Production Deployment: <a href="https://repo-pilot-git.vercel.app">https://repo-pilot-git.vercel.app</a></strong>
  </p>

  <p align="center">
    <a href="#key-capabilities">Capabilities</a> •
    <a href="#how-repopilot-works">How It Works</a> •
    <a href="#architecture--design-decisions">Architecture</a> •
    <a href="DESIGN.md">Design System</a> •
    <a href="#zero-hosted-api-operating-model">Zero-Budget Model</a> •
    <a href="#quick-start">Quick Start</a> •
    <a href="DEPLOYMENT.md">Deployment</a> •
    <a href="#security--limitations">Security</a> •
    <a href="#contributing">Contributing</a>
  </p>

  <p align="center">
    <a href="https://github.com/Mohit-Rocky-25/RepoPilot/actions/workflows/ci.yml">
      <img src="https://img.shields.io/badge/CI-Passing-27A644.svg?logo=github-actions&logoColor=white" alt="CI Status" />
    </a>
    <img src="https://img.shields.io/badge/License-MIT-5E6AD2.svg" alt="License: MIT" />
    <img src="https://img.shields.io/badge/TypeScript-Strict_Mode-3178C6.svg" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Next.js-14.2.15-000000.svg" alt="Next.js 14" />
    <img src="https://img.shields.io/badge/Vitest-356_Passed-27A644.svg" alt="Tests" />
    <img src="https://img.shields.io/badge/Design_System-Google_GDG_Light_%26_Dark-1A73E8.svg" alt="Design System" />
    <img src="https://img.shields.io/badge/Security-Defended_&_Scanned-27A644.svg" alt="Security Hardened" />
    <img src="https://img.shields.io/badge/AI-Deterministic_|_BYO_Key_|_Ollama-828FFF.svg" alt="AI Modes" />
  </p>
</div>

---

## 1. What is RepoPilot?

**RepoPilot** is an independent, open-source codebase intelligence and developer productivity platform. It enables software engineers, first-time open-source contributors, and researchers to explore, understand, and debug unfamiliar repositories with precision.

Entering an unfamiliar software codebase is one of the most time-consuming activities in engineering. Developers spend a substantial portion of their daily working time reading existing code, deciphering architectural scaffolding, and locating the source of runtime errors before writing new logic. Most existing developer tools either rely on expensive cloud LLM subscriptions that can hallucinate non-existent files and symbols, or provide basic file trees without architectural context.

RepoPilot solves this through an **evidence-first engineering approach**:
- **Deterministic core**: File navigation, AST symbol extraction, architecture detection, and ranked code search run entirely on local compute without requiring an AI model or cloud API.
- **Traceable citations**: Every analysis, symbol jump, and assistant answer is tied to an immutable commit SHA, exact file path, and line coordinate.
- **Optional private AI**: Supports local open-weights coding models via [Ollama](https://ollama.com) (e.g., `qwen2.5-coder:7b`) or user-supplied OpenAI-compatible API keys (browser-only isolation, never logged server-side) with strict token bounds and automated citation verification. Operates offline when AI is unavailable; citations are verified to exist in the pinned commit, and relevance is flagged, not guaranteed.
- **Read-Only Static Analysis**: Untrusted repository code is never executed automatically. Bug fixes are proposed as unified diffs validated in memory against pinned file lines with reproducible regression tests for human review.

---

## 2. Product Walkthrough & Demo Recording Guide

<div align="center">
  <a href="https://repo-pilot-git.vercel.app/examples">
    <img src="assets/repopilot_demo_placeholder.svg" alt="RepoPilot Interactive Walkthrough" width="100%" style="border-radius: 12px; border: 1px solid #23252A;" />
  </a>
  <p align="center">
    <em>Interactive walkthrough: AST symbol indexing, architecture evidence brief, and grounded Q&amp;A citations.</em>
  </p>
</div>

### 🎬 Steps to Record / Replicate the Demo:

1. **Ingest a Repository with Zero API Keys:**
   - Open [https://repo-pilot-git.vercel.app](https://repo-pilot-git.vercel.app) or local `http://localhost:3000`.
   - Click one of the quick-launch example pills (`⚡ vercel/swr`, `🐍 pallets/flask`, or `🚀 gin-gonic/gin`) or paste any public GitHub URL into the hero input and click **Begin Exploration**.
   - Notice the repository tree streams and pins to an immutable commit SHA (`5d80486f...`).
2. **Navigate Code with AST Symbol Precision:**
   - In the **Code Explorer** (`/explore`), browse the directory tree. On mobile, switch seamlessly using the **Files** and **Code** tabs.
   - Click `core/use-swr.ts`. Inspect the syntax-highlighted code and click any function chip in the top **Symbols** bar to jump directly to its definition.
3. **Deterministic Symbol & Lexical Search:**
   - Press `/` or click **Search** in the navigation bar.
   - Search for `useSWR` or `initCache`. Results rank exact matches first with line numbers and preview snippets.
   - Click any match to jump straight to the source coordinate.
4. **Inspect Architecture & 2D/3D Graph:**
   - Open **Architecture** (`/architecture`) to view detected frameworks, confirmed application entry points, and directory roles.
   - Toggle between **2D Schematic** and **3D Spatial Projection** and inspect module dependency links.
5. **Ask Grounded Questions with Strict Citations:**
   - Open **Assistant** (`/assistant`).
   - Select a sample prompt: *"Where is the main application entry point and how does initialization work?"*
   - Observe the response citing exact file coordinates `[src/core/use-swr.ts:45-88#useSWR]` with verified citation badges.

---

## 3. Key Capabilities & Implementation Status

| Feature Area | Description | Status | Works on Public Demo Without Key? | Data Source |
| :--- | :--- | :--- | :--- | :--- |
| **Repository Ingestion** | Ingests public GitHub repositories via tarball streaming, validates URLs against SSRF, and pins default branch HEAD to an immutable commit SHA. | **Stable** | Yes (up to public rate limits) | Pinned GitHub Tarball / REST API |
| **Local Workspace Ingestion** | Opens and indexes local directories directly in-browser with private local processing via FileSystem API / drag-and-drop. Zero network upload. | **Stable** | Yes (Client-Side) | Native Browser FileSystem API |
| **Code Explorer** | Resizable dual-pane directory tree and syntax-highlighted code viewer with line numbers and line highlights. | **Stable** | Yes | In-memory extracted source files (< 100KB) |
| **Deterministic Code Search** | Multi-modal search engine combining BM25 lexical scoring, path matching, entry-point boosts, and symbol ranking with language filters. | **Stable** | Yes | In-memory index & client search engine |
| **AST Symbol Extraction** | Real Tree-sitter WASM grammars for supported languages (TS/TSX, JS, Python, Go, Rust) with heuristic regex fallback (`confidence: heuristic`). | **Stable** | Yes | Tree-sitter WASM / heuristic fallback parser |
| **Architecture Visualization** | Interactive 2D graph (default) with optional WebGL 3D orbital perspective map and dependency linking. | **Beta** | Yes | Manifest analysis (`package.json`, `go.mod`, etc.) |
| **Architecture Evidence Brief** | Summarizes detected frameworks, confirmed application entry points, and directory roles from repo evidence. | **Stable** | Yes | Manifest heuristics & directory inspection |
| **Codebase Health & Audit Export** | Deterministic quality grading (A+ through D), Markdown audit report export, and print/PDF documentation generator. | **Stable** | Yes | In-memory health scoring engine & markdown generator |
| **Grounded Code Assistant** | Grounded Q&A with bounded context, anti-prompt injection delimiters, and strict citation verification against the pinned commit SHA. | **Beta** | Yes (Deterministic citation mode without key; BYO key / Ollama for AI generation) | Local Ollama, BYO OpenAI-compatible key, or offline search |
| **Bug & Stack Trace Analyzer** | Multi-language stack trace parser (Node/V8, Python chained, Go, Rust) with ANSI stripping, 64KB cap, and culprit hypothesis ranking. | **Beta** | Yes (Parsing, hypothesis ranking, and test checklists work without key) | Stack frame parser & pattern matcher |
| **Patch Review & PR Export** | Validates candidate unified diffs in-memory against pinned file lines (`Unverified: review before applying`) and exports Markdown PR drafts. | **Beta** | Yes (Suggestion scaffolds generated without AI; AI diff validation with BYO key) | In-memory diff validator & hypothesis engine |
| **Auth & Quota Waterfall** | Stateless Auth.js v5 (`next-auth@beta`) encrypted `HttpOnly` JWT cookies (`AUTH_SECRET`), 3-tier 5,000 req/hr GitHub OAuth waterfall (User Bearer → App OAuth Basic fallback → `ETag` `304` + browser `raw.githubusercontent.com`), platform-trusted IP rate limits, `rp_cookie_consent` gating optional IndexedDB persistence, and branded `404`/`403` error boundaries. | **Stable** | Yes | Auth.js JWT Cookies, GitHub OAuth Waterfall, Redis/Memory |

---

## 3. Representative Use Cases

1. **First-Time Open-Source Contributors**:
   Quickly locate application entry points, configuration schemas, and test directories in unfamiliar repositories to understand where a bug fix or new feature belongs.
2. **Engineers Joining a New Codebase**:
   Survey dependencies, module hierarchies, and architecture briefs within seconds without waiting for bulky IDE background indexing tasks.
3. **Production Incident & Bug Triage**:
   Paste an error log or stack trace from CI or production to isolate user-code frames, pinpoint root causes, and draft candidate minimal unified diffs.
4. **Privacy-Conscious Developers & Students**:
   Explore and query codebases on local hardware without paying subscription fees or sending proprietary source code to hosted cloud APIs.

---

## 4. How RepoPilot Works

```mermaid
flowchart TD
  %% Modern High-Contrast RepoPilot End-to-End System Architecture

  classDef gateway fill:#1E1B4B,stroke:#818CF8,stroke-width:2px,color:#FFFFFF,font-weight:600,rx:8px;
  classDef parser fill:#064E3B,stroke:#34D399,stroke-width:2px,color:#FFFFFF,font-weight:600,rx:8px;
  classDef ui fill:#082F49,stroke:#38BDF8,stroke-width:2px,color:#FFFFFF,font-weight:600,rx:8px;
  classDef ai fill:#2E1065,stroke:#C084FC,stroke-width:2px,color:#FFFFFF,font-weight:600,rx:8px;
  classDef debug fill:#4C0519,stroke:#FB7185,stroke-width:2px,color:#FFFFFF,font-weight:600,rx:8px;
  classDef store fill:#18181B,stroke:#FBBF24,stroke-width:2px,color:#FFFFFF,font-weight:600,rx:8px;
  classDef branch fill:#451A03,stroke:#F59E0B,stroke-width:2px,color:#FFFFFF,font-weight:600;

  subgraph IngestLayer["  🌐 1. INGESTION & SSRF SECURITY GATEWAY  "]
    A(["🌍 Public GitHub URL"]):::gateway
    B[["🔒 SSRF Safety & Host Validation"]]:::gateway
    C[("📌 Resolve & Pin Commit SHA")]:::store
    D[["🌲 Recursive Git Tree Streaming"]]:::gateway
    A --> B --> C --> D
  end

  subgraph AnalysisLayer["  ⚡ 2. DETERMINISTIC AST & ARCHITECTURE ENGINE  "]
    E["📂 In-Memory Safe File Tree"]:::parser
    F[["🔍 AST Tree-Sitter Symbol Parser"]]:::parser
    G[["📜 Manifest & Framework Detector"]]:::parser
    H[("📊 Ranked Symbol Lexical Index")]:::store
    I[("🗺️ 3D Spatial Architecture Graph")]:::store
    D --> E
    D --> F --> H
    D --> G --> I
  end

  subgraph ExplorerLayer["  💻 3. WORKSPACE NAVIGATION & VISUALIZATION  "]
    J["🖥️ File Tree & Multi-Language Viewer"]:::ui
    K["🔎 Instant Symbol & Code Search Engine"]:::ui
    L["🌐 Interactive 3D Architecture Canvas"]:::ui
    E --> J
    H --> K
    I --> L
  end

  subgraph AiLayer["  🧠 4. BOUNDED CONTEXT RAG & VERIFIED AI  "]
    M["📦 Bounded Context Packager (4,000 Tokens)"]:::ai
    N{"⚡ Local Ollama Active?"}:::branch
    O[["🤖 Local LLM Inference (qwen2.5-coder)"]]:::ai
    P["🛡️ Deterministic Offline Knowledge Base"]:::store
    Q[["✅ Line-Level Citation Verifier"]]:::ai
    R(["💡 Evidence-Grounded Answer + Exact Lines"]):::gateway

    J & K & L --> M
    M --> N
    N -->|Yes: Local Daemon| O --> Q --> R
    N -->|No: Offline Fallback| P --> R
  end

  subgraph DebugLayer["  🛠️ 5. CAUSAL DEBUGGING & PATCH POLICY  "]
    S(["💥 Runtime Error Stack Trace"]):::debug
    T[["🧩 AST Stack Frame Parser & Correlator"]]:::debug
    U["🎯 Ranked Culprit Hypotheses"]:::debug
    V[["📝 Minimal Unified Patch Proposal"]]:::debug
    W(["👤 Developer Verification & PR Export"]):::gateway

    S --> T
    H & E -.->|Symbol Correlation| T
    T --> U --> V --> W
  end

  style IngestLayer fill:#0B0F19,stroke:#312E81,stroke-width:1.5px,color:#C7D2FE;
  style AnalysisLayer fill:#061A14,stroke:#065F46,stroke-width:1.5px,color:#A7F3D0;
  style ExplorerLayer fill:#081A26,stroke:#0369A1,stroke-width:1.5px,color:#BAE6FD;
  style AiLayer fill:#150A21,stroke:#6B21A8,stroke-width:1.5px,color:#E9D5FF;
  style DebugLayer fill:#1F0910,stroke:#9F1239,stroke-width:1.5px,color:#FECDD3;

  linkStyle default stroke:#64748B,stroke-width:1.5px;
```

### The 6-Stage Workflow:

1. **Ingest & Pin Revision**:
   When a user inputs `https://github.com/owner/repo`, RepoPilot validates the host against SSRF policies, calls GitHub's REST API, and resolves the active branch to its immutable commit SHA. This ensures line coordinates and references remain permanent.
2. **Filter & Index**:
   Binary files, build artifacts (`node_modules/`, `dist/`), and files exceeding 100KB are excluded. Supported files are indexed for symbols (functions, classes, interfaces).
3. **Map Architecture**:
   Manifest files (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`) are evaluated to detect frameworks (Next.js, React, Express, FastAPI, Flask, etc.) and map directory roles.
4. **Search & Browse**:
   Users navigate directory hierarchies, search symbols with immediate ranking, and inspect code with line-level accuracy.
5. **Contextual Q&A**:
   Queries sent to the assistant are matched against indexed source files, bounded to 4,000 tokens, and passed to local Ollama. Citations returned by the model are validated against indexed files before presentation. If Ollama is offline, deterministic search matches are presented.
6. **Investigate & Review**:
   Runtime error stack traces are parsed into structured frames, correlated with source files, and translated into ranked hypotheses and candidate diffs for human verification.

---

## 5. Architecture & Design Decisions

### A. Separation of Concerns
RepoPilot is built as a modular monolith. Domain packages reside under `packages/` with strict Zod validation contracts:
- `@repopilot/core`: Shared schemas (`RepositoryReference`, `SourceReference`, `BugHypothesis`, `PatchProposal`).
- `@repopilot/github`: GitHub REST client with rate-limit tracking and commit revision pinning.
- `@repopilot/indexer`: Multi-language deterministic symbol extraction engine.
- `@repopilot/search`: Lexical and symbol ranking search engine.
- `@repopilot/analysis`: Framework detection and directory role heuristics.
- `@repopilot/ai`: Local Ollama adapter, bounded prompt construction, and citation verification.
- `@repopilot/debugging`: Stack trace parser and root-cause hypothesis formulator.
- `@repopilot/execution`: Execution safety policies and reproducible manual instructions.

### B. Why Deterministic Tools Precede AI
AI models can hallucinate non-existent files, misquote syntax, or generate plausible-sounding errors. In RepoPilot, deterministic AST indexing, file tree navigation, and keyword search function completely independently of AI. AI is treated as an optional interpretive layer, never a prerequisite for basic navigation.

### C. Human-in-the-Loop Patch Policy
RepoPilot adheres to strict developer safety standards:
- It **never** applies patches automatically to local or remote repositories.
- It **never** runs arbitrary build or test scripts on the server.
- All candidate diffs are presented in unified diff view for manual inspection and local reproduction.

### D. Visual Design System
RepoPilot uses a cohesive, high-density dark interface tailored for engineering workspaces:
- **Canvas**: Deep obsidian `#010102`.
- **Surfaces**: Stepped elevation (`#0F1011`, `#141516`, `#18191A`, `#191A1B`).
- **Dividers**: Crisp 1-pixel borders (`#23252A`, `#34343A`, `#3E3E44`).
- **Accent**: Restrained lavender-blue (`#5E6AD2`, hover `#828FFF`, active `#4D58B4`) reserved for primary actions, focus indicators, and active navigation items.
- **Typography**: Clean sans-serif for interface elements, monospace for code, commit hashes, line numbers, and symbol signatures.

---

## 6. Honest Comparison Against Real Alternatives

RepoPilot is built for rapid, evidence-grounded public repository exploration, architectural visualization, and localized debugging without mandatory subscriptions. Here is how it honestly compares against closer developer tools (**DeepWiki**, **Aider repo map**, and **Sourcegraph Cody**), including areas where RepoPilot deliberately loses:

| Dimension | RepoPilot | DeepWiki | Aider Repo Map | Sourcegraph Cody |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Workflow** | **Browser exploration & Q&A**: Read-only AST symbol jumping, 2D/3D maps, verified citations | **Doc generation**: Web-based AI documentation wiki for codebases | **Terminal paired editing**: Autonomous multi-file code editing & git commits | **IDE code assistant**: In-editor code generation, autocomplete, enterprise chat |
| **Setup & Onboarding** | **Zero setup**: Open browser, paste public URL (no git clone or install) | Web signup, cloud repo ingestion | Requires `pip install`, local git clone, and API key | IDE extension install, account signup, server connection |
| **Offline Core Operation** | **Native offline core**: Browsing, AST symbols, 2D/3D maps, BM25 search work with zero AI | No (requires cloud platform & LLM) | Partial (repo map uses Tree-sitter locally; editing requires LLM) | No (requires cloud or self-hosted enterprise server) |
| **Citation Verification** | **Strict 3-pass verification**: File in commit SHA, non-empty code span, and claim support check (weak support flagged) | Document-level wiki references; no line span checks | AST map in prompt; model output is not verified against line spans | Citations linked to SCIP graph; ungrounded text not automatically stripped |
| **Code Modification & Editing** *(RepoPilot Loses)* | **LOSS (Read-Only)**: Unified diff proposals for manual review. **Does NOT edit files or execute changes.** | **LOSS**: Generates documentation; does not edit repository code. | **WIN**: Interactively edits files on disk, applies git commits, and runs test commands. | **WIN**: Direct in-editor code modifications, refactorings, and inline multi-line completions. |
| **Multi-Repo & Enterprise Scope** *(RepoPilot Loses)* | **LOSS (Single-Repo Only)**: Capped at 25MB archive / 1,500 files. No cross-repo search. | Supports multi-repo documentation workspaces. | Operates on current local git repository only. | **WIN**: Enterprise cross-repository indexing across thousands of repos and monorepos. |
| **Type-Aware Semantic Intelligence** *(RepoPilot Loses)* | **LOSS (AST & Heuristics)**: Tree-sitter WASM symbol extraction. **No compiler type-checker or cross-file inference.** | Static AST parsing without full compiler semantic analysis. | Tree-sitter AST definition/reference graph with PageRank ranking. | **WIN**: Compiler-grade SCIP/LSIF code graph with accurate cross-file go-to-definition and type hover. |
| **Privacy & Credential Security** | **Auth & Browser Isolation**: Stateless Auth.js v5 `HttpOnly` JWT cookies (GitHub/Google OAuth); BYO AI keys stay in browser memory/session; local Ollama | Cloud-hosted index; source synced to cloud | API keys stored locally in terminal environment | Enterprise on-prem / cloud SOC2 compliance |
| **Cost** | **$0 / Free**: Deterministic core free forever; zero mandatory subscription | Freemium / Paid subscription for private repos | Free open-source CLI, but requires commercial LLM API costs | Free tier (500 chats/mo); Enterprise license ($$$) for full code graph |

### Summary of Where RepoPilot Loses:
1. **No Code Modification / Direct Editing**: RepoPilot is intentionally a read-only exploration and review tool. If you want an agent to autonomously write code, edit files on disk, and execute git commits, **Aider** or **Cody** is the right tool.
2. **No Compiler-Grade Cross-File Type Checking**: RepoPilot uses WebAssembly Tree-sitter and heuristic extractors rather than a full TypeScript/Go compiler language server. For compiler-exact cross-file type references, **Sourcegraph Cody** (via SCIP) is superior.
3. **Single-Repository Scope**: RepoPilot is designed for fast, focused single-repository inspection and cannot index an entire enterprise organization's multi-repository fleet like **Sourcegraph**.
4. **Repository Size Ceiling**: Archives exceeding 25MB or 1,500 files are bounded to preserve browser performance.

---

## 7. Technology Stack

RepoPilot is built strictly on verified open-source technologies:

- **Framework**: [Next.js 14](https://nextjs.org/) (App Router, React Server Components, Route Handlers)
- **Language**: [TypeScript 5](https://www.typescriptlang.org/) (Strict Mode enabled)
- **UI & Layout**: [React 18](https://react.dev/), [Tailwind CSS 3](https://tailwindcss.com/)
- **Icons**: [Lucide React](https://lucide.dev/)
- **Data Validation**: [Zod 3](https://zod.dev/) (Strict contract validation across all API routes)
- **3D Visualization**: [Three.js](https://threejs.org/) WebGL canvas
- **Testing**: [Vitest 2](https://vitest.dev/) (Unit and integration suites)
- **Local AI Daemon**: [Ollama](https://ollama.com/) (Optional, supports `qwen2.5-coder:1.5b`, `llama3.2:3b`, etc.)

---

## 8. Choose Your AI Setup

RepoPilot provides three distinct operating configurations to match your privacy requirements, hardware capabilities, and budget:

| Setup Mode | Quality & Multi-File Reasoning | Cost / Limits | Privacy & Data Boundary | Hardware Recommendations |
| :--- | :--- | :--- | :--- | :--- |
| **Local Ollama** | Good (Fast code Q&A) | **$0 / Free** (Zero API fees) | **100% Private** (Runs on local machine) | • **16 GB+ RAM**: 7B model (`qwen2.5-coder:7b`)<br>• **8 GB RAM**: 1.5B model (`qwen2.5-coder:1.5b`)<br>*(Hardware limited by local CPU/GPU)* |
| **Bring-Your-Own Key** | **Best Quality** (Frontier reasoning) | Provider rates apply | **Browser-Isolated** (Never saved to server databases or server logs) | Any laptop / desktop (Cloud API handles compute) |
| **Offline Mode** | Deterministic (BM25 + AST) | **$0 / Free** | **100% Offline** (No outbound AI calls) | Any hardware (Runs in browser memory) |

### Setup Details

#### 1. Local Ollama (Private & Free, Hardware-Limited)
Run open-weights coding models locally on your workstation using [Ollama](https://ollama.com). No credit card, API key, or cloud account required.
- **Hardware Guidance**:
  - Machines with **16 GB RAM or more**: We recommend a 7B-class model for robust multi-file code understanding:
    ```bash
    ollama run qwen2.5-coder:7b
    ```
  - Machines with **8 GB RAM**: We recommend a lightweight 1.5B model that runs smoothly on standard laptops:
    ```bash
    ollama run qwen2.5-coder:1.5b
    ```
- **Trade-off**: Private and free, but hardware limited. Local inference latency and token context throughput depend entirely on your available CPU, GPU, and RAM.

#### 2. Bring-Your-Own Key (Hosted API, Best Quality)
Connect an OpenAI-compatible endpoint in `/settings/ai` (e.g. OpenAI `gpt-4o-mini`, Groq `llama-3.3-70b-versatile`, OpenRouter, or DeepSeek).
- **Security & Storage**: BYO AI keys are isolated strictly in browser storage (`sessionStorage`, never saved to server databases or server logs). GitHub & Google OAuth sessions run statelessly via Auth.js v5 encrypted `HttpOnly` JWT cookies. Your BYO key is sent only over HTTPS for your active request session.
- **Trade-off**: Delivers the highest synthesis quality, fastest generation speed, and deepest multi-file reasoning, but provider rate limits and per-token costs apply.

#### 3. Offline Mode (Always Works, Deterministic)
If no AI provider is configured or Ollama is not running, RepoPilot functions natively in **Offline Mode**.
- **Capabilities**: Full repository tree exploration, Tree-sitter AST symbol extraction, 2D/3D architecture maps, and ranked lexical/symbol search.
- **Trade-off**: Citations are derived deterministically from indexed symbols and code locations. No generative natural language explanation is synthesized, but every result is verified to exist at the pinned commit SHA.

---

## 9. Quick Start

### Hybrid Architecture Overview

```text
Next.js 14 Web UI (src/app)
        │  proves http://127.0.0.1:8000/health (1000ms timeout)
        ├── Online  ──► FastAPI / Typer CLI (python-engine/)
        │                  ├── Python ast (native AST + call-graph)
        │                  ├── tree-sitter-language-pack (TS/JS/Go/Rust/Java)
        │                  ├── sqlite3 FTS5 (BM25 ranked code search)
        │                  └── LibCST (comment-preserving diff + compile() gate)
        └── Offline ──► Client-side deterministic engine + /assistant?mode=sample
```

### 3-Command Quickstart: Python Engine CLI

```bash
cd python-engine && pip install -e ".[dev]"
repopilot index ..
repopilot triage vercel/swr --difficulty beginner
repopilot serve --port 8000
```

### Automated Issue Triage, Auto-Traceback Mapping & PR Review Intelligence
- **Web UI (`/debugging`)**: Automatically fetches the top 30 open issues in a single API call (with 10-minute `IndexedDB` caching), classifies each by **Severity** (`critical` / `medium` / `low`), **Contributor Difficulty** (`beginner` / `intermediate` / `advanced`), and **Claimability** (`unclaimed` / `stale_pr` >14d / `active_pr`), extracts embedded Python/Node tracebacks, lazily fetches linked PRs and maintainer review comments on click, and exports a one-click **GSoC PR Draft** (`Fixes #<number>`).
- **CLI**: `repopilot triage <owner/repo> [--difficulty beginner|intermediate|advanced] [--json]`
- **FastAPI**: `POST /issues/triage` and `POST /issues/{issue_number}/investigate`

### 3-Command Quickstart: Web UI

```bash
npm ci
npm run build
npm run dev
```

Or launch both services together with Docker Compose:

```bash
docker compose up --build
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

### Verified OSS Bug Fixes (Upstream GSoC Tracker)

| Repository | Issue / Root Cause | Verified Symbol Coordinate | PR / Status |
| :--- | :--- | :--- | :--- |
| `vercel/swr` | Key serialization & cache subscription lifecycle | `src/core/use-swr.ts:118-136#useSWRHandler` | Grounded Sample Baseline |
| `Mohit-Rocky-25/RepoPilot` | Hybrid Python AST/LibCST engine & 3-tier citation verification | `python-engine/src/repopilot/ast_indexer.py` | Verified (CI Green) |
| *(Ready for GSoC PRs)* | — | — | — |

### Prerequisites
- **Node.js**: v18.18+ or v20+
- **npm**: v9+ or v10+
- *(Optional)* **Ollama**: For local AI inference ([https://ollama.com](https://ollama.com))

### 1. Clone the Repository
```bash
git clone https://github.com/Mohit-Rocky-25/RepoPilot.git
cd RepoPilot
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment (Optional)
Copy the example environment configuration:
```bash
cp .env.example .env.local
```
*Note: RepoPilot works completely out-of-the-box without editing `.env.local`. All values have safe zero-budget defaults.*

```ini
# Default configuration
PORT=3000
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Optional local Ollama inference
OLLAMA_BASE_URL=http://localhost:11434
DEFAULT_AI_MODEL=qwen2.5-coder:1.5b

# Stateless Auth.js v5 & 5,000 req/hr GitHub OAuth Waterfall
AUTH_SECRET=
AUTH_GITHUB_ID=
AUTH_GITHUB_SECRET=
AUTH_GOOGLE_ID=
AUTH_GOOGLE_SECRET=
# Optional fallback token for CLI / server scripts
GITHUB_TOKEN=
```

### 4. Run the Development Server
```bash
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## 10. Development & Verification Commands

RepoPilot includes automated verification scripts to ensure code health:

```bash
# Type checking (TypeScript Strict Mode)
npm run typecheck

# Unit, integration, and security test suite (356 tests across 50 files)
npm test

# Automated retrieval, citation validity, and weak-support evaluation (52 questions across 6 repos)
npm run eval

# Production bundle build
npm run build

# Start production server
npm start
```

### Measured Evaluation Benchmarks (`npm run eval`):

| Metric | Measured Score | Target | Verdict |
| :--- | :--- | :--- | :--- |
| **Retrieval Recall@5** | **98.1%** (51/52) | > 85.0% | **PASS** |
| **Symbol Ranking Top-3 Recall** | **98.1%** (51/51) | > 80.0% | **PASS** |
| **Citation Strict Validity** | **100.0%** (52/52) | > 95.0% | **PASS** |
| **Weak-Support Rate** | **7.7%** (4/52 flagged) | < 15.0% | **PASS** |
| **Human Correctness Score** | **100.0%** (104/104 pts) | > 80.0% | **PASS** |
| **Average Query Latency** | **1 ms** | < 250 ms | **PASS** |

*Evaluated across 6 public repositories (3 major frameworks, 3 micro-libraries: `vercel/swr`, `pallets/flask`, `gin-gonic/gin`, `developit/mitt`, `pallets/itsdangerous`, `uber-go/ratelimit`) pinned to immutable commit SHAs. Full detailed report in [`docs/eval-results.md`](docs/eval-results.md).*

---

## 11. Design System & Theming (Google / GDG Specification)

RepoPilot implements a comprehensive Google/GDG-style developer design system, documented in full detail in [`DESIGN.md`](DESIGN.md).

### Visual Principles & Theme Architecture
- **Light Theme by Default**: High-contrast, clean developer surface inspired by Google Cloud Console, Android Developers, and web.dev (`#F8F9FA` background, `#FFFFFF` surface, `#202124` text, `#5F6368` muted text).
- **Dark Theme on Demand**: Obsidian-toned dark theme (`#202124` background, `#292A2D` surface, `#E8EAED` text, `#9AA0A6` muted text) available as a user choice via the `ThemeSwitcher` segmented control.
- **Zero Flash of Wrong Theme (FOUC)**: A synchronous blocking script in `<head>` queries `localStorage['repopilot-theme']` before any CSS or DOM elements render, preventing any flash on dark OS devices.
- **WCAG 2.1 AA Contrast Strictness**: Every single text-to-background pairing is mathematically verified to exceed 4.5:1. Yellow (`#FBBC04`) is strictly forbidden for text on light backgrounds; high-contrast amber `#B06000` (5.2:1) is used for warning callouts and badges.
- **Signature Google/GDG Brand Elements**:
  - `TopColorBar`: Fixed 3px horizontal bar at the top of the viewport featuring equal Blue, Red, Yellow, Green bands.
  - `FourDots`: Inline 4-color status motif used across hero, dialogs, and loaders.
  - `AccentCard`: Interactive cards with a 4px rotating brand accent border.
- **Theme-Aware Non-CSS Surfaces**:
  - **2D/3D Architecture Map**: Canvas background, perspective grid, node taxonomy circles, edge connections, and labels dynamically react to theme switches.
  - **Mermaid Vector Diagrams**: Diagram renderer dynamically configures `mermaid.initialize` theme variables and re-renders upon theme changes; PNG exports adapt background color.
  - **Code Viewer**: Dark obsidian syntax container (`bg-theme-code-bg`) ensuring syntax token contrast across both modes.

For the full specification including contrast measurement tables, token taxonomy, and component guidelines, see [`DESIGN.md`](DESIGN.md).

---

## 12. Feature-Specific Usage Instructions

### A. Code Explorer (`/explore`)
1. Import a public GitHub repository URL (e.g. `https://github.com/facebook/react`).
2. Browse directory structures in the left pane.
3. Select any supported text or source file to inspect it in the right pane.
4. Line numbers and syntax highlighting are rendered automatically. Click on symbol definition jump chips to navigate directly to functions, classes, or interfaces.

### B. Interactive Architecture Map (`/architecture`)
1. Access the 2D planar graph by default for an accessible, low-power view of modules and imports.
2. Toggle **3D Spatial Mode** to enter the interactive WebGL orbital perspective map with dynamic node clustering.
3. Drag with the mouse to orbit, scroll to zoom, and right-click to pan.
4. Click any module node (lavender for entry points, cyan for modules, emerald for configuration) to open its details drawer and inspect connected dependencies.
5. Click the **Architecture Evidence Brief** tab to view detected frameworks, confirmed application entry points, and directory roles derived from repository evidence.

### C. Ranked Code Search (`/search`)
1. Press `Ctrl+K` (or `Cmd+K`) from any screen to open the global search palette, or navigate to `/search`.
2. Enter a symbol name, function identifier, or keyword.
3. Filter by programming language using the dropdown.
4. Click any ranked match card to navigate to the exact source line in the Explorer.

### D. Grounded Code Assistant (`/assistant`)
1. *(Optional)* Start Ollama locally (`ollama run qwen2.5-coder:7b`) or configure an OpenAI-compatible BYO key in `/settings/ai`.
2. Type an architectural or functional question into the input form.
3. The assistant returns a grounded response accompanied by clickable source citation cards (`file.ts:L12-L45`). Citations are verified to exist in the pinned commit; invalid citations are stripped, and weak support is visibly flagged.
4. If no AI provider is configured, the assistant operates in deterministic offline mode, presenting verified BM25 lexical and symbol matches.

### E. Bug Investigation & Patch Review (`/debugging` → `/patches`)
1. In `/debugging`, enter an issue title and paste an error log or stack trace (Node/V8, Python chained, Go, Rust).
2. Click **"Investigate Root Cause"**.
3. The engine parses the stack trace into user-code vs dependency frames, formulates ranked hypotheses, and proposes testable next steps.
4. If an AI provider is active, minimal unified diffs are generated and validated in memory against file contents before being displayed (`Unverified: review before applying`).
5. Click **"Send Candidate Patch to Patch Review →"** to hand off the investigation to `/patches`.
6. Review the proposed diff, run the suggested regression tests locally, and click **"Copy PR Markdown Draft"** to prepare a pull request for GitHub.

---

## 13. Security, Privacy & Known Limitations

### Security Protections:
- **SSRF Safeguards**: All repository imports and AI base URLs are strictly checked against SSRF policies. Resolves DNS ahead of connection, blocking loopback IPs, private RFC1918 subnets, link-local metadata addresses (`169.254.169.254`), and IPv4-mapped IPv6 variants.
- **Safe Tarball Extraction**: Ingestion downloads a single gzipped tarball from `codeload.github.com`, enforcing a 25MB archive cap, 100KB per-file cap, symlink root containment, and path traversal (`../`) rejection.
- **Path Traversal Mitigation**: File path lookups within repository trees are validated against directory navigation sequences (`..`) and null bytes.
- **Read-Only Static Analysis**: No arbitrary repository scripts, package install hooks, or test runners are executed on the server. Proposed diffs are validated in memory for human review.
- **Stateless Auth, Cookie Consent & Client-Side Isolation**: Auth.js v5 (`next-auth@beta`) stores OAuth sessions inside encrypted `HttpOnly` JWT cookies (`AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`) powering the 3-tier **5,000 req/hr** GitHub waterfall (`User Bearer` → `App OAuth Basic` fallback on missing/revoked token → `ETag` `304` + browser `raw.githubusercontent.com`), while optional IndexedDB SHA cache & workspace history are gated by the `rp_cookie_consent` cookie (`Accept All` vs. `Essential Only`), optional BYO AI keys remain client-side only without server persistence, and access/route errors render branded `404` / `403` boundaries.
- **SVG XSS Sanitization**: Mermaid architecture diagrams are sanitized via DOMParser, stripping `<script>`, inline event handlers (`onload`), and `javascript:` pseudo-protocols.

### Supported Browsers, Devices & Mobile Architecture:
- **Supported Browsers:** Google Chrome (desktop & mobile 110+), Apple Safari (iOS 16+ & macOS 13+), Mozilla Firefox (115+), Microsoft Edge (110+), Samsung Internet (21+).
- **Responsive Target Viewports:** Full fidelity from 320px (compact mobile) to 1280px+ (desktop), including 360px (mid-range Android baseline), 390px/412px (iPhone 14/15, Pixel 7), 600px/768px (iPad portrait), and 1024px (iPad landscape).
- **Mobile Touch Ergonomics:**
  - Persistent bottom tab bar with safe-area insets (`pb-safe`) for one-tap access to Explorer, Architecture, Assistant, and Debugging.
  - Slide-out mobile navigation drawer with focus trapping, body scroll locking, and `Escape` dismissal.
  - Interactive touch targets strictly sized to `>= 44x44px` with minimum 8px spacing.
  - Form inputs and textareas compute to `>= 16px` font size to permanently eliminate iOS auto-zoom on focus.
  - Code viewer containerized horizontal scroll with sticky line numbers and user-adjustable font zoom.
  - Architecture map supports one-finger panning, two-finger pinch-to-zoom, double-tap node focus, and automatic 2D default on screens `< 768px` with GPU memory capped at `2x DPR`.
  - Dynamic virtual keyboard compensation via `window.visualViewport` keeping assistant inputs visible above on-screen keyboards.
- **Mobile Limitations & Graceful Degradation:**
  - *Local Folder Picking:* Mobile browsers (iOS Safari, Android Chrome) do not support the File System Access API directory picker (`showDirectoryPicker`). RepoPilot feature-detects support, offering `webkitdirectory` where available, and displays helpful guidance suggesting GitHub URL exploration or desktop use.
  - *Mobile Memory Safety:* Client-side repository ingestion enforces a conservative 500KB per-file cap and 250-file total limit on mobile devices to prevent tab crashes on 4GB RAM devices.

### Known Limitations:
- **Public Repositories Only**: RepoPilot targets public GitHub repositories. Private repository OAuth authentication and organization access are not currently supported.
- **Repository Size Caps**: Repositories are bounded to a maximum archive size of 25MB, up to 1,500 active source files, and individual source files capped at 100KB. Files exceeding these bounds are omitted from indexing.
- **AST Language Coverage**: Tree-sitter WASM grammars are provided for TypeScript/TSX, JavaScript, Python, Go, and Rust. Other file types fall back to heuristic pattern extraction (`confidence: heuristic`).
- **Model-Quality Caveats**: Models under 7B parameters (such as `1.5B` fast models) can struggle with complex architectural synthesis. While RepoPilot's citation verifier flags weak support and strips hallucinated citations, all generated answers and patch suggestions should be reviewed by an engineer before use.
- **Serverless Rate Limiting**: In-memory rate limiting is best-effort on serverless platforms (e.g. Vercel) and resets across cold starts. Production deployments should configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for distributed rate limiting.

---

## 14. Project Structure

```
RepoPilot/
├── src/
│   ├── app/                         # Next.js 14 App Router pages & API routes
│   ├── components/                  # Layout, Explorer, Architecture 3D, and UI primitives
│   ├── context/                     # RepositoryContext (State persistence across routes)
│   └── styles/                      # globals.css (Design system tokens & variables)
├── packages/                        # Domain packages (Strict TypeScript & Zod contracts)
│   ├── core/                        # Shared domain types & Zod schemas
│   ├── github/                      # GitHub REST client & rate limit cache
│   ├── indexer/                     # Deterministic symbol extractor (TS, JS, Py, Go, Rust)
│   ├── search/                      # Ranked text & symbol search engine
│   ├── analysis/                    # Framework & entry point detector
│   ├── ai/                          # Bounded Ollama client & citation validator
│   ├── debugging/                   # Stack trace parser & candidate diff generator
│   └── execution/                   # Read-only static analysis policies
├── legacy/                          # Archived pre-Next.js static HTML/CSS prototypes
├── DESIGN.md                        # Single source of truth for Google/GDG design system & WCAG AA tokens
├── docs/                            # Architecture specifications & decision records (ADRs)
├── tests/                           # Vitest unit and integration test suites
├── assets/                          # Official brand logo and banner imagery
├── .github/                         # Issue templates, PR template
├── CONTRIBUTING.md                  # Comprehensive developer contribution guidelines
├── SECURITY.md                      # Security vulnerability reporting & threat model
├── CHANGELOG.md                     # Version release history
└── LICENSE                          # MIT License
```

---

## 15. Contributing

We welcome contributions from developers, researchers, and open-source advocates!

Please read our [Contributing Guide](CONTRIBUTING.md) and [Code of Conduct](CODE_OF_CONDUCT.md) for details on code standards, development setup, and our pull request process.

### Priority Areas for Contribution:
- **Language Parsers**: Add Tree-sitter AST extractors for Kotlin, C++, Ruby, PHP, and Java.
- **Framework Heuristics**: Expand framework detection for Svelte, Vue, Django, Spring, and Elixir.
- **Local AI Prompting**: Optimize prompt templates for lightweight 1B–3B open-weights models.
- **End-to-End Testing**: Expand Playwright test suites for browser interaction flows.

---

## 16. Roadmap

Only verified upcoming enhancements are listed below:
- [ ] **Tree-sitter WASM Integration**: In-browser Tree-sitter parsers for deep semantic symbol trees across additional languages.
- [ ] **Git Diff Comparison**: Compare two commit SHAs on the same repository with visual side-by-side diff highlighting.
- [ ] **Exportable Architecture Diagrams**: Export 3D and 2D architecture maps to SVG and Mermaid format.

---

## 17. Python Engine, MCP Server & Measured Benchmarks

RepoPilot includes a local Python AST/CST & Hybrid Search engine (`python-engine/`) with zero paid API dependencies:

### Local CLI & FastAPI Capabilities
- **MCP Server (`repopilot mcp`)**: Exposes `index_repository`, `hybrid_search`, `map_traceback`, `triage_github_issues`, `investigate_github_issue`, and `generate_cst_patch` over `stdio`.
- **Local & Shallow-Clone Ingestion (`repopilot clone-index <path-or-url>`)**: Ingests local folders or shallow-clones public `https://github.com/<owner>/<repo>` URLs (`--depth 1 --single-branch`) with SSRF, symlink-escape, and 1 MB binary guards (`POST /workspace/ingest`).
- **Hybrid Retrieval (SQLite FTS5 + Vector Embeddings + RRF)**: Combines sparse BM25 (`FTS5`) and dense 128-dim identifier/trigram vectors via Reciprocal Rank Fusion (`k=60`) (`POST /search/hybrid`).
- **Isolated Worktree Patch Verification (`repopilot verify-patch <repo> --diff <patch>`)**: Applies candidate diffs inside a temporary `git worktree` and runs `pytest` or `npm test` without mutating your working tree (`POST /patch/verify`).

### IDE MCP Configuration (`mcpServers`)

Add RepoPilot to Cursor, VS Code, Claude Desktop, or Antigravity IDE:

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

### Measured Benchmarks ([`BENCHMARK_REPORT.md`](BENCHMARK_REPORT.md))

| Benchmark | Measured Result | Sample |
| --- | --- | --- |
| **Citation Grounding Precision** | **100.0%** (Recall: 100.0%, Hallucination Rejection: 100.0%) | Controlled Deterministic Suite (20 claims: 10 grounded, 10 hallucinated) |
| **Traceback-to-Root-Cause Recall@1** | **100.0%** (15/15 exact enclosing symbols) | Controlled Deterministic Suite (15 multi-frame tracebacks) |
| **Indexing Latency (RepoPilot Engine)** | **1589.39 ms** (14 files, 136 symbols, 1.84 MiB peak) | `python-engine/src/repopilot` |
| **Indexing Latency (500-File Polyglot Repo)** | **4335.39 ms** (500 files, 700 symbols, 2.08 MiB peak) | Python / TS / Go / Rust |
| **Failure-Mode Resilience** | **5/5 PASS** | SSRF, 429, >1MB binary, bad syntax, offline Ollama |

---

## 18. License & Attribution

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for full details.

Developed in the open for the global software engineering community.
