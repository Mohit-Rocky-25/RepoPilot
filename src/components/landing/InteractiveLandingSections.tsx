"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight, ExternalLink, CheckCircle2 } from "lucide-react";
import { AccentCard } from "@/components/ui/signature";
import { Badge } from "@/components/ui/Badge";
import {
  InteractiveSpotlightCard,
  AnimatedMetricValue,
  StaggerGrid,
  StaggerItem,
  RevealBlock
} from "./MotionPrimitives";

const PATHWAY_STEPS = [
  {
    id: "ingest",
    tag: "1. INGEST REPO",
    tagClass: "text-theme-blue",
    title: "Pin GitHub URL or folder",
    desc: "Locks one commit SHA directly in-browser.",
    href: "/explore"
  },
  {
    id: "map",
    tag: "2. MAP & SEARCH",
    tagClass: "text-theme-green",
    title: "Inspect AST & 2D/3D graphs",
    desc: "Browse modules, symbols, and ranked matches.",
    href: "/architecture"
  },
  {
    id: "ai",
    tag: "3. AI & DEBUG",
    tagClass: "text-theme-warning-text",
    title: "Query code & trace crashes",
    desc: "Use Ollama, BYO API keys, or offline search.",
    href: "/assistant"
  }
];

export const InteractivePathwayStrip: React.FC = () => {
  const [hoveredId, setHoveredId] = useState<string>("ingest");

  return (
    <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
      {PATHWAY_STEPS.map((item) => {
        const isHighlighted = hoveredId === item.id;
        return (
          <motion.div
            key={item.id}
            onMouseEnter={() => setHoveredId(item.id)}
            whileHover={{ y: -3 }}
            whileTap={{ scale: 0.985 }}
            transition={{ type: "spring", stiffness: 360, damping: 24 }}
            className="relative"
          >
            {isHighlighted && (
              <motion.div
                layoutId="pathway-active-border"
                className="absolute inset-0 rounded-xl border-2 border-theme-blue/40 pointer-events-none z-10"
                transition={{ type: "spring", stiffness: 360, damping: 28 }}
              />
            )}
            <Link
              href={item.href}
              className="block p-3 rounded-xl bg-theme-surface border border-theme-border shadow-xs hover:bg-theme-surface-alt/50 transition-colors h-full"
            >
              <div className="flex items-center justify-between gap-2">
                <div className={`text-[11px] font-mono font-semibold ${item.tagClass}`}>
                  {item.tag}
                </div>
                <ArrowRight
                  className={`w-3 h-3 transition-transform ${
                    isHighlighted ? "text-theme-blue translate-x-0.5" : "text-theme-text-subtle"
                  }`}
                />
              </div>
              <div className="text-xs font-semibold text-theme-text mt-0.5">{item.title}</div>
              <div className="text-[11px] text-theme-text-muted mt-0.5">{item.desc}</div>
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
};

type CapCategory = "all" | "core" | "ai";

interface CapabilityCardData {
  id: string;
  index: number;
  category: "core" | "ai";
  title: string;
  badgeText: string;
  badgeVariant: "success" | "cyan";
  body: React.ReactNode;
}

const CAPABILITIES: CapabilityCardData[] = [
  {
    id: "import",
    index: 0,
    category: "core",
    title: "1. Commit-Pinned Import & Auth Quota",
    badgeText: "Implemented",
    badgeVariant: "success",
    body: "Imports public GitHub repos pinned to a commit SHA (up to 5,000 req/hr with Auth.js GitHub OAuth) or private local directories via browser IndexedDB—bounded at 25MB / 1,500 files for speed."
  },
  {
    id: "wasm",
    index: 1,
    category: "core",
    title: "2. Tree-sitter WASM AST Extraction",
    badgeText: "Implemented",
    badgeVariant: "success",
    body: "Runs Tree-sitter WebAssembly AST parsing right in your browser for TypeScript, JavaScript, and Python, with fast lexical/regex symbol extraction for Go, Rust, and Java."
  },
  {
    id: "search",
    index: 2,
    category: "core",
    title: "3. Deterministic Symbol & Code Search",
    badgeText: "Implemented",
    badgeVariant: "success",
    body: (
      <>
        Ranks exact symbol definitions, camelCase identifiers (such as{" "}
        <code className="text-theme-text">useSWR</code>), file paths, and cached source lines
        offline with language filters.
      </>
    )
  },
  {
    id: "maps",
    index: 3,
    category: "core",
    title: "4. 2D & 3D Architecture Maps",
    badgeText: "Implemented",
    badgeVariant: "success",
    body: (
      <>
        Analyzes manifests (<code className="text-theme-text">package.json</code>,{" "}
        <code className="text-theme-text">pyproject.toml</code>,{" "}
        <code className="text-theme-text">go.mod</code>) to detect frameworks, entry points, and
        module dependency graphs.
      </>
    )
  },
  {
    id: "ai-qa",
    index: 0,
    category: "ai",
    title: "5. Local Ollama & BYO API Keys Q&A",
    badgeText: "Optional AI",
    badgeVariant: "cyan",
    body: "Works offline with heuristic search, or connect local Ollama or Bring Your Own API Key (OpenAI, Groq, OpenRouter). Every file citation is checked against the commit tree."
  },
  {
    id: "diff-verify",
    index: 1,
    category: "ai",
    title: "6. Stack Trace & Unified Diff Verifier",
    badgeText: "Implemented",
    badgeVariant: "success",
    body: "Parses Node/V8 and Python stack traces, filters vendor frames, ranks bug hypotheses, and verifies candidate unified diffs in memory—never mutating your files."
  }
];

export const InteractiveCapabilitiesGrid: React.FC = () => {
  const [filter, setFilter] = useState<CapCategory>("all");

  const visibleCards =
    filter === "all" ? CAPABILITIES : CAPABILITIES.filter((c) => c.category === filter);

  const tabs: Array<{ id: CapCategory; label: string }> = [
    { id: "all", label: "All Capabilities (6)" },
    { id: "core", label: "Core & AST Indexing (4)" },
    { id: "ai", label: "AI & Debugging (2)" }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`relative min-h-[44px] sm:min-h-0 px-3.5 py-1.5 rounded-full text-xs font-mono transition-colors cursor-pointer border inline-flex items-center justify-center ${
                active
                  ? "text-white border-theme-blue font-semibold"
                  : "bg-theme-surface border-theme-border text-theme-text-muted hover:text-theme-text"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="capabilities-tab-pill"
                  className="absolute inset-0 rounded-full bg-theme-blue"
                  transition={{ type: "spring", stiffness: 380, damping: 28 }}
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <motion.div layout className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <AnimatePresence mode="popLayout">
          {visibleCards.map((card) => (
            <motion.div
              key={card.id}
              layout
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            >
              <InteractiveSpotlightCard className="h-full">
                <AccentCard index={card.index} className="p-6 space-y-2.5 h-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold text-theme-text uppercase">
                      {card.title}
                    </span>
                    <Badge variant={card.badgeVariant} size="sm">
                      {card.badgeText}
                    </Badge>
                  </div>
                  <p className="text-xs text-theme-text-muted leading-relaxed">{card.body}</p>
                </AccentCard>
              </InteractiveSpotlightCard>
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>
    </div>
  );
};

export const InteractiveBenchmarkSection: React.FC = () => {
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);

  return (
    <section className="px-6 lg:px-12 py-14 bg-theme-bg border-t border-theme-border">
      <div className="max-w-5xl mx-auto space-y-6">
        <RevealBlock className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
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
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 text-xs font-semibold text-theme-blue hover:underline shrink-0"
          >
            <span>View CI Test Suite</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </RevealBlock>

        <RevealBlock delay={0.08}>
          <div
            tabIndex={0}
            aria-label="System benchmarks comparison table"
            className="overflow-x-auto rounded-2xl border border-theme-border bg-theme-surface shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue"
          >
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-theme-surface-alt border-b border-theme-border text-theme-text-muted uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-semibold">Component</th>
                  <th className="px-4 py-3 font-semibold">Measured Speed / Accuracy</th>
                  <th className="px-4 py-3 font-semibold">Tested Sample</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-theme-border text-theme-text">
                <tr
                  onMouseEnter={() => setHoveredRow(0)}
                  onMouseLeave={() => setHoveredRow(null)}
                  className={`transition-colors ${
                    hoveredRow === 0 ? "bg-theme-surface-alt/70" : ""
                  }`}
                >
                  <td className="px-4 py-3 font-semibold">Tree-sitter WASM (pallets/flask)</td>
                  <td className="px-4 py-3 font-mono">
                    <AnimatedMetricValue target={19.57} decimals={2} suffix=" ms" /> ·{" "}
                    <AnimatedMetricValue target={153.29} decimals={2} suffix=" files/sec" />
                  </td>
                  <td className="px-4 py-3 text-theme-text-muted">
                    12 AST symbols (3 core Python files)
                  </td>
                </tr>
                <tr
                  onMouseEnter={() => setHoveredRow(1)}
                  onMouseLeave={() => setHoveredRow(null)}
                  className={`transition-colors ${
                    hoveredRow === 1 ? "bg-theme-surface-alt/70" : ""
                  }`}
                >
                  <td className="px-4 py-3 font-semibold">Tree-sitter WASM (vercel/swr)</td>
                  <td className="px-4 py-3 font-mono">
                    <AnimatedMetricValue target={18.7} decimals={2} suffix=" ms" /> ·{" "}
                    <AnimatedMetricValue target={160.43} decimals={2} suffix=" files/sec" />
                  </td>
                  <td className="px-4 py-3 text-theme-text-muted">
                    7 AST symbols (3 core TypeScript files)
                  </td>
                </tr>
                <tr
                  onMouseEnter={() => setHoveredRow(2)}
                  onMouseLeave={() => setHoveredRow(null)}
                  className={`transition-colors ${
                    hoveredRow === 2 ? "bg-theme-surface-alt/70" : ""
                  }`}
                >
                  <td className="px-4 py-3 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-theme-green shrink-0" />
                    <span>Deterministic Unified Diff Verifier</span>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <AnimatedMetricValue target={100} decimals={0} suffix="% accuracy" /> (4/4
                    fixtures)
                  </td>
                  <td className="px-4 py-3 text-theme-text-muted">
                    Clean, fuzzy, mismatch &amp; invalid diff fixtures
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </RevealBlock>
      </div>
    </section>
  );
};

export const AnimatedStepsTimeline: React.FC<{
  steps: Array<{ step: string; title: string; desc: string }>;
}> = ({ steps }) => {
  return (
    <div className="relative">
      {/* Horizontal animated timeline connector behind desktop cards */}
      <div
        aria-hidden="true"
        className="hidden lg:block absolute top-6 left-8 right-8 h-[2px] bg-theme-border overflow-hidden rounded-full"
      >
        <motion.div
          initial={{ scaleX: 0 }}
          whileInView={{ scaleX: 1 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          className="h-full w-full bg-theme-blue/40 origin-left"
        />
      </div>

      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
        {steps.map((st, i) => (
          <StaggerItem key={st.step}>
            <InteractiveSpotlightCard className="h-full">
              <AccentCard index={i} className="p-5 space-y-2 h-full">
                <div className="text-xs font-mono font-bold text-theme-blue">STEP {st.step}</div>
                <h3 className="text-sm font-semibold text-theme-text font-mono">{st.title}</h3>
                <p className="text-xs text-theme-text-muted leading-relaxed">{st.desc}</p>
              </AccentCard>
            </InteractiveSpotlightCard>
          </StaggerItem>
        ))}
      </StaggerGrid>
    </div>
  );
};
