"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Cpu,
  Zap,
  AlertTriangle,
  Layers,
  ArrowLeft,
  Home,
  ArrowRight,
  Lock
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

export default function DocsPage() {
  const router = useRouter();

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Navigation Directions: Back, Home & Workspace */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back();
            } else {
              router.push("/");
            }
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted hover:text-theme-text transition-all cursor-pointer shadow-xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Go Back</span>
        </button>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted hover:text-theme-text transition-all shadow-xs"
          >
            <Home className="w-3.5 h-3.5 text-theme-blue" />
            <span>Home</span>
          </Link>
          <Link
            href="/explore"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-blue/10 hover:bg-theme-blue/20 border border-theme-blue/30 text-xs font-mono text-theme-blue-text hover:text-theme-blue-hover transition-all shadow-xs"
          >
            <span>Workspace</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Header */}
      <div className="pb-3 border-b border-theme-border">
        <h1 className="text-xl font-semibold text-theme-text flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-theme-blue shrink-0" />
          <span>Documentation, User Guide &amp; Limitations</span>
        </h1>
        <p className="text-sm text-theme-text-muted mt-1 leading-relaxed">
          Comprehensive guide to RepoPilot&apos;s evidence-grounded workflow, AI provider options, GitHub authentication, and operating constraints.
        </p>
      </div>

      {/* Mission & Overview */}
      <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-theme-blue shrink-0" />
          <h2 className="text-sm font-semibold text-theme-text uppercase tracking-wide font-mono">
            Product Mission &amp; Philosophy
          </h2>
        </div>
        <p className="text-theme-text-muted leading-relaxed">
          RepoPilot is built for students, open-source contributors, and software engineers investigating unfamiliar codebases. It provides an evidence-grounded workflow from repository import to code exploration, symbol navigation, interactive 2D/3D architecture and Mermaid diagrams, bug investigation, and PR patch preparation — usable with zero required cloud API subscriptions.
        </p>
      </Card>

      <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
        <h2 className="text-sm font-semibold text-theme-text">Open any repository from its address</h2>
        <p className="text-theme-text-muted leading-relaxed">
          Replace <code className="font-mono text-xs text-theme-text">github.com</code> with{" "}
          <code className="font-mono text-xs text-theme-text">repo-pilot-git.vercel.app</code> in the address of a repository,
          file, issue or pull request, and it opens here.
        </p>
        <p className="text-theme-text-muted leading-relaxed">To add a button to your own README, paste this and change the last two names:</p>
        <pre className="p-3 rounded-lg border border-theme-border bg-theme-surface-alt overflow-x-auto text-xs font-mono text-theme-text">
          {"[![Open in RepoPilot](https://repo-pilot-git.vercel.app/badge.svg)](https://repo-pilot-git.vercel.app/OWNER/REPO)"}
        </pre>
      </Card>

      <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
        <h2 className="text-sm font-semibold text-theme-text">Use it from a coding agent</h2>
        <p className="text-theme-text-muted leading-relaxed">
          Claude, Cursor and other agents that speak MCP can search a public repository here, find definitions, see what a file
          affects and find the files behind an issue. Add this address as an MCP server; no key is needed.
        </p>
        <pre className="p-3 rounded-lg border border-theme-border bg-theme-surface-alt overflow-x-auto text-xs font-mono text-theme-text">
          {"https://repo-pilot-git.vercel.app/api/mcp"}
        </pre>
      </Card>

      {/* Core Capabilities */}
      <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-theme-blue shrink-0" />
          <h2 className="text-sm font-semibold text-theme-text uppercase tracking-wide font-mono">
            Implemented Feature Matrix
          </h2>
        </div>

        <div className="divide-y divide-theme-border border border-theme-border rounded-lg overflow-hidden">
          <div className="p-3.5 bg-theme-surface flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-0.5">
              <span className="font-semibold text-theme-text block">1. Public &amp; Optional Private Repository Ingestion</span>
              <span className="text-xs text-theme-text-muted leading-relaxed block">
                Validates GitHub URLs, checks SSRF safety, pins immutable commit revisions, supports subfolder ingestion, and opens local folders directly in browser memory.
              </span>
            </div>
            <Badge variant="success" size="sm" className="shrink-0 w-fit">FOSS / LIVE</Badge>
          </div>

          <div className="p-3.5 bg-theme-surface flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-0.5">
              <span className="font-semibold text-theme-text block">2. Code Explorer &amp; AST Viewer</span>
              <span className="text-xs text-theme-text-muted leading-relaxed block">
                Directory tree and code with line numbers. Select a name to see where it is defined and used, or Ctrl/⌘ + click it to go to the definition. JavaScript, TypeScript, Python and Go follow imports; other languages match by name. &ldquo;What depends on this file?&rdquo; lists its users and the tests to run; &ldquo;Where to start&rdquo; suggests a reading order.
              </span>
            </div>
            <Badge variant="success" size="sm" className="shrink-0 w-fit">FOSS / LIVE</Badge>
          </div>

          <div className="p-3.5 bg-theme-surface flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-0.5">
              <span className="font-semibold text-theme-text block">3. Full-Text &amp; Symbol Search</span>
              <span className="text-xs text-theme-text-muted leading-relaxed block">
                Deterministic ranked search across paths, extracted symbols, and hydrated file contents (with explicit path-only indication and one-click file hydration for GitHub repos).
              </span>
            </div>
            <Badge variant="success" size="sm" className="shrink-0 w-fit">FOSS / LIVE</Badge>
          </div>

          <div className="p-3.5 bg-theme-surface flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-0.5">
              <span className="font-semibold text-theme-text block">4. 2D/3D Architecture, Mermaid &amp; Code Health Scorecard</span>
              <span className="text-xs text-theme-text-muted leading-relaxed block">
                Interactive 2D planar and 3D perspective topology graph, 8 Mermaid dependency diagram types with SVG/PNG export, framework/entry-point detection, and a 6-check deterministic Code Health Scorecard.
              </span>
            </div>
            <Badge variant="success" size="sm" className="shrink-0 w-fit">FOSS / LIVE</Badge>
          </div>

          <div className="p-3.5 bg-theme-surface flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-0.5">
              <span className="font-semibold text-theme-text block">5. Grounded Code Assistant (4 Modes)</span>
              <span className="text-xs text-theme-text-muted leading-relaxed block">
                Supports Hosted Free AI (when enabled by server env), Bring-Your-Own API Key (stored in ephemeral <code className="font-mono text-theme-blue-text">sessionStorage</code>), Local Ollama (browser-direct at <code className="font-mono text-theme-blue-text">localhost:11434</code>), and Offline deterministic mode with strict citation verification.
              </span>
            </div>
            <Badge variant="primary" size="sm" className="shrink-0 w-fit">OPTIONAL AI</Badge>
          </div>

          <div className="p-3.5 bg-theme-surface flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
            <div className="space-y-0.5">
              <span className="font-semibold text-theme-text block">6. Bug Investigation &amp; Patch Review Handoff</span>
              <span className="text-xs text-theme-text-muted leading-relaxed block">
                Maps runtime stack traces to repository files, formulates ranked hypotheses, prepares candidate diffs and regression checks, and saves workspace snapshots locally in IndexedDB.
              </span>
            </div>
            <Badge variant="success" size="sm" className="shrink-0 w-fit">FOSS / LIVE</Badge>
          </div>
        </div>
      </Card>

      {/* AI Modes & GitHub App OAuth */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-theme-blue shrink-0" />
            <h2 className="text-xs font-semibold text-theme-text uppercase tracking-wide font-mono">
              AI Provider Modes
            </h2>
          </div>
          <ul className="space-y-2 text-xs text-theme-text-muted leading-relaxed">
            <li>
              <strong className="text-theme-text">Hosted Free AI:</strong> Optional server-managed model enabled when <code className="font-mono">ENABLE_HOSTED_AI_FREE_TIER=true</code> and <code className="font-mono">HOSTED_AI_API_KEY</code> are set (rate-limited to 3 req/hr per IP).
            </li>
            <li>
              <strong className="text-theme-text">Bring-Your-Own Key:</strong> Connect OpenAI, Groq, Gemini, or OpenRouter. Keys remain in browser <code className="font-mono">sessionStorage</code> only.
            </li>
            <li>
              <strong className="text-theme-text">Local Ollama:</strong> Zero-cost local inference via <code className="font-mono">OLLAMA_ORIGINS</code>. Recommended: 8 GB RAM for <code className="font-mono">qwen2.5-coder:1.5b</code> or 16 GB RAM for <code className="font-mono">qwen2.5-coder:7b</code>.
            </li>
            <li>
              <strong className="text-theme-text">Offline Mode:</strong> Always available deterministic AST, symbol, and keyword walkthroughs with zero external calls.
            </li>
          </ul>
          <Link href="/settings/ai" className="inline-flex items-center gap-1 text-xs font-mono text-theme-blue-text hover:underline">
            <span>Configure AI Setup</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </Card>

        <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-theme-blue shrink-0" />
            <h2 className="text-xs font-semibold text-theme-text uppercase tracking-wide font-mono">
              GitHub Access &amp; App OAuth
            </h2>
          </div>
          <ul className="space-y-2 text-xs text-theme-text-muted leading-relaxed">
            <li>
              <strong className="text-theme-text">Unauthenticated Guest:</strong> 60 requests/hour shared GitHub public quota — no account needed to explore public repositories.
            </li>
            <li>
              <strong className="text-theme-text">Signed In or PAT:</strong> Up to 5,000 requests/hour. Standard GitHub sign-in requests <code className="font-mono">read:user</code> only; private repos require a fine-grained read-only PAT in <code className="font-mono">sessionStorage</code>.
            </li>
            <li>
              <strong className="text-theme-text">GitHub App OAuth (Optional):</strong> Self-hosted deployments can enable the PKCE + CSRF-state GitHub App flow with <code className="font-mono">ENABLE_GITHUB_APP_OAUTH=true</code> (and <code className="font-mono">NEXT_PUBLIC_ENABLE_GITHUB_APP_OAUTH=true</code> for UI visibility), plus client credentials on the server.
            </li>
          </ul>
          <Link href="/settings" className="inline-flex items-center gap-1 text-xs font-mono text-theme-blue-text hover:underline">
            <span>Manage Tokens &amp; Settings</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </Card>
      </div>

      {/* Honest Limitations & Hardware Requirements */}
      <Card className="p-5 space-y-3 text-sm bg-theme-surface border-theme-border shadow-xs">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-theme-warning-text shrink-0" />
          <h2 className="text-sm font-semibold text-theme-text uppercase tracking-wide font-mono">
            Honest Limitations &amp; Operating Constraints
          </h2>
        </div>

        <ul className="list-disc list-inside space-y-2 text-xs text-theme-text-muted leading-relaxed pl-1">
          <li>
            <strong className="text-theme-text">GitHub API Limits:</strong> Unauthenticated browsing is limited to 60 requests/hour by GitHub. Signing in with GitHub or providing a Personal Access Token in Settings unlocks 5,000 requests/hour.
          </li>
          <li>
            <strong className="text-theme-text">Repository Tree Bounds:</strong> For responsive browser performance, up to 1,500 files are indexed per import. Larger repositories keep source files first and drop translations, tests and docs before source. Files over 512 KB are listed but not searched. Binary assets and build artifacts (such as <code className="font-mono">node_modules</code> and <code className="font-mono">dist</code>) are automatically excluded.
          </li>
          <li>
            <strong className="text-theme-text">Local Storage Only:</strong> Saved snapshots, drafts, and cached repository trees live locally in your browser&apos;s IndexedDB and <code className="font-mono">localStorage</code>. Clearing browser data removes them unless exported to Markdown or JSON.
          </li>
          <li>
            <strong className="text-theme-text">Local AI Hardware:</strong> If using Ollama, 8 GB RAM works for lightweight 1.5B models (<code className="font-mono">qwen2.5-coder:1.5b</code>) and 16 GB+ RAM is recommended for 7B models (<code className="font-mono">qwen2.5-coder:7b</code>). No GPU is required, and RepoPilot works fully without Ollama.
          </li>
          <li>
            <strong className="text-theme-text">Execution Security:</strong> Arbitrary third-party code execution is strictly disabled on the server. Proposed patches require human review and local execution via the provided verification commands.
          </li>
        </ul>
      </Card>
    </div>
  );
}
