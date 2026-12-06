"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  FolderUp,
  GitBranch,
  History,
  Terminal
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { clientFetch } from "@/lib/api";
import { openCookieSettingsModal } from "@/lib/cookieConsent";

export const dynamic = "force-dynamic";

const INSTANT_EXAMPLES = [
  { label: "vercel/swr", owner: "vercel", repo: "swr", href: "/explore?owner=vercel&repo=swr" },
  { label: "pallets/flask", owner: "pallets", repo: "flask", href: "/explore?owner=pallets&repo=flask" },
  { label: "gin-gonic/gin", owner: "gin-gonic", repo: "gin", href: "/explore?owner=gin-gonic&repo=gin" }
] as const;

const WORKFLOW_STAGES = [
  {
    number: "01",
    title: "Pin the exact commit",
    description:
      "Resolve a public GitHub repository to an immutable commit SHA or open a local folder directly in the browser without cloning or mutating files."
  },
  {
    number: "02",
    title: "Parse symbols locally",
    description:
      "Run Tree-sitter WASM syntax parsing for TypeScript, JavaScript, Python, and Go alongside lexical TF-IDF search inside browser IndexedDB."
  },
  {
    number: "03",
    title: "Verify every citation",
    description:
      "Check referenced file paths and line ranges against the pinned commit tree automatically so missing or fabricated paths are flagged or stripped."
  },
  {
    number: "04",
    title: "Inspect diffs and traces",
    description:
      "Jump from stack-trace frames to pinned lines of code and validate candidate unified diffs before applying changes outside RepoPilot."
  }
] as const;

const TECHNICAL_SPECS = [
  {
    label: "Execution model",
    value: "Read-only static analysis; zero server-side code execution or remote writes."
  },
  {
    label: "Parsing scope",
    value: "Tree-sitter WASM and regex symbol extraction (not a full language compiler or LSP)."
  },
  {
    label: "Offline & AI modes",
    value: "Works offline with heuristic search, or connects to local Ollama and your own API keys."
  },
  {
    label: "Data retention",
    value: "Indexed repositories and API keys remain in browser storage and can be cleared anytime."
  }
] as const;

