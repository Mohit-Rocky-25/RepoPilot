"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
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
  Clock,
  Layers,
  Pause,
  Play
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { AccentCard } from "@/components/ui/signature";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { clientFetch } from "@/lib/api";
import { openCookieSettingsModal } from "@/lib/cookieConsent";
import {
  LandingMotionRoot,
  HeroAmbientCanvas,
  RevealBlock,
  StaggerGrid,
  StaggerItem,
  InteractiveSpotlightCard,
  SpringInteractiveWrapper,
  useAmbientMotion
} from "@/components/landing/MotionPrimitives";
import { InteractivePipelinePreview } from "@/components/landing/InteractivePipelinePreview";
import {
  InteractivePathwayStrip,
  InteractiveCapabilitiesGrid,
  InteractiveBenchmarkSection,
  AnimatedStepsTimeline
} from "@/components/landing/InteractiveLandingSections";

export const dynamic = "force-dynamic";

const HERO_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const AmbientMotionToggle: React.FC = () => {
  const { ambientPaused, setAmbientPaused } = useAmbientMotion();
  return (
    <button
      type="button"
      onClick={() => setAmbientPaused((prev) => !prev)}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-theme-surface/80 hover:bg-theme-surface border border-theme-border text-[11px] font-mono text-theme-text-muted hover:text-theme-text transition-colors cursor-pointer"
      title={ambientPaused ? "Resume ambient background motion" : "Pause ambient background motion"}
    >
      {ambientPaused ? (
        <>
          <Play className="w-3 h-3 text-theme-green" />
          <span>Resume Motion</span>
        </>
      ) : (
        <>
          <Pause className="w-3 h-3 text-theme-blue" />
          <span>Pause Motion</span>
        </>
      )}
    </button>
  );
};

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
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to import repository");
    } finally {
      setLoading(false);
    }
  };

  const problemCards = [
    {
      index: 0,
      icon: FolderTree,
      iconColor: "text-theme-blue",
      title: "Hard to find where things start",
      desc: "Big repos have hundreds of folders. RepoPilot points straight to the main app files, configs, and entry points."
    },
    {
      index: 1,
      icon: Layers,
      iconColor: "text-theme-red",
      title: "Unclear how files connect",
      desc: "Instead of clicking through 20 tabs to trace imports, see a clean visual map of every module and link."
    },
    {
      index: 2,
      icon: Bug,
      iconColor: "text-theme-warning-text",
      title: "Confusing error stack traces",
      desc: "Paste a crash log to skip noisy library lines and jump straight to the project code line that broke."
    },
    {
      index: 3,
      icon: ShieldCheck,
      iconColor: "text-theme-green",
      title: "Where do tests go?",
      desc: "Quickly spot if a repo uses Vitest, Jest, PyTest, or Go tests so you know where to add your test."
    },
    {
      index: 0,
      icon: GitPullRequest,
      iconColor: "text-theme-blue",
      title: "Slow first contributions",
      desc: "New contributors spend days reading docs just to understand the project layout. Skip straight to coding."
    },
    {
      index: 1,
      icon: Bot,
      iconColor: "text-theme-red",
      title: "AI tools that guess file names",
      desc: "Normal chatbots sometimes invent fake files. RepoPilot checks every file link against real repository code."
    }
  ];

  const howItWorksSteps = [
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
  ];

  return (
    <LandingMotionRoot>
      <div className="min-h-screen bg-theme-bg text-theme-text font-sans antialiased selection:bg-theme-blue/20">
        {/* SECTION 1: HERO */}
        <section className="relative px-6 lg:px-12 pt-12 pb-20 md:pt-16 md:pb-24 overflow-hidden">
          <HeroAmbientCanvas />

          <div className="max-w-5xl mx-auto text-center space-y-6 relative z-10">
            {/* Clean Product Badge + Accessible Motion Pause Control */}
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.42, ease: HERO_EASE }}
              className="flex flex-wrap items-center justify-center gap-2.5"
            >
              <div className="inline-flex flex-wrap items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-theme-surface border border-theme-border text-theme-text text-[13px] font-sans shadow-xs">
                <RepoPilotLogo size={16} variant="mark" withGlow />
                <span className="font-bold text-theme-text">RepoPilot v1.1</span>
                <span className="text-theme-border">·</span>
                <span className="font-medium text-theme-text-muted">
                  Codebase Explorer, Architecture Maps &amp; Stack-Trace Debugger
                </span>
              </div>
              <AmbientMotionToggle />
            </motion.div>

            {/* Editorial Headline */}
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.06, ease: HERO_EASE }}
              className="text-4xl sm:text-5xl md:text-[56px] font-bold tracking-tight text-theme-text leading-[1.12] max-w-3xl mx-auto"
            >
              See how any codebase works.
              <br />
              <span className="text-theme-blue">Map architecture &amp; debug with real code.</span>
            </motion.h1>

            {/* Clear Value Proposition */}
            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.12, ease: HERO_EASE }}
              className="text-base sm:text-lg text-theme-text-muted max-w-2xl mx-auto leading-relaxed font-normal"
            >
              Stop reading unfamiliar repositories file by file. Paste any GitHub URL or open a
              local folder to generate 2D/3D and Mermaid architecture maps, search Tree-sitter AST
              symbols, and trace stack traces to commit-verified fixes—offline, with local Ollama,
              or BYO API keys.
            </motion.p>

            {/* Hero Repository Input Form */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.18, ease: HERO_EASE }}
              className="pt-4 max-w-xl mx-auto w-full"
            >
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

                <motion.button
                  type="submit"
                  disabled={loading}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ type: "spring", stiffness: 420, damping: 24 }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 sm:py-2.5 rounded-lg bg-theme-blue text-white text-sm sm:text-xs font-semibold hover:bg-theme-blue-hover transition-colors disabled:opacity-60 shrink-0 shadow-xs cursor-pointer min-h-[44px]"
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
                </motion.button>
              </form>

              {/* Local Folder Option Directly Below */}
              <div className="pt-2.5 text-center">
                <motion.button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  whileHover={{ y: -2, scale: 1.01 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ type: "spring", stiffness: 400, damping: 24 }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-xs font-mono text-theme-text-muted hover:text-theme-text transition-colors shadow-xs cursor-pointer min-h-[44px]"
                >
                  <FolderTree className="w-4 h-4 text-theme-blue" />
                  <span>Or open a local folder on this device</span>
                </motion.button>
              </div>

              {error && (
                <motion.p
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-xs text-theme-danger font-mono mt-2 flex items-center justify-center gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{error}</span>
                </motion.p>
              )}

              <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-mono text-theme-text-muted pt-3">
                <span className="flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-theme-green" /> Commit-SHA Pinning &amp; Local
                  Folders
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
                  <SpringInteractiveWrapper key={ex.label} className="inline-block">
                    <Link
                      href={`/explore?owner=${ex.owner}&repo=${ex.repo}`}
                      className="min-h-[44px] sm:min-h-0 px-3.5 py-1.5 rounded-full bg-theme-surface hover:bg-theme-surface-alt border border-theme-border hover:border-theme-blue text-theme-text font-semibold transition-colors shadow-xs inline-flex items-center gap-1.5"
                    >
                      <Github className="w-3.5 h-3.5 text-theme-blue" />
                      <span>{ex.label}</span>
                    </Link>
                  </SpringInteractiveWrapper>
                ))}
                <SpringInteractiveWrapper className="inline-block">
                  <Link
                    href="/assistant?mode=sample"
                    className="min-h-[44px] sm:min-h-0 px-3.5 py-1.5 rounded-full bg-theme-blue-surface hover:bg-theme-blue/15 border border-theme-blue/30 text-theme-blue font-semibold transition-colors shadow-xs inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Sample Q&amp;A</span>
                  </Link>
                </SpringInteractiveWrapper>
              </div>

              {/* Interactive 3-Step Pathway Strip */}
              <InteractivePathwayStrip />
            </motion.div>

            {/* Active Repo Banner if already loaded */}
            {currentRepo && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="pt-2 max-w-xl mx-auto"
              >
                <div className="p-3 bg-theme-surface border border-theme-border rounded-xl shadow-xs flex items-center justify-between gap-3 text-left">
                  <div className="truncate">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-theme-green animate-pulse" />
                      <span className="text-xs font-mono font-semibold text-theme-text truncate">
                        {currentRepo.fullName}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-theme-text-muted">
                      Commit:{" "}
                      {currentRepo.selectedRevision
                        ? currentRepo.selectedRevision.slice(0, 7)
                        : "HEAD"}
                    </span>
                  </div>
                  <Link href="/explore">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<ArrowRight className="w-3.5 h-3.5" />}
                    >
                      Open Workspace
                    </Button>
                  </Link>
                </div>
              </motion.div>
            )}

            {/* Recently Loaded Repositories (Stored Locally) */}
            {recentRepos && recentRepos.length > 0 && (
              <RevealBlock className="pt-4 max-w-2xl mx-auto text-left">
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
                    <SpringInteractiveWrapper key={repo.fullName}>
                      <Link
                        href={
                          repo.isLocal
                            ? "/explore"
                            : `/explore?owner=${repo.owner}&repo=${repo.repo}${
                                repo.selectedRevision ? `&sha=${repo.selectedRevision}` : ""
                              }`
                        }
                        className="p-3 bg-theme-surface hover:bg-theme-surface-alt border border-theme-border rounded-xl shadow-xs flex items-center justify-between gap-2 group transition-colors"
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
                    </SpringInteractiveWrapper>
                  ))}
                </div>
              </RevealBlock>
            )}

            {/* Interactive System Architecture Pipeline Graphic */}
            <InteractivePipelinePreview />
          </div>
        </section>

        {/* SECTION 2: THE PROBLEM */}
        <section
          id="problem"
          className="px-6 lg:px-12 py-16 bg-theme-surface-alt border-y border-theme-border"
        >
          <div className="max-w-6xl mx-auto space-y-10">
            <RevealBlock className="max-w-2xl space-y-2.5">
              <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
                Why We Built This
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
                Reading a new codebase takes too long.
              </h2>
              <p className="text-sm text-theme-text-muted leading-relaxed">
                Whether you are a student joining open source or a developer debugging an unfamiliar
                app, finding where things live should not take hours:
              </p>
            </RevealBlock>

            <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {problemCards.map((card) => {
                const Icon = card.icon;
                return (
                  <StaggerItem key={card.title}>
                    <InteractiveSpotlightCard className="h-full">
                      <AccentCard index={card.index} className="p-6 space-y-3 h-full">
                        <motion.div
                          whileHover={{ rotate: [-4, 4, 0], scale: 1.08 }}
                          transition={{ duration: 0.35 }}
                          className={`w-10 h-10 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center ${card.iconColor}`}
                        >
                          <Icon className="w-5 h-5" />
                        </motion.div>
                        <h3 className="text-base font-semibold text-theme-text font-mono">
                          {card.title}
                        </h3>
                        <p className="text-xs text-theme-text-muted leading-relaxed">{card.desc}</p>
                      </AccentCard>
                    </InteractiveSpotlightCard>
                  </StaggerItem>
                );
              })}
            </StaggerGrid>
          </div>
        </section>

        {/* SECTION 3: HOW IT WORKS (ANIMATED 4 STEPS TIMELINE) */}
        <section id="how-it-works" className="px-6 lg:px-12 py-16 bg-theme-bg">
          <div className="max-w-6xl mx-auto space-y-10">
            <RevealBlock className="max-w-2xl space-y-2.5">
              <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
                How It Works
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
                Real code facts first. Optional AI second.
              </h2>
              <p className="text-sm text-theme-text-muted leading-relaxed">
                Every tool works directly on real source files without needing a paid AI plan—and if
                you connect AI, every answer stays grounded in verified lines.
              </p>
            </RevealBlock>

            <AnimatedStepsTimeline steps={howItWorksSteps} />
          </div>
        </section>

        {/* SECTION 4: WHAT YOU CAN DO (CAPABILITIES WITH INTERACTIVE FILTER TABS) */}
        <section
          id="capabilities"
          className="px-6 lg:px-12 py-16 bg-theme-surface-alt border-y border-theme-border"
        >
          <div className="max-w-6xl mx-auto space-y-10">
            <RevealBlock className="max-w-2xl space-y-2.5">
              <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
                Inside RepoPilot
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
                Everything you need to explore a repo fast.
              </h2>
              <p className="text-sm text-theme-text-muted leading-relaxed">
                Built for real engineering workflows—no cloning, no heavy IDE indexing, and clear
                limits upfront:
              </p>
            </RevealBlock>

            <InteractiveCapabilitiesGrid />
          </div>
        </section>

        {/* SECTION 5: ZERO-BUDGET AND PRIVACY MODEL */}
        <section id="zero-budget" className="px-6 lg:px-12 py-16 bg-theme-bg">
          <div className="max-w-6xl mx-auto space-y-10">
            <RevealBlock className="max-w-2xl space-y-2.5">
              <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
                Free &amp; Private By Design
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-theme-text">
                No credit card. No cloud lock-in.
              </h2>
              <p className="text-sm text-theme-text-muted leading-relaxed">
                Built for students, solo builders, and open-source contributors who want clean tools
                without paying monthly AI subscriptions:
              </p>
            </RevealBlock>

            <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <StaggerItem>
                <InteractiveSpotlightCard className="h-full">
                  <AccentCard accent="green" className="p-6 space-y-3 h-full">
                    <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-green">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-theme-text font-mono">
                      Zero-Cost Deterministic Core
                    </h3>
                    <p className="text-xs text-theme-text-muted leading-relaxed">
                      File trees, Tree-sitter AST symbols, 2D/3D dependency maps, and code search
                      run in your browser with $0 mandatory API costs.
                    </p>
                  </AccentCard>
                </InteractiveSpotlightCard>
              </StaggerItem>

              <StaggerItem>
                <InteractiveSpotlightCard className="h-full">
                  <AccentCard accent="blue" className="p-6 space-y-3 h-full">
                    <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-blue">
                      <Activity className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-theme-text font-mono">
                      Local Ollama or Bring Your Own Keys
                    </h3>
                    <p className="text-xs text-theme-text-muted leading-relaxed">
                      Run open models like{" "}
                      <code className="text-theme-text">qwen2.5-coder:1.5b</code> via Ollama on your
                      machine, or bring your own OpenAI-compatible API key isolated inside your
                      browser session.
                    </p>
                  </AccentCard>
                </InteractiveSpotlightCard>
              </StaggerItem>

              <StaggerItem>
                <InteractiveSpotlightCard className="h-full">
                  <AccentCard accent="yellow" className="p-6 space-y-3 h-full">
                    <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-warning-text">
                      <Lock className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-theme-text font-mono">
                      Stateless Auth &amp; Privacy Controls
                    </h3>
                    <p className="text-xs text-theme-text-muted leading-relaxed">
                      GitHub and Google sign-in use encrypted HTTP-only JWT cookies with zero user
                      databases, and optional IndexedDB caching respects Cookie Settings.
                    </p>
                  </AccentCard>
                </InteractiveSpotlightCard>
              </StaggerItem>
            </StaggerGrid>
          </div>
        </section>

        {/* SECTION 5.5: SYSTEM BENCHMARKS WITH COUNT-UP REVEAL */}
        <InteractiveBenchmarkSection />

        {/* SECTION 6: FINAL CALL TO ACTION */}
        <section className="px-6 lg:px-12 py-20 bg-theme-surface-alt border-t border-theme-border text-center relative overflow-hidden">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[300px] bg-theme-blue/5 blur-[100px] pointer-events-none rounded-full" />

          <RevealBlock className="max-w-4xl mx-auto space-y-6 relative z-10">
            <span className="text-xs font-mono text-theme-blue font-semibold uppercase tracking-wider">
              Ready to try it?
            </span>

            <h2 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-theme-text leading-tight">
              Stop guessing unfamiliar code.
              <br />
              Start with real proof.
            </h2>

            <p className="text-sm sm:text-base text-theme-text-muted max-w-xl mx-auto leading-relaxed">
              Open any public GitHub repository or local folder, see how the project fits together,
              and trace bugs with zero setup.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
              <motion.button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: "spring", stiffness: 400, damping: 24 }}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-theme-blue text-white text-sm font-semibold hover:bg-theme-blue-hover shadow-xs transition-colors cursor-pointer"
              >
                <span>Import Public Repository</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>

              <SpringInteractiveWrapper className="inline-block">
                <Link
                  href="/docs"
                  aria-label="Read Documentation"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-sm font-semibold text-theme-text shadow-xs transition-colors"
                >
                  Read Documentation
                </Link>
              </SpringInteractiveWrapper>

              <SpringInteractiveWrapper className="inline-block">
                <a
                  href="https://github.com/Mohit-Rocky-25/RepoPilot"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-theme-border bg-theme-surface text-xs font-mono font-medium text-theme-text hover:bg-theme-surface-alt transition-colors shadow-xs"
                >
                  <Github className="w-4 h-4" />
                  <span>Inspect on GitHub</span>
                </a>
              </SpringInteractiveWrapper>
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
          </RevealBlock>
        </section>
      </div>
    </LandingMotionRoot>
  );
}
