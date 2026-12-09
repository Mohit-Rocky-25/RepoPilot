"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Play, Pause, ArrowRight, CheckCircle2, Shield, Cpu, GitBranch } from "lucide-react";
import { AccentCard } from "@/components/ui/signature";
import { useAmbientMotion } from "./MotionPrimitives";

interface PipelineStage {
  id: string;
  num: string;
  accent: "blue" | "red" | "yellow" | "green";
  title: string;
  description: string;
  badgeText: string;
  telemetryCommand: string;
  telemetryOutput: string;
  ctaHref: string;
  ctaLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STAGES: PipelineStage[] = [
  {
    id: "pinning",
    num: "01",
    accent: "blue",
    title: "Auth & Commit Pinning",
    description:
      "Resolves repositories to an exact Git commit SHA with 5,000 req/hr GitHub OAuth & ETag caching so line links never drift.",
    badgeText: "ETag 304 + 5k/hr",
    telemetryCommand: "GET /api/github/tree?owner=vercel&repo=swr",
    telemetryOutput: "commitSha: 5d80486fa0 · 346 files · quota: 4,998/5,000 req/hr",
    ctaHref: "/explore?owner=vercel&repo=swr",
    ctaLabel: "Open in Explorer",
    icon: GitBranch
  },
  {
    id: "security",
    num: "02",
    accent: "red",
    title: "Security & Safe Fetching",
    description:
      "Applies SSRF URL checks, archive size limits (25MB / 1,500 files), SVG XSS sanitization, and zero execution of repo scripts.",
    badgeText: "Zero Code Exec",
    telemetryCommand: "validateGitHubRepo() + extractTarballSafely()",
    telemetryOutput: "SSRF guard: PASS · zip-ratio < 10x · script/foreignObject stripped",
    ctaHref: "/docs",
    ctaLabel: "Read Security Model",
    icon: Shield
  },
  {
    id: "indexing",
    num: "03",
    accent: "yellow",
    title: "Tree-sitter WASM + Search",
    description:
      "Extracts functions, classes, and imports using in-browser Tree-sitter WASM with fast lexical and symbol ranking.",
    badgeText: "In-Browser WASM",
    telemetryCommand: "SearchEngine.search({ query: 'useSWRHandler' })",
    telemetryOutput: "7 AST symbols parsed in 18.70 ms · ranked lines: L118–L136",
    ctaHref: "/search",
    ctaLabel: "Try Symbol Search",
    icon: Cpu
  },
  {
    id: "grounded",
    num: "04",
    accent: "green",
    title: "Grounded Q&A & Diffs",
    description:
      "Checks every cited file path against the pinned commit tree and validates unified diff patches in memory before review.",
    badgeText: "Citation Verified",
    telemetryCommand: "CitationValidator.validate() + verifyUnifiedDiff()",
    telemetryOutput: "[src/core/use-swr.ts:118-136] ✓ Verified · Diff hunk match 4/4",
    ctaHref: "/assistant?mode=sample",
    ctaLabel: "Inspect Live Q&A",
    icon: CheckCircle2
  }
];

const TEXT_COLOR_BY_ACCENT: Record<PipelineStage["accent"], string> = {
  blue: "text-theme-blue",
  red: "text-theme-red",
  yellow: "text-theme-warning-text",
  green: "text-theme-green"
};

export const InteractivePipelinePreview: React.FC = () => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoCycle, setAutoCycle] = useState(true);
  const [isHovered, setIsHovered] = useState(false);
  const { ambientPaused } = useAmbientMotion();
  const prefersReduced = useReducedMotion();

  const shouldCycle = autoCycle && !isHovered && !ambientPaused && !prefersReduced;

  useEffect(() => {
    if (!shouldCycle) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % STAGES.length);
    }, 4200);
    return () => clearInterval(timer);
  }, [shouldCycle]);

  const activeStage = STAGES[activeIdx];
  const ActiveIcon = activeStage.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="pt-8 max-w-4xl mx-auto"
    >
      <div className="p-6 md:p-8 bg-theme-surface border border-theme-border rounded-2xl shadow-card text-left relative overflow-hidden">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-5 border-b border-theme-border">
          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-theme-text-muted block">
              System Architecture Overview
            </span>
            <h2 className="text-base font-semibold text-theme-text font-mono mt-0.5">
              Ingestion, AST Indexing &amp; Grounded Analysis Pipeline
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoCycle((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-theme-surface-alt hover:bg-theme-surface border border-theme-border text-[11px] font-mono text-theme-text-muted hover:text-theme-text transition-colors cursor-pointer"
              title={autoCycle ? "Pause pipeline auto-step" : "Play pipeline auto-step"}
            >
              {autoCycle && !ambientPaused ? (
                <>
                  <Pause className="w-3 h-3 text-theme-blue" />
                  <span>Pause Flow</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 text-theme-green" />
                  <span>Play Flow</span>
                </>
              )}
            </button>
            <span className="px-3 py-1 rounded-full bg-theme-surface-alt border border-theme-border text-xs font-sans font-semibold text-theme-text-muted">
              Read-Only Static Analysis
            </span>
          </div>
        </div>

        {/* Animated Flowing Connector Track */}
        <div className="hidden md:flex items-center justify-between px-12 pt-5 pb-1 relative">
          <div className="absolute left-16 right-16 top-1/2 -translate-y-1/2 h-[2px] bg-theme-border overflow-hidden rounded-full">
            <motion.div
              className="h-full bg-theme-blue rounded-full"
              animate={{ width: `${((activeIdx + 1) / STAGES.length) * 100}%` }}
              transition={{ type: "spring", stiffness: 220, damping: 26 }}
            />
          </div>
          {STAGES.map((stage, idx) => {
            const isPastOrCurrent = idx <= activeIdx;
            const isCurrent = idx === activeIdx;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`relative z-10 w-6 h-6 rounded-full border text-[10px] font-mono font-bold flex items-center justify-center transition-all cursor-pointer ${
                  isCurrent
                    ? "bg-theme-blue border-theme-blue text-white scale-110 shadow-xs"
                    : isPastOrCurrent
                      ? "bg-theme-blue-surface border-theme-blue text-theme-blue"
                      : "bg-theme-surface border-theme-border text-theme-text-muted"
                }`}
                aria-label={`Select stage ${stage.num}: ${stage.title}`}
              >
                {stage.num}
              </button>
            );
          })}
        </div>

        {/* 4 Interactive Stage Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-4">
          {STAGES.map((stage, idx) => {
            const isSelected = idx === activeIdx;
            return (
              <motion.button
                key={stage.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: "spring", stiffness: 360, damping: 24 }}
                className="relative text-left rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue"
              >
                {isSelected && (
                  <motion.div
                    layoutId="pipeline-active-outline"
                    className="absolute -inset-[2px] rounded-xl border-2 border-theme-blue/60 pointer-events-none z-10"
                    transition={{ type: "spring", stiffness: 360, damping: 30 }}
                  />
                )}
                <AccentCard
                  accent={stage.accent}
                  className={`p-4 space-y-2 h-full transition-colors ${
                    isSelected ? "bg-theme-surface" : "hover:bg-theme-surface-alt/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`w-7 h-7 rounded-md bg-theme-surface-alt border border-theme-border flex items-center justify-center font-mono text-xs font-bold ${
                        TEXT_COLOR_BY_ACCENT[stage.accent]
                      }`}
                    >
                      {stage.num}
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-theme-surface-alt border border-theme-border text-theme-text-muted">
                      {stage.badgeText}
                    </span>
                  </div>
                  <h3 className="text-xs font-semibold font-mono text-theme-text">{stage.title}</h3>
                  <p className="text-[11px] text-theme-text-muted leading-relaxed">
                    {stage.description}
                  </p>
                </AccentCard>
              </motion.button>
            );
          })}
        </div>

        {/* Interactive Stage Live Telemetry Strip */}
        <div className="mt-5 pt-4 border-t border-theme-border">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeStage.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="p-3 rounded-xl bg-theme-surface-alt border border-theme-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-theme-text font-semibold">
                  <ActiveIcon
                    className={`w-3.5 h-3.5 shrink-0 ${TEXT_COLOR_BY_ACCENT[activeStage.accent]}`}
                  />
                  <span className="truncate">{activeStage.telemetryCommand}</span>
                </div>
                <div className="text-[11px] text-theme-text-muted truncate pl-5">
                  → {activeStage.telemetryOutput}
                </div>
              </div>
              <Link
                href={activeStage.ctaHref}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-surface hover:bg-theme-bg border border-theme-border hover:border-theme-blue text-[11px] text-theme-blue font-semibold transition-colors shrink-0 self-start sm:self-center"
              >
                <span>{activeStage.ctaLabel}</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
};
