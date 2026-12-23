"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Github, ArrowRight, AlertCircle, FolderTree, Clock } from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { clientFetch } from "@/lib/api";
import { parseIssueUrl, parsePullUrl } from "@/lib/issueUrl";
import { openCookieSettingsModal } from "@/lib/cookieConsent";
import { APP_VERSION_LABEL } from "@/lib/version";
import { LandingMotionRoot, MotionSectionReveal } from "@/components/landing/MotionPrimitives";
import { InteractivePipelinePreview } from "@/components/landing/InteractivePipelinePreview";
import {
  SpecStrip,
  FeatureShowcases,
  BenchmarksAndLimitsSection
} from "@/components/landing/InteractiveLandingSections";

export const dynamic = "force-dynamic";

const EXAMPLE_REPOS = [
  { label: "vercel/swr", owner: "vercel", repo: "swr" },
  { label: "pallets/flask", owner: "pallets", repo: "flask" },
  { label: "gin-gonic/gin", owner: "gin-gonic", repo: "gin" }
];

export default function HomePage() {
  const router = useRouter();
  const { currentRepo, setIsImportModalOpen, saveRecentRepo, setFiles, recentRepos } =
    useRepository();
  const [repoUrl, setRepoUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleHeroImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) return;

    const issue = parseIssueUrl(repoUrl);
    if (issue) {
      router.push(`/issues?issue=${encodeURIComponent(`${issue.owner}/${issue.repo}#${issue.number}`)}`);
      return;
    }

    const pull = parsePullUrl(repoUrl);
    if (pull) {
      router.push(`/pulls?pull=${encodeURIComponent(`${pull.owner}/${pull.repo}#${pull.number}`)}`);
      return;
    }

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
      if (res.status === 429) {
        const wait = Number(data.retryAfter) || Number(res.headers.get("Retry-After")) || 20;
        throw new Error(`Import rate limit hit. Wait ${wait}s and retry, or open a local folder.`);
      }
      if (!res.ok) throw new Error(data.error || "Failed to import repository");

      saveRecentRepo(data.repository);
      if (Array.isArray(data.tree) && data.tree.length > 0) {
        setFiles(data.tree);
      }
      router.push("/explore");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to import repository");
    } finally {
      setLoading(false);
    }
  };

  const resumeRepo = currentRepo || (recentRepos.length > 0 ? recentRepos[0] : null);

  return (
    <LandingMotionRoot>
      <div className="bg-theme-bg text-theme-text font-sans antialiased">
        {/* SECTION 1: ASYMMETRIC SPLIT HERO */}
        <section className="py-10 sm:py-14 lg:py-16">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* Left Column: Strictly Left-Aligned Editorial Workbench Intro */}
            <div className="lg:col-span-5 space-y-5 text-left">
              <p className="inline-flex items-center gap-2 text-xs font-medium text-theme-text-muted">
                <span className="w-2 h-2 rounded-full bg-theme-teal shrink-0" aria-hidden="true" />
                <span>Open-Source · MIT · Read-Only Analysis</span>
              </p>

              <h1 className="font-serif text-[clamp(2.25rem,4.1vw,3.5rem)] leading-[1.06] tracking-[-0.03em] font-medium text-theme-text">
                Understand any codebase from real source lines.
              </h1>

              <p className="text-[15.5px] leading-relaxed text-theme-text-secondary max-w-[46ch]">
                Open a GitHub repository or a local folder. Search every file and symbol, see what
                imports what, or paste an issue and get the files to look at. No cloning, no account,
                no API key.
              </p>

              <form onSubmit={handleHeroImport} className="space-y-2.5 pt-1">
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="hero-repo-url" className="sr-only">
                    GitHub repository URL
                  </label>
                  <div className="flex-1 flex items-center gap-2 px-3 rounded-lg bg-theme-surface border border-theme-border focus-within:border-theme-blue focus-within:ring-2 focus-within:ring-theme-blue/25 transition-colors min-h-[44px]">
                    <Github className="w-4 h-4 text-theme-text-muted shrink-0" />
                    <input
                      id="hero-repo-url"
                      type="text"
                      placeholder="github.com/owner/repo, or an issue link"
                      value={repoUrl}
                      onChange={(e) => {
                        setRepoUrl(e.target.value);
                        setError(null);
                      }}
                      disabled={loading}
                      className="w-full bg-transparent text-base sm:text-sm text-theme-text placeholder:text-theme-text-muted font-mono focus:outline-none min-h-[42px]"
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isLoading={loading}
                    icon={!loading ? <ArrowRight className="w-4 h-4" /> : undefined}
                    className="whitespace-nowrap shrink-0 sm:h-11"
                  >
                    {loading ? "Opening..." : "Begin Exploration"}
                  </Button>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="text-xs text-theme-danger-text font-medium flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{error}</span>
                  </p>
                )}
              </form>

              {/* Single Quiet Text Action Line */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-theme-text-muted">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 font-medium text-theme-teal-text hover:underline cursor-pointer"
                >
                  <FolderTree className="w-3.5 h-3.5 shrink-0" />
                  <span>Open a local folder</span>
                </button>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span>Try:</span>
                  {EXAMPLE_REPOS.map((ex) => (
                    <Link
                      key={ex.label}
                      href={`/explore?owner=${ex.owner}&repo=${ex.repo}`}
                      className="inline-flex items-center min-h-[36px] sm:min-h-0 font-mono font-medium text-theme-text px-2 py-0.5 rounded-md bg-theme-surface border border-theme-border hover:border-theme-blue hover:text-theme-blue-text transition-colors"
                    >
                      {ex.label}
                    </Link>
                  ))}
                </span>
              </div>

              {/* Compact Resume Row */}
              {resumeRepo && (
                <div className="pt-3 border-t border-theme-border flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-theme-text-muted font-medium">
                    <Clock className="w-3.5 h-3.5 text-theme-blue-text shrink-0" />
                    Resume:
                  </span>
                  <Link
                    href={
                      resumeRepo.isLocal
                        ? "/explore"
                        : `/explore?owner=${resumeRepo.owner}&repo=${resumeRepo.repo}${
                            resumeRepo.selectedRevision ? `&sha=${resumeRepo.selectedRevision}` : ""
                          }`
                    }
                    className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 font-mono font-semibold text-theme-text hover:text-theme-blue-text hover:underline"
                  >
                    <span>{resumeRepo.fullName}</span>
                    {resumeRepo.selectedRevision && (
                      <span className="text-theme-text-muted font-normal tabular-nums">
                        @{resumeRepo.selectedRevision.slice(0, 7)}
                      </span>
                    )}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>

            {/* Right Column: Real Interactive 3-Tab Workbench Frame */}
            <div className="lg:col-span-7 min-w-0">
              <InteractivePipelinePreview />
            </div>
          </div>
        </section>

        {/* SECTION 2: QUIET HAIRLINE SPECIFICATION STRIP */}
        <SpecStrip />

        {/* SECTION 3: 3 ALTERNATING ASYMMETRIC FEATURE SHOWCASES */}
        <FeatureShowcases />

        {/* SECTION 4: BENCHMARKS & HONEST LIMITS */}
        <BenchmarksAndLimitsSection />

        {/* SECTION 5: LEFT-ALIGNED FINAL ACTION BAND */}
        <section className="py-14 lg:py-16 border-t border-theme-border bg-theme-surface">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10">
            <MotionSectionReveal className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-1.5">
                <h2 className="font-serif text-3xl sm:text-[2.2rem] font-medium tracking-[-0.025em] text-theme-text">
                  Inspect a repository in seconds.
                </h2>
                <p className="text-sm text-theme-text-muted">
                  Zero setup. Works offline. MIT licensed.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  icon={<ArrowRight className="w-4 h-4" />}
                  onClick={() => setIsImportModalOpen(true)}
                >
                  Connect Repository
                </Button>
                <Link
                  href="/docs"
                  className="inline-flex items-center justify-center font-semibold rounded-lg border border-theme-border bg-theme-surface hover:bg-theme-surface-alt hover:border-theme-border-hover text-theme-text text-[15px] px-5 min-h-[44px] sm:h-11 transition-colors"
                >
                  Read Documentation
                </Link>
              </div>
            </MotionSectionReveal>
          </div>
        </section>

        {/* FOOTER LANDMARK (OUTSIDE CTA SECTION) */}
        <footer className="border-t border-theme-border bg-theme-bg py-12 text-xs">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center gap-2">
                <RepoPilotLogo size={20} variant="mark" />
                <span className="font-bold text-sm text-theme-text">RepoPilot</span>
                <span className="text-[11px] font-mono text-theme-text-muted border border-theme-border bg-theme-surface px-1.5 py-0.5 rounded">
                  {APP_VERSION_LABEL}
                </span>
              </div>
              <p className="text-theme-text-muted leading-relaxed max-w-[38ch]">
                Independent open-source developer tool. Not affiliated with GitHub, Inc. or Google
                LLC.
              </p>
            </div>

            <div className="lg:col-span-2 space-y-2.5">
              <h3 className="font-semibold text-theme-text text-xs">Workspace</h3>
              <ul className="space-y-1.5 text-theme-text-muted">
                <li>
                  <Link href="/explore" className="hover:text-theme-text transition-colors">
                    Code Explorer
                  </Link>
                </li>
                <li>
                  <Link href="/architecture" className="hover:text-theme-text transition-colors">
                    Map
                  </Link>
                </li>
                <li>
                  <Link href="/search" className="hover:text-theme-text transition-colors">
                    Symbol Search
                  </Link>
                </li>
                <li>
                  <Link href="/assistant" className="hover:text-theme-text transition-colors">
                    Code Assistant
                  </Link>
                </li>
                <li>
                  <Link href="/debugging" className="hover:text-theme-text transition-colors">
                    Debugging
                  </Link>
                </li>
                <li>
                  <Link href="/saved" className="hover:text-theme-text transition-colors">
                    Saved work
                  </Link>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-2 space-y-2.5">
              <h3 className="font-semibold text-theme-text text-xs">Resources</h3>
              <ul className="space-y-1.5 text-theme-text-muted">
                <li>
                  <Link href="/docs" className="hover:text-theme-text transition-colors">
                    Documentation
                  </Link>
                </li>
                <li>
                  <Link href="/settings" className="hover:text-theme-text transition-colors">
                    Settings
                  </Link>
                </li>
                <li>
                  <Link href="/settings/ai" className="hover:text-theme-text transition-colors">
                    Local AI (Ollama)
                  </Link>
                </li>
                <li>
                  <a
                    href="https://github.com/Mohit-Rocky-25/RepoPilot"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-theme-text transition-colors"
                  >
                    GitHub Repository
                  </a>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3 space-y-2.5">
              <h3 className="font-semibold text-theme-text text-xs">Legal &amp; Privacy</h3>
              <ul className="space-y-1.5 text-theme-text-muted">
                <li>
                  <a
                    href="https://github.com/Mohit-Rocky-25/RepoPilot/blob/main/LICENSE"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-theme-text transition-colors"
                  >
                    MIT License
                  </a>
                </li>
                <li>
                  <Link href="/docs" className="hover:text-theme-text transition-colors">
                    Security &amp; Read-Only Model
                  </Link>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={openCookieSettingsModal}
                    className="text-theme-blue-text hover:underline font-medium cursor-pointer"
                  >
                    Cookie Settings
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </footer>
      </div>
    </LandingMotionRoot>
  );
}