export default function HomePage() {
  const router = useRouter();
  const repoInputRef = useRef<HTMLInputElement>(null);
  const {
    currentRepo,
    setIsImportModalOpen,
    saveRecentRepo,
    recentRepos,
    setFiles,
    setTreeTruncated,
    setRateLimit
  } = useRepository();

  const [repoUrl, setRepoUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleHeroImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoUrl.trim();
    if (!trimmed) {
      setError("Enter a public GitHub URL or owner/repo identifier.");
      repoInputRef.current?.focus();
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const res = await clientFetch("/api/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed })
      });

      const data = await res.json();

      if (res.status === 403) {
        const message = String(data?.error || "");
        if (/rate.?limit|quota/i.test(message) || data?.code === "RATE_LIMIT") {
          router.push("/forbidden?reason=rate_limit");
          return;
        }
        if (/private/i.test(message) || data?.code === "PRIVATE_REPO") {
          router.push("/forbidden?reason=private_repo");
          return;
        }
        router.push("/forbidden");
        return;
      }

      if (!res.ok) {
        throw new Error(data?.error || "Failed to import repository from GitHub.");
      }

      if (data.rateLimit) {
        setRateLimit(data.rateLimit);
      }

      saveRecentRepo(data.repository);
      setTreeTruncated(Boolean(data.treeTruncated));
      if (data.tree) {
        setFiles(data.tree);
      }
      router.push("/explore");
    } catch (err: any) {
      setError(err?.message || "An unexpected error occurred during import.");
      repoInputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  const handleFocusImport = () => {
    repoInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    repoInputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="flex-1 bg-theme-bg text-theme-text">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Hero */}
        <section className="pt-14 pb-16 sm:pt-20 sm:pb-20">
          <div className="max-w-3xl">
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-theme-text leading-[1.12]">
              Explore any codebase at an exact commit.
            </h1>

            <p className="mt-4 text-base sm:text-lg text-theme-text-muted leading-relaxed max-w-2xl">
              RepoPilot parses repository trees and syntax symbols directly in your browser—combining
              commit-pinned navigation, citation-checked Q&amp;A, and deterministic diff verification
              with zero cloud lock-in.
            </p>

            {/* Primary Repository Import Form */}
            <form onSubmit={handleHeroImport} noValidate className="mt-8 space-y-3">
              <label htmlFor="hero-repo-url" className="sr-only">
                Public GitHub repository URL or owner and repository name
              </label>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Terminal
                    aria-hidden="true"
                    className="w-4 h-4 text-theme-text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    ref={repoInputRef}
                    id="hero-repo-url"
                    name="repository"
                    type="text"
                    value={repoUrl}
                    onChange={(e) => {
                      setRepoUrl(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="https://github.com/vercel/swr or owner/repo"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="go"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? "hero-repo-error" : "hero-repo-hint"}
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-theme-surface border border-theme-border rounded-xl text-sm font-mono text-theme-text placeholder:text-theme-text-dim focus:outline-none focus:border-theme-blue focus:ring-2 focus:ring-theme-blue/20 transition-colors"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={loading}
                  icon={!loading ? <ArrowRight className="w-4 h-4" /> : undefined}
                  className="shrink-0 min-h-[46px] px-6"
                >
                  Explore Repository
                </Button>
              </div>

              {error ? (
                <p
                  id="hero-repo-error"
                  role="alert"
                  className="text-sm text-theme-danger-text bg-theme-danger-surface border border-theme-red/30 rounded-lg px-3 py-2"
                >
                  {error}
                </p>
              ) : (
                <p id="hero-repo-hint" className="sr-only">
                  Enter a public GitHub repository URL or owner/repo shorthand to index its head commit.
                </p>
              )}
            </form>

            {/* Secondary Local Import & Instant Examples */}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-theme-text-muted">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[44px] text-theme-text hover:text-theme-blue font-medium transition-colors cursor-pointer"
              >
                <FolderUp className="w-4 h-4 text-theme-text-dim" />
                Open local folder
              </button>

              <span aria-hidden="true" className="hidden sm:inline text-theme-border">
                |
              </span>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-theme-text-dim">Try:</span>
                {INSTANT_EXAMPLES.map((example) => (
                  <Link
                    key={example.label}
                    href={example.href}
                    className="inline-flex items-center min-h-[44px] font-mono text-xs sm:text-[13px] text-theme-text-muted hover:text-theme-blue underline-offset-4 hover:underline transition-colors"
                  >
                    {example.label}
                  </Link>
                ))}
                <Link
                  href="/assistant?mode=sample"
                  className="inline-flex items-center min-h-[44px] text-xs sm:text-[13px] font-medium text-theme-blue hover:underline underline-offset-4 transition-colors"
                >
                  Sample Q&amp;A
                </Link>
              </div>
            </div>

            {/* Active Workspace & Recent Repositories (shown only when user has session history) */}
            {(currentRepo || recentRepos.length > 0) && (
              <div className="mt-8 pt-6 border-t border-theme-border space-y-4">
                {currentRepo && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-theme-surface border border-theme-border px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GitBranch className="w-4 h-4 text-theme-blue shrink-0" />
                      <span className="text-sm text-theme-text-muted">Active workspace:</span>
                      <span className="font-mono text-sm font-semibold text-theme-text truncate">
                        {currentRepo.fullName}
                      </span>
                      {currentRepo.selectedRevision && (
                        <span className="font-mono text-xs text-theme-text-dim shrink-0">
                          @{currentRepo.selectedRevision.slice(0, 7)}
                        </span>
                      )}
                    </div>
                    <Link
                      href="/explore"
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-theme-blue hover:underline underline-offset-4 min-h-[44px]"
                    >
                      Continue exploring
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                )}

                {recentRepos.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                    <span className="inline-flex items-center gap-1.5 text-theme-text-dim font-medium">
                      <History className="w-3.5 h-3.5" />
                      Recent:
                    </span>
                    {recentRepos.slice(0, 4).map((repo) => (
                      <Link
                        key={`${repo.fullName}@${repo.selectedRevision || repo.defaultBranch}`}
                        href={`/explore?owner=${encodeURIComponent(repo.owner)}&repo=${encodeURIComponent(repo.repo)}`}
                        onClick={() => saveRecentRepo(repo)}
                        className="inline-flex items-center gap-1.5 min-h-[44px] font-mono text-xs sm:text-[13px] text-theme-text-muted hover:text-theme-text transition-colors"
                      >
                        <span>{repo.fullName}</span>
                        {repo.selectedRevision && (
                          <span className="text-theme-text-dim">
                            ({repo.selectedRevision.slice(0, 7)})
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* How RepoPilot Works */}
        <section className="py-14 sm:py-16 border-t border-theme-border">
          <div className="max-w-2xl mb-10">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-theme-text">
              How RepoPilot works
            </h2>
            <p className="mt-2 text-sm sm:text-[15px] text-theme-text-muted leading-relaxed">
              Four focused steps from any public repository or local directory to grounded answers and
              verified code navigation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 sm:gap-10">
            {WORKFLOW_STAGES.map((stage) => (
              <div key={stage.number} className="space-y-2.5">
                <div className="font-mono text-xs font-semibold text-theme-blue">
                  {stage.number}
                </div>
                <h3 className="text-base font-semibold text-theme-text tracking-tight">
                  {stage.title}
                </h3>
                <p className="text-sm text-theme-text-muted leading-relaxed">
                  {stage.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Scope & Privacy Guarantees */}
        <section className="py-14 sm:py-16 border-t border-theme-border">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div className="lg:col-span-5 space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-theme-text">
                Built for transparent inspection
              </h2>
              <p className="text-sm sm:text-[15px] text-theme-text-muted leading-relaxed">
                RepoPilot is honest about what static browser-side analysis can and cannot prove. It
                never executes repository scripts or runs a full compiler, and every AI response is
                cross-checked against the indexed commit tree.
              </p>
              <div className="pt-2">
                <Link
                  href="/docs"
                  className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-theme-blue hover:underline underline-offset-4"
                >
                  Read architecture documentation
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            <dl className="lg:col-span-7 divide-y divide-theme-border border-y border-theme-border">
              {TECHNICAL_SPECS.map((spec) => (
                <div
                  key={spec.label}
                  className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-4"
                >
                  <dt className="text-sm font-semibold text-theme-text">{spec.label}</dt>
                  <dd className="sm:col-span-2 text-sm text-theme-text-muted leading-relaxed">
                    {spec.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* System Benchmarks */}
        <section className="py-14 sm:py-16 border-t border-theme-border">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <h2
                id="benchmarks-heading"
                className="text-xl sm:text-2xl font-bold tracking-tight text-theme-text"
              >
                System Benchmarks
              </h2>
              <p className="mt-1.5 text-sm text-theme-text-muted">
                Measured locally on real repositories and deterministic unified diff fixtures.
              </p>
            </div>
            <a
              href="https://github.com/Mohit-Rocky-25/RepoPilot/actions"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 min-h-[44px] text-sm font-medium text-theme-blue hover:underline underline-offset-4 shrink-0"
            >
              View CI Test Suite
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="benchmarks-heading"
            className="overflow-x-auto rounded-xl border border-theme-border bg-theme-surface focus:outline-none focus:ring-2 focus:ring-theme-blue/40"
          >
            <table className="w-full min-w-[600px] text-left border-collapse">
              <caption className="sr-only">
                Measured Tree-sitter WASM parsing throughput and deterministic unified diff verifier accuracy
              </caption>
              <thead>
                <tr className="border-b border-theme-border bg-theme-surface-alt/60 text-xs font-semibold uppercase tracking-wider text-theme-text-dim">
                  <th scope="col" className="px-4 py-3.5">
                    Component
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Measured Throughput / Accuracy
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Scope
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-sm">
                <tr>
                  <td className="px-4 py-3.5 font-medium text-theme-text">
                    Tree-sitter WASM (pallets/flask)
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs sm:text-[13px] text-theme-green">
                    19.57 ms · 153.29 files/sec
                  </td>
                  <td className="px-4 py-3.5 text-theme-text-muted">
                    12 AST symbols (3 core Python files)
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3.5 font-medium text-theme-text">
                    Tree-sitter WASM (vercel/swr)
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs sm:text-[13px] text-theme-green">
                    18.70 ms · 160.43 files/sec
                  </td>
                  <td className="px-4 py-3.5 text-theme-text-muted">
                    7 AST symbols (3 core TypeScript files)
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3.5 font-medium text-theme-text">
                    Deterministic Unified Diff Verifier
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs sm:text-[13px] text-theme-blue">
                    100% accuracy (4/4 fixtures)
                  </td>
                  <td className="px-4 py-3.5 text-theme-text-muted">
                    Clean, fuzzy, mismatch &amp; invalid diff fixtures
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="py-14 sm:py-16 border-t border-theme-border">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-theme-text">
                Ready to inspect a codebase?
              </h2>
              <p className="mt-1.5 text-sm sm:text-[15px] text-theme-text-muted">
                Paste a public repository URL or open a local folder to begin.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={handleFocusImport}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Import Repository
              </Button>
              <Link href="/assistant?mode=sample">
                <Button type="button" variant="outline" size="md">
                  Open Sample Q&amp;A
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-theme-border bg-theme-surface/50">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-theme-text-muted">
          <div className="flex items-center gap-2.5">
            <RepoPilotLogo size={18} variant="mark" />
            <span className="font-semibold text-theme-text">RepoPilot</span>
            <span aria-hidden="true" className="text-theme-border">
              ·
            </span>
            <span>MIT Open Source</span>
          </div>

          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link
              href="/docs"
              className="inline-flex items-center min-h-[44px] hover:text-theme-text transition-colors"
            >
              Documentation
            </Link>
            <a
              href="https://github.com/Mohit-Rocky-25/RepoPilot"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center min-h-[44px] hover:text-theme-text transition-colors"
            >
              GitHub
            </a>
            <button
              type="button"
              onClick={openCookieSettingsModal}
              className="inline-flex items-center min-h-[44px] hover:text-theme-text transition-colors cursor-pointer"
            >
              Cookie Settings
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
