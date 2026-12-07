"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FolderTree,
  Bot,
  Bug,
  GitPullRequest,
  Github,
  ArrowRight,
  ShieldCheck,
  Activity,
  Lock,
  Sparkles,
  Check,
  AlertCircle,
  ExternalLink,
  Clock,
  Layers
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { AccentCard } from "@/components/ui/signature";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { clientFetch } from "@/lib/api";
import { openCookieSettingsModal } from "@/lib/cookieConsent";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const router = useRouter();
  const { currentRepo, setIsImportModalOpen, saveRecentRepo, recentRepos } = useRepository();
  const [repoUrl, setRepoUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleHeroImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) return;

    setError(null);
    setLoading(true);

    try {
      const res = await clientFetch("/api/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: repoUrl.trim() })
      });

      const data = await res.json();
      if (res.status === 403) {
        if (data.code === "RATE_LIMIT") {
          router.push("/forbidden?reason=rate_limit");
          return;
        }
        if (data.code === "PRIVATE_REPO") {
          router.push("/forbidden?reason=private_repo");
          return;
        }
      }
      if (!res.ok) throw new Error(data.error || "Failed to import repository");

      saveRecentRepo(data.repository);
      router.push("/explore");
    } catch (err: any) {
      setError(err.message || "Failed to import repository");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-theme-bg text-theme-text font-sans antialiased selection:bg-theme-blue/20">
      {/* SECTION 1: HERO */}
      <section className="relative px-6 lg:px-12 pt-12 pb-20 md:pt-16 md:pb-24 overflow-hidden">
        {/* Subtle radial glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[360px] bg-theme-blue/5 blur-[120px] pointer-events-none rounded-full" />

        <div className="max-w-5xl mx-auto text-center space-y-6 relative z-10">
          {/* Clean Product Badge */}
          <div className="flex items-center justify-center">
            <div className="inline-flex flex-wrap items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-theme-surface border border-theme-border text-theme-text text-[13px] font-sans shadow-xs">
              <RepoPilotLogo size={16} variant="mark" withGlow />
              <span className="font-bold text-theme-text">RepoPilot v1.1</span>
              <span className="text-theme-border">·</span>
              <span className="font-medium text-theme-text-muted">
                Codebase Explorer, Architecture Maps &amp; Stack-Trace Debugger
              </span>
            </div>
          </div>

          {/* Editorial Headline */}
          <h1 className="text-4xl sm:text-5xl md:text-[56px] font-bold tracking-tight text-theme-text leading-[1.12] max-w-3xl mx-auto">
            See how any codebase works.
            <br />
            <span className="text-theme-blue">Map architecture &amp; debug with real code.</span>
          </h1>

          {/* Clear Value Proposition */}
          <p className="text-base sm:text-lg text-theme-text-muted max-w-2xl mx-auto leading-relaxed font-normal">
            Stop reading unfamiliar repositories file by file. Paste any GitHub URL or open a local folder to generate 2D/3D and Mermaid architecture maps, search Tree-sitter AST symbols, and trace stack traces to commit-verified fixes—offline, with local Ollama, or BYO API keys.
          </p>

          {/* Hero Repository Input Form */}
          <div className="pt-4 max-w-xl mx-auto w-full">
            <form
              onSubmit={handleHeroImport}
              className="flex flex-col sm:flex-row gap-2 p-1.5 bg-theme-surface border border-theme-border rounded-xl shadow-card focus-within:border-theme-blue focus-within:ring-2 focus-within:ring-theme-blue/20 transition-all"
            >
              <div className="flex-1 flex items-center px-3 gap-2">
                <Github className="w-4 h-4 text-theme-text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="https://github.com/owner/repository"
                  value={repoUrl}
                  onChange={(e) => {
                    setRepoUrl(e.target.value);
                    setError(null);
                  }}
                  disabled={loading}
                  className="w-full bg-transparent text-base sm:text-sm text-theme-text placeholder:text-theme-text-muted font-mono focus:outline-none min-h-[44px] sm:min-h-0"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 sm:py-2.5 rounded-lg bg-theme-blue text-white text-sm sm:text-xs font-semibold hover:bg-theme-blue-hover transition-all disabled:opacity-60 shrink-0 shadow-xs cursor-pointer min-h-[44px]"
              >
                {loading ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Opening Repo...</span>
                  </>
                ) : (
                  <>
                    <span>Begin Exploration</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>

            {/* Local Folder Option Directly Below */}
            <div className="pt-2.5 text-center">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-xs font-mono text-theme-text-muted hover:text-theme-text transition-all shadow-xs cursor-pointer min-h-[44px]"
              >
                <FolderTree className="w-4 h-4 text-theme-blue" />
                <span>Or open a local folder on this device</span>
              </button>
            </div>

            {error && (
              <p className="text-xs text-theme-danger font-mono mt-2 flex items-center justify-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>{error}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-mono text-theme-text-muted pt-3">
              <span className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-theme-green" /> Commit-SHA Pinning &amp; Local Folders
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-theme-green" /> Read-Only Static Analysis
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-theme-green" /> 5,000 req/hr with GitHub OAuth
              </span>
            </div>

            {/* One-Click Live & Sample Repo Buttons Above the Fold */}
            <div className="pt-4 flex flex-wrap items-center justify-center gap-2.5 text-xs font-sans">
              <span className="text-theme-text-muted font-medium">Try an example:</span>
              {[
                { label: "vercel/swr", owner: "vercel", repo: "swr" },
                { label: "pallets/flask", owner: "pallets", repo: "flask" },
                { label: "gin-gonic/gin", owner: "gin-gonic", repo: "gin" }
              ].map((ex) => (
                <Link
                  key={ex.label}
                  href={`/explore?owner=${ex.owner}&repo=${ex.repo}`}
                  className="px-3.5 py-1.5 rounded-full bg-theme-surface hover:bg-theme-surface-alt border border-theme-border hover:border-theme-blue text-theme-text font-semibold transition-all shadow-xs inline-flex items-center gap-1.5"
                >
                  <Github className="w-3.5 h-3.5 text-theme-blue" />
                  <span>{ex.label}</span>
                </Link>
              ))}
              <Link
                href="/assistant?mode=sample"
                className="px-3.5 py-1.5 rounded-full bg-theme-blue-surface hover:bg-theme-blue/15 border border-theme-blue/30 text-theme-blue font-semibold transition-all shadow-xs inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Sample Q&amp;A</span>
              </Link>
            </div>

            {/* Clear 3-Step Pathway Strip */}
            <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              <div className="p-3 rounded-xl bg-theme-surface border border-theme-border shadow-xs">
                <div className="text-[11px] font-mono text-theme-blue font-semibold">1. INGEST REPO</div>
                <div className="text-xs font-semibold text-theme-text mt-0.5">Pin GitHub URL or folder</div>
                <div className="text-[11px] text-theme-text-muted mt-0.5">Locks one commit SHA directly in-browser.</div>
              </div>
              <div className="p-3 rounded-xl bg-theme-surface border border-theme-border shadow-xs">
                <div className="text-[11px] font-mono text-theme-green font-semibold">2. MAP &amp; SEARCH</div>
                <div className="text-xs font-semibold text-theme-text mt-0.5">Inspect AST &amp; 2D/3D graphs</div>
                <div className="text-[11px] text-theme-text-muted mt-0.5">Browse modules, symbols, and ranked matches.</div>
              </div>
              <div className="p-3 rounded-xl bg-theme-surface border border-theme-border shadow-xs">
                <div className="text-[11px] font-mono text-theme-warning-text font-semibold">3. AI &amp; DEBUG</div>
                <div className="text-xs font-semibold text-theme-text mt-0.5">Query code &amp; trace crashes</div>
                <div className="text-[11px] text-theme-text-muted mt-0.5">Use Ollama, BYO API keys, or offline search.</div>
              </div>
            </div>
          </div>

          {/* Active Repo Banner if already loaded */}
          {currentRepo && (
            <div className="pt-2 max-w-xl mx-auto">
              <div className="p-3 bg-theme-surface border border-theme-border rounded-xl shadow-xs flex items-center justify-between gap-3 text-left">
                <div className="truncate">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-theme-green" />
                    <span className="text-xs font-mono font-semibold text-theme-text truncate">
                      {currentRepo.fullName}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-theme-text-muted">
                    Commit: {currentRepo.selectedRevision ? currentRepo.selectedRevision.slice(0, 7) : "HEAD"}
                  </span>
                </div>
                <Link href="/explore">
                  <Button variant="secondary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />}>
                    Open Workspace
                  </Button>
                </Link>
              </div>
            </div>
          )}

          {/* Recently Loaded Repositories (Stored Locally) */}
          {recentRepos && recentRepos.length > 0 && (
            <div className="pt-4 max-w-2xl mx-auto text-left">
              <div className="flex items-center justify-between pb-2 border-b border-theme-border">
                <span className="text-xs font-mono text-theme-text-muted flex items-center gap-1.5 uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5 text-theme-blue" />
                  <span>Recent Repositories</span>
                </span>
                <span className="text-[11px] font-mono text-theme-text-muted">
                  Saved in your browser
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3">
                {recentRepos.slice(0, 4).map((repo) => (
                  <Link
                    key={repo.fullName}
                    href={repo.isLocal ? "/explore" : `/explore?owner=${repo.owner}&repo=${repo.repo}${repo.selectedRevision ? `&sha=${repo.selectedRevision}` : ""}`}
                    className="p-3 bg-theme-surface hover:bg-theme-surface-alt border border-theme-border rounded-xl shadow-xs flex items-center justify-between gap-2 group transition-all"
                  >
                    <div className="truncate">
                      <div className="flex items-center gap-1.5">
                        <Github className="w-3.5 h-3.5 text-theme-text-muted shrink-0" />
                        <span className="text-xs font-mono font-semibold text-theme-text group-hover:text-theme-blue truncate">
                          {repo.fullName}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-theme-text-muted block truncate mt-0.5">
                        {repo.description || "Public repository"}
                      </span>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue shrink-0 group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Architecture Pipeline Graphic */}
          <div className="pt-8 max-w-4xl mx-auto">
            <div className="p-6 md:p-8 bg-theme-surface border border-theme-border rounded-2xl shadow-card text-left relative overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-6 border-b border-theme-border">
                <div>
                  <span className="text-xs font-mono uppercase tracking-wider text-theme-text-muted block">
                    System Architecture Overview
                  </span>
                  <h2 className="text-base font-semibold text-theme-text font-mono mt-0.5">
                    Ingestion, AST Indexing &amp; Grounded Analysis Pipeline
                  </h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-theme-surface-alt border border-theme-border text-xs font-sans font-semibold text-theme-text-muted">
                  Read-Only Static Analysis
                </span>
              </div>

              {/* Architecture Workflow Graphic with 4-Color Accents */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-6">
                <AccentCard accent="blue" className="p-4 space-y-2">
                  <div className="w-7 h-7 rounded-md bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-blue font-mono text-xs font-bold">
                    01
                  </div>
                  <h3 className="text-xs font-semibold font-mono text-theme-text">
                    Auth &amp; Commit Pinning
                  </h3>
                  <p className="text-[11px] text-theme-text-muted leading-relaxed">
                    Resolves repositories to an exact Git commit SHA with 5,000 req/hr GitHub OAuth &amp; ETag caching so line links never drift.
                  </p>
                </AccentCard>

                <AccentCard accent="red" className="p-4 space-y-2">
                  <div className="w-7 h-7 rounded-md bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-red font-mono text-xs font-bold">
                    02
                  </div>
                  <h3 className="text-xs font-semibold font-mono text-theme-text">
                    Security &amp; Safe Fetching
                  </h3>
                  <p className="text-[11px] text-theme-text-muted leading-relaxed">
                    Applies SSRF URL checks, archive size limits (25MB / 1,500 files), SVG XSS sanitization, and zero execution of repo scripts.
                  </p>
                </AccentCard>

                <AccentCard accent="yellow" className="p-4 space-y-2">
                  <div className="w-7 h-7 rounded-md bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-warning-text font-mono text-xs font-bold">
                    03
                  </div>
                  <h3 className="text-xs font-semibold font-mono text-theme-text">
                    Tree-sitter WASM + Search
                  </h3>
                  <p className="text-[11px] text-theme-text-muted leading-relaxed">
                    Extracts functions, classes, and imports using in-browser Tree-sitter WASM with fast lexical and symbol ranking.
                  </p>
                </AccentCard>

                <AccentCard accent="green" className="p-4 space-y-2">
                  <div className="w-7 h-7 rounded-md bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-green font-mono text-xs font-bold">
                    04
                  </div>
                  <h3 className="text-xs font-semibold font-mono text-theme-text">
                    Grounded Q&amp;A &amp; Diffs
                  </h3>
                  <p className="text-[11px] text-theme-text-muted leading-relaxed">
                    Checks every cited file path against the pinned commit tree and validates unified diff patches in memory before review.
                  </p>
                </AccentCard>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: THE PROBLEM */}
      <section id="problem" className="px-6 lg:px-12 py-16 bg-theme-surface-alt border-y border-theme-border">
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
              Why We Built This
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
              Reading a new codebase takes too long.
            </h2>
            <p className="text-sm text-theme-text-muted leading-relaxed">
              Whether you are a student joining open source or a developer debugging an unfamiliar app, finding where things live should not take hours:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <AccentCard index={0} className="p-6 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-blue">
                <FolderTree className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-theme-text font-mono">
                Hard to find where things start
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Big repos have hundreds of folders. RepoPilot points straight to the main app files, configs, and entry points.
              </p>
            </AccentCard>

            <AccentCard index={1} className="p-6 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-red">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-theme-text font-mono">
                Unclear how files connect
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Instead of clicking through 20 tabs to trace imports, see a clean visual map of every module and link.
              </p>
            </AccentCard>

            <AccentCard index={2} className="p-6 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-warning-text">
                <Bug className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-theme-text font-mono">
                Confusing error stack traces
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Paste a crash log to skip noisy library lines and jump straight to the project code line that broke.
              </p>
            </AccentCard>

            <AccentCard index={3} className="p-6 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-green">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-theme-text font-mono">
                Where do tests go?
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Quickly spot if a repo uses Vitest, Jest, PyTest, or Go tests so you know where to add your test.
              </p>
            </AccentCard>

            <AccentCard index={0} className="p-6 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-blue">
                <GitPullRequest className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-theme-text font-mono">
                Slow first contributions
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                New contributors spend days reading docs just to understand the project layout. Skip straight to coding.
              </p>
            </AccentCard>

            <AccentCard index={1} className="p-6 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-red">
                <Bot className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-theme-text font-mono">
                AI tools that guess file names
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Normal chatbots sometimes invent fake files. RepoPilot checks every file link against real repository code.
              </p>
            </AccentCard>
          </div>
        </div>
      </section>

      {/* SECTION 3: HOW IT WORKS (CLEAN 4 STEPS) */}
      <section id="how-it-works" className="px-6 lg:px-12 py-16 bg-theme-bg">
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
              How It Works
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
              Real code facts first. Optional AI second.
            </h2>
            <p className="text-sm text-theme-text-muted leading-relaxed">
              Every tool works directly on real source files without needing a paid AI plan—and if you connect AI, every answer stays grounded in verified lines.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                step: "01",
                title: "Ingest & Pin Commit",
                desc: "Paste any public GitHub URL to resolve its exact commit SHA, or open a local folder via browser IndexedDB."
              },
              {
                step: "02",
                title: "Extract AST & Maps",
                desc: "Parse symbols with Tree-sitter WASM and turn repo manifests into 2D/3D module dependency graphs."
              },
              {
                step: "03",
                title: "Ask With Real Citations",
                desc: "Use offline search, local Ollama, or Bring Your Own API Key (BYO) with every file citation verified."
              },
              {
                step: "04",
                title: "Trace & Verify Diffs",
                desc: "Map runtime stack traces to exact source lines and inspect candidate unified diffs safely for review."
              }
            ].map((st, i) => (
              <AccentCard key={st.step} index={i} className="p-5 space-y-2">
                <div className="text-xs font-mono font-bold text-theme-blue">STEP {st.step}</div>
                <h3 className="text-sm font-semibold text-theme-text font-mono">{st.title}</h3>
                <p className="text-xs text-theme-text-muted leading-relaxed">{st.desc}</p>
              </AccentCard>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 4: WHAT YOU CAN DO (CAPABILITIES) */}
      <section id="capabilities" className="px-6 lg:px-12 py-16 bg-theme-surface-alt border-y border-theme-border">
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
              Inside RepoPilot
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
              Everything you need to explore a repo fast.
            </h2>
            <p className="text-sm text-theme-text-muted leading-relaxed">
              Built for real engineering workflows—no cloning, no heavy IDE indexing, and clear limits upfront:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <AccentCard index={0} className="p-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-theme-text uppercase">
                  1. Commit-Pinned Import &amp; Auth Quota
                </span>
                <Badge variant="success" size="sm">Implemented</Badge>
              </div>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Imports public GitHub repos pinned to a commit SHA (up to 5,000 req/hr with Auth.js GitHub OAuth) or private local directories via browser IndexedDB—bounded at 25MB / 1,500 files for speed.
              </p>
            </AccentCard>

            <AccentCard index={1} className="p-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-theme-text uppercase">
                  2. Tree-sitter WASM AST Extraction
                </span>
                <Badge variant="success" size="sm">Implemented</Badge>
              </div>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Runs Tree-sitter WebAssembly AST parsing right in your browser for TypeScript, JavaScript, and Python, with fast lexical/regex symbol extraction for Go, Rust, and Java.
              </p>
            </AccentCard>

            <AccentCard index={2} className="p-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-theme-text uppercase">
                  3. Deterministic Symbol &amp; Code Search
                </span>
                <Badge variant="success" size="sm">Implemented</Badge>
              </div>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Ranks exact symbol definitions, camelCase identifiers (such as <code className="text-theme-text">useSWR</code>), file paths, and cached source lines offline with language filters.
              </p>
            </AccentCard>

            <AccentCard index={3} className="p-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-theme-text uppercase">
                  4. 2D &amp; 3D Architecture Maps
                </span>
                <Badge variant="success" size="sm">Implemented</Badge>
              </div>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Analyzes manifests (<code className="text-theme-text">package.json</code>, <code className="text-theme-text">pyproject.toml</code>, <code className="text-theme-text">go.mod</code>) to detect frameworks, entry points, and module dependency graphs.
              </p>
            </AccentCard>

            <AccentCard index={0} className="p-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-theme-text uppercase">
                  5. Local Ollama &amp; BYO API Keys Q&amp;A
                </span>
                <Badge variant="cyan" size="sm">Optional AI</Badge>
              </div>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Works offline with heuristic search, or connect local Ollama or Bring Your Own API Key (OpenAI, Groq, OpenRouter). Every file citation is checked against the commit tree.
              </p>
            </AccentCard>

            <AccentCard index={1} className="p-6 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-theme-text uppercase">
                  6. Stack Trace &amp; Unified Diff Verifier
                </span>
                <Badge variant="success" size="sm">Implemented</Badge>
              </div>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Parses Node/V8 and Python stack traces, filters vendor frames, ranks bug hypotheses, and verifies candidate unified diffs in memory—never mutating your files.
              </p>
            </AccentCard>
          </div>
        </div>
      </section>

      {/* SECTION 5: ZERO-BUDGET AND PRIVACY MODEL */}
      <section id="zero-budget" className="px-6 lg:px-12 py-16 bg-theme-bg">
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
              Free &amp; Private By Design
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
              No credit card. No cloud lock-in.
            </h2>
            <p className="text-sm text-theme-text-muted leading-relaxed">
              Built for students, solo builders, and open-source contributors who want clean tools without paying monthly AI subscriptions:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <AccentCard accent="green" className="p-6 space-y-3">
              <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-green">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold text-theme-text font-mono">
                Zero-Cost Deterministic Core
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                File trees, Tree-sitter AST symbols, 2D/3D dependency maps, and code search run in your browser with $0 mandatory API costs.
              </p>
            </AccentCard>

            <AccentCard accent="blue" className="p-6 space-y-3">
              <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-blue">
                <Activity className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold text-theme-text font-mono">
                Local Ollama or Bring Your Own Keys
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                Run open models like <code className="text-theme-text">qwen2.5-coder:1.5b</code> via Ollama on your machine, or bring your own OpenAI-compatible API key isolated inside your browser session.
              </p>
            </AccentCard>

            <AccentCard accent="yellow" className="p-6 space-y-3">
              <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-warning-text">
                <Lock className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold text-theme-text font-mono">
                Stateless Auth &amp; Privacy Controls
              </h3>
              <p className="text-xs text-theme-text-muted leading-relaxed">
                GitHub and Google sign-in use encrypted HTTP-only JWT cookies with zero user databases, and optional IndexedDB caching respects Cookie Settings.
              </p>
            </AccentCard>
          </div>
        </div>
      </section>

      {/* SECTION 5.5: SYSTEM BENCHMARKS */}
      <section className="px-6 lg:px-12 py-14 bg-theme-bg border-t border-theme-border">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <span className="text-xs font-sans font-bold uppercase tracking-wider text-theme-blue">
                Real Measured Speed
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-theme-text mt-1">
                System Benchmarks
              </h2>
            </div>
            <a
              href="https://github.com/Mohit-Rocky-25/RepoPilot/actions"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-theme-blue hover:underline shrink-0"
            >
              <span>View CI Test Suite</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-theme-border bg-theme-surface shadow-xs">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-theme-surface-alt border-b border-theme-border text-theme-text-muted uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-semibold">Component</th>
                  <th className="px-4 py-3 font-semibold">Measured Speed / Accuracy</th>
                  <th className="px-4 py-3 font-semibold">Tested Sample</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-theme-text">
                <tr>
                  <td className="px-4 py-3 font-semibold">Tree-sitter WASM (pallets/flask)</td>
                  <td className="px-4 py-3 font-mono">19.57 ms · 153.29 files/sec</td>
                  <td className="px-4 py-3 text-theme-text-muted">12 AST symbols (3 core Python files)</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold">Tree-sitter WASM (vercel/swr)</td>
                  <td className="px-4 py-3 font-mono">18.70 ms · 160.43 files/sec</td>
                  <td className="px-4 py-3 text-theme-text-muted">7 AST symbols (3 core TypeScript files)</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold">Deterministic Unified Diff Verifier</td>
                  <td className="px-4 py-3 font-mono">100% accuracy (4/4 fixtures)</td>
                  <td className="px-4 py-3 text-theme-text-muted">Clean, fuzzy, mismatch &amp; invalid diff fixtures</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SECTION 6: FINAL CALL TO ACTION */}
      <section className="px-6 lg:px-12 py-20 bg-theme-surface-alt border-t border-theme-border text-center relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[300px] bg-theme-blue/5 blur-[100px] pointer-events-none rounded-full" />

        <div className="max-w-4xl mx-auto space-y-6 relative z-10">
          <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
            Ready to try it?
          </span>

          <h2 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-theme-text leading-tight">
            Stop guessing unfamiliar code.
            <br />
            Start with real proof.
          </h2>

          <p className="text-sm sm:text-base text-theme-text-muted max-w-xl mx-auto leading-relaxed">
            Open any public GitHub repository or local folder, see how the project fits together, and trace bugs with zero setup.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
            <button
              onClick={() => setIsImportModalOpen(true)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-theme-blue text-white text-sm font-semibold hover:bg-theme-blue-hover shadow-xs transition-all active:scale-[0.98] cursor-pointer"
            >
              <span>Import Public Repository</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <Link
              href="/docs"
              aria-label="Read Documentation"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-sm font-semibold text-theme-text shadow-xs transition-all"
            >
              Read Documentation
            </Link>

            <a
              href="https://github.com/Mohit-Rocky-25/RepoPilot"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-theme-border bg-theme-surface text-xs font-mono font-medium text-theme-text hover:bg-theme-surface-alt transition-all shadow-xs"
            >
              <Github className="w-4 h-4" />
              <span>Inspect on GitHub</span>
            </a>
          </div>

          <footer className="pt-12 text-xs font-mono text-theme-text-muted flex flex-wrap items-center justify-center gap-6 border-t border-theme-border">
            <Link
              href="/docs"
              aria-label="Documentation"
              className="text-theme-blue hover:underline font-medium"
            >
              Documentation
            </Link>
            <span>·</span>
            <span>MIT License</span>
            <span>·</span>
            <span>Free Offline Core</span>
            <span>·</span>
            <span>Real Line Citations</span>
            <span>·</span>
            <button
              type="button"
              onClick={openCookieSettingsModal}
              className="text-theme-blue hover:underline font-medium cursor-pointer"
            >
              Cookie Settings
            </button>
            <span>·</span>
            <span>Open-Source Project · Not affiliated with GitHub, Inc.</span>
          </footer>
        </div>
      </section>
    </div>
  );
}
