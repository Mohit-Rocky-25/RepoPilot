"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ExternalLink,
  Folder,
  FileCode2,
  CheckCircle2,
  AlertTriangle
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { MotionSectionReveal } from "./MotionPrimitives";

const SPEC_ITEMS = [
  { label: "Analysis", value: "Read-only · zero repo execution", dotClass: "bg-theme-blue" },
  { label: "AST Parsing", value: "Tree-sitter WASM + lexical Go/Rust/Java", dotClass: "bg-theme-teal" },
  { label: "AI Modes", value: "Offline · Local Ollama · BYO key", dotClass: "bg-theme-purple" },
  { label: "Privacy", value: "Local-first · optional SHA cache", dotClass: "bg-theme-green" }
];

export const SpecStrip: React.FC = () => (
  <section
    aria-label="Technical specifications"
    className="border-y border-theme-border bg-theme-surface"
  >
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10">
      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-theme-border">
        {SPEC_ITEMS.map((item) => (
          <div key={item.label} className="py-5 sm:px-5 first:sm:pl-0 last:sm:pr-0">
            <dt className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-theme-text-muted">
              <span className={`w-2 h-2 rounded-full shrink-0 ${item.dotClass}`} aria-hidden="true" />
              <span>{item.label}</span>
            </dt>
            <dd className="text-sm font-medium text-theme-text mt-1 leading-snug">{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  </section>
);

interface MiniTreeFile {
  path: string;
  role: string;
  detail: string;
}

const MINI_TREE_FILES: MiniTreeFile[] = [
  {
    path: "package.json",
    role: "Manifest · Node/TS",
    detail: "Detects scripts, framework dependencies, and Vitest/Jest test runner."
  },
  {
    path: "src/index.ts",
    role: "Entry Point",
    detail: "Primary export surface pinned at commit SHA 5d80486."
  },
  {
    path: "src/core/use-swr.ts",
    role: "Core Module",
    detail: "Main hook implementation — 7 AST symbols extracted in-browser."
  },
  {
    path: "test/use-swr.test.tsx",
    role: "Test Suite",
    detail: "Maps regression specs directly to core modules."
  }
];

interface CitationItem {
  id: string;
  citation: string;
  status: "exists" | "review";
  summary: string;
}

const CITATION_SAMPLES: CitationItem[] = [
  {
    id: "c1",
    citation: "src/core/use-swr.ts:10-18",
    status: "exists",
    summary: "File and line range exist in pinned commit 5d80486. Contains revalidate()."
  },
  {
    id: "c2",
    citation: "src/utils/serialize.ts:14-29",
    status: "exists",
    summary: "Verified path in commit tree. Check snippet relevance before relying on answer."
  },
  {
    id: "c3",
    citation: "src/core/legacy-cache.ts:4",
    status: "review",
    summary: "Missing in pinned commit tree — automatically flagged as unverified."
  }
];

const TRACE_FILTER_SAMPLES = [
  {
    fn: "processTicksAndRejections",
    loc: "node:internal/process/task_queues:95:5",
    vendor: true
  },
  {
    fn: "Object.emit",
    loc: "node_modules/eventemitter3/index.js:182:35",
    vendor: true
  },
  {
    fn: "revalidate",
    loc: "src/core/use-swr.ts:13:26",
    vendor: false
  },
  {
    fn: "handleFocus",
    loc: "src/utils/web-preset.ts:41:12",
    vendor: false
  }
];

export const FeatureShowcases: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<MiniTreeFile>(MINI_TREE_FILES[0]);
  const [selectedCitation, setSelectedCitation] = useState<CitationItem>(CITATION_SAMPLES[0]);
  const [hideVendor, setHideVendor] = useState(true);

  const visibleFrames = hideVendor
    ? TRACE_FILTER_SAMPLES.filter((f) => !f.vendor)
    : TRACE_FILTER_SAMPLES;

  return (
    <div className="divide-y divide-theme-border">
      {/* Band 1: Map & Navigate */}
      <section className="py-16 lg:py-20">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <MotionSectionReveal className="lg:col-span-5 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-theme-teal-text">
              Map &amp; Navigate
            </p>
            <h2 className="font-serif text-3xl sm:text-[2.15rem] font-medium tracking-[-0.025em] text-theme-text leading-[1.12]">
              Pin a commit, detect manifests, and map modules before reading line one.
            </h2>
            <p className="text-[15px] text-theme-text-secondary leading-relaxed">
              RepoPilot reads <code className="font-mono text-[13px] text-theme-text">package.json</code>,{" "}
              <code className="font-mono text-[13px] text-theme-text">pyproject.toml</code>,{" "}
              <code className="font-mono text-[13px] text-theme-text">go.mod</code>, and{" "}
              <code className="font-mono text-[13px] text-theme-text">Cargo.toml</code> to highlight
              entry points, test runners, and 2D/3D dependency edges. Archives stay capped at 25 MB /
              1,500 files for predictable browser speed.
            </p>
            <Link
              href="/explore?owner=vercel&repo=swr"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 text-sm font-semibold text-theme-teal-text hover:underline"
            >
              <span>Open vercel/swr in Explorer</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </MotionSectionReveal>

          <MotionSectionReveal delay={0.05} className="lg:col-span-7">
            <div className="rounded-xl border border-theme-border bg-theme-surface overflow-hidden shadow-xs">
              <div className="flex items-center justify-between px-4 py-2.5 bg-theme-teal-surface/50 border-b border-theme-border text-xs">
                <span className="inline-flex items-center gap-1.5 font-mono font-medium text-theme-text">
                  <Folder className="w-3.5 h-3.5 text-theme-teal-text" />
                  vercel/swr
                </span>
                <span className="text-theme-text-muted tabular-nums">Cap: 25 MB · 1,500 files</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-theme-border">
                <div className="sm:col-span-6 p-2 space-y-1">
                  {MINI_TREE_FILES.map((file) => {
                    const active = selectedFile.path === file.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedFile(file)}
                        className={`w-full text-left flex items-center gap-2 px-2.5 py-2 min-h-[44px] sm:min-h-0 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                          active
                            ? "bg-theme-teal-surface text-theme-teal-text font-semibold"
                            : "text-theme-text-secondary hover:bg-theme-surface-alt"
                        }`}
                      >
                        <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{file.path}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="sm:col-span-6 p-4 flex flex-col justify-between gap-3 bg-theme-bg/40">
                  <div>
                    <Badge variant="neutral" size="sm">
                      {selectedFile.role}
                    </Badge>
                    <p className="font-mono text-xs font-semibold text-theme-text mt-2">
                      {selectedFile.path}
                    </p>
                    <p className="text-xs text-theme-text-secondary leading-relaxed mt-1.5">
                      {selectedFile.detail}
                    </p>
                  </div>
                  <div className="text-[11px] text-theme-text-muted font-mono border-t border-theme-border pt-2">
                    Manifests: package.json · pyproject.toml · go.mod · Cargo.toml
                  </div>
                </div>
              </div>
            </div>
          </MotionSectionReveal>
        </div>
      </section>

      {/* Band 2: Search & Cited Q&A */}
      <section className="py-16 lg:py-20 bg-theme-surface-alt/40">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <MotionSectionReveal className="lg:col-span-7 order-2 lg:order-1">
            <div className="rounded-xl border border-theme-border bg-theme-surface overflow-hidden shadow-xs p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-theme-border">
                <span className="text-xs font-semibold text-theme-text">
                  Citation existence check against pinned tree
                </span>
                <span className="text-[11px] font-mono text-theme-text-muted">sha: 5d80486</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {CITATION_SAMPLES.map((item) => {
                  const active = selectedCitation.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedCitation(item)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[44px] sm:min-h-0 rounded-md border text-xs font-mono transition-colors cursor-pointer ${
                        active
                          ? item.status === "exists"
                            ? "border-theme-green bg-theme-green-surface text-theme-green-text font-semibold"
                            : "border-theme-warning bg-theme-warning-surface text-theme-warning-text font-semibold"
                          : "border-theme-border bg-theme-surface-alt/50 text-theme-text hover:bg-theme-surface-alt"
                      }`}
                    >
                      {item.status === "exists" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{item.citation}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-theme-border bg-theme-bg/60 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-theme-text">
                    {selectedCitation.citation}
                  </span>
                  <Badge
                    variant={selectedCitation.status === "exists" ? "success" : "warning"}
                    size="sm"
                  >
                    {selectedCitation.status === "exists" ? "Path verified" : "Flagged missing"}
                  </Badge>
                </div>
                <p className="text-theme-text-secondary leading-relaxed">
                  {selectedCitation.summary}
                </p>
              </div>
            </div>
          </MotionSectionReveal>

          <MotionSectionReveal delay={0.05} className="lg:col-span-5 order-1 lg:order-2 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-theme-blue-text">
              Search &amp; Cited Q&amp;A
            </p>
            <h2 className="font-serif text-3xl sm:text-[2.15rem] font-medium tracking-[-0.025em] text-theme-text leading-[1.12]">
              Rank real AST symbols first. Verify cited file paths against the commit tree.
            </h2>
            <p className="text-[15px] text-theme-text-secondary leading-relaxed">
              Deterministic symbol search works offline with zero API keys. When you enable local
              Ollama or a BYO key, every cited path is checked to exist in the pinned commit tree —
              relevance is flagged for human review, never blindly guaranteed.
            </p>
            <Link
              href="/assistant?mode=sample"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 text-sm font-semibold text-theme-blue-text hover:underline"
            >
              <span>Inspect Sample Q&amp;A</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </MotionSectionReveal>
        </div>
      </section>

      {/* Band 3: Stack Trace & Verified Diffs */}
      <section className="py-16 lg:py-20">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <MotionSectionReveal className="lg:col-span-5 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-theme-purple">
              Stack Trace &amp; Verified Diffs
            </p>
            <h2 className="font-serif text-3xl sm:text-[2.15rem] font-medium tracking-[-0.025em] text-theme-text leading-[1.12]">
              Strip vendor noise and inspect unified diffs without touching your source files.
            </h2>
            <p className="text-[15px] text-theme-text-secondary leading-relaxed">
              Paste Node/V8 or Python tracebacks to filter framework frames, rank root-cause
              hypotheses against indexed code, and verify candidate unified diff hunks purely in
              memory.
            </p>
            <Link
              href="/debugging"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 text-sm font-semibold text-theme-blue-text hover:underline"
            >
              <span>Open Debugging Workbench</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </MotionSectionReveal>

          <MotionSectionReveal delay={0.05} className="lg:col-span-7">
            <div className="rounded-xl border border-theme-border bg-theme-surface overflow-hidden shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-theme-surface-alt border-b border-theme-border">
                <span className="text-xs font-semibold text-theme-text">
                  Culprit frame filter ({visibleFrames.length} shown)
                </span>
                <div className="inline-flex rounded-md border border-theme-border bg-theme-surface p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setHideVendor(true)}
                    className={`px-2.5 py-1 min-h-[36px] sm:min-h-0 rounded text-xs font-medium cursor-pointer transition-colors ${
                      hideVendor
                        ? "bg-theme-blue-surface text-theme-blue-text"
                        : "text-theme-text-muted hover:text-theme-text"
                    }`}
                  >
                    Vendor Filtered
                  </button>
                  <button
                    type="button"
                    onClick={() => setHideVendor(false)}
                    className={`px-2.5 py-1 min-h-[36px] sm:min-h-0 rounded text-xs font-medium cursor-pointer transition-colors ${
                      !hideVendor
                        ? "bg-theme-blue-surface text-theme-blue-text"
                        : "text-theme-text-muted hover:text-theme-text"
                    }`}
                  >
                    All Frames
                  </button>
                </div>
              </div>

              <div className="p-3.5 space-y-1.5 font-mono text-xs">
                {visibleFrames.map((frame) => (
                  <div
                    key={frame.loc}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border ${
                      frame.vendor
                        ? "border-theme-border bg-theme-surface-alt/50 text-theme-text-muted"
                        : "border-theme-teal/30 bg-theme-teal-surface/55 text-theme-text"
                    }`}
                  >
                    <span className="truncate">at {frame.fn}</span>
                    <span
                      className={
                        frame.vendor
                          ? "text-theme-text-muted text-[11px]"
                          : "text-theme-teal-text text-[11px] font-semibold"
                      }
                    >
                      {frame.loc}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </MotionSectionReveal>
        </div>
      </section>
    </div>
  );
};

export const BenchmarksAndLimitsSection: React.FC = () => (
  <section className="py-16 lg:py-20 border-t border-theme-border bg-theme-surface-alt/40">
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
      {/* Left: Clean static tabular-nums benchmark table */}
      <MotionSectionReveal className="lg:col-span-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-theme-teal-text">
              Full-Repo Benchmarks
            </p>
            <h2 className="font-serif text-2xl sm:text-[1.95rem] font-medium tracking-[-0.02em] text-theme-text mt-1">
              Measured Real-World Results
            </h2>
          </div>
          <a
            href="https://github.com/Mohit-Rocky-25/RepoPilot/blob/main/docs/benchmarks/REAL_WORLD_BENCHMARK_REPORT.md"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 text-xs font-semibold text-theme-blue-text hover:underline shrink-0"
          >
            <span>View full report</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Full repository benchmark results table"
          className="overflow-x-auto rounded-xl border border-theme-border bg-theme-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue"
        >
          <table className="w-full text-left text-xs border-collapse">
            <caption className="sr-only">
              Full-repository benchmark results across live commit-pinned GitHub tarballs and adversarial verification suites
            </caption>
            <thead className="bg-theme-surface-alt border-b border-theme-border text-theme-text-muted uppercase tracking-wider text-[11px]">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Suite
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Measured Result
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Real-World Scope
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme-border text-theme-text">
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold whitespace-nowrap">
                  Full-Corpus Retrieval
                </th>
                <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                  R@5 92.3% · MRR 0.810
                </td>
                <td className="px-4 py-3 text-theme-text-muted">
                  52 queries across 7 full repos (621 code files, 12,465 symbols)
                </td>
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold whitespace-nowrap">
                  Tree-sitter WASM Index
                </th>
                <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                  248.8/s (swr) · 180.1/s (flask)
                </td>
                <td className="px-4 py-3 text-theme-text-muted">
                  266 TS/JS files (1.07s) · 80 Py files (0.44s) from live tarballs
                </td>
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-theme-green-text shrink-0" />
                    <span>Stack Trace &amp; Culprit</span>
                  </span>
                </th>
                <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                  100% frames · 8/8 R@1
                </td>
                <td className="px-4 py-3 text-theme-text-muted">
                  10 messy traces (Node/ANSI, Py chained, Go, Rust, Java, C#)
                </td>
              </tr>
              <tr>
                <th scope="row" className="px-4 py-3 font-semibold whitespace-nowrap">
                  Citation &amp; Diff Guards
                </th>
                <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                  20/20 cit. · 15/16 diffs
                </td>
                <td className="px-4 py-3 text-theme-text-muted">
                  8 valid / 4 weak / 8 fake claims · 16 patch cases (fuzzFactor=1 limit)
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-[11.5px] text-theme-text-muted leading-relaxed">
          Measured via <code className="font-mono text-[11px]">npm run benchmark</code> against live
          commit-pinned tarballs (not mini fixtures). Does not measure live LLM prose quality or
          browser WebGL FPS.
        </p>
      </MotionSectionReveal>

      {/* Right: Honest scope & trade-offs panel */}
      <MotionSectionReveal delay={0.06} className="lg:col-span-5">
        <aside className="rounded-xl border border-theme-border bg-theme-surface p-5 space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-theme-purple">
              Honest Scope
            </p>
            <h2 className="font-serif text-2xl font-medium tracking-[-0.02em] text-theme-text mt-1">
              Where RepoPilot Is Not the Right Tool
            </h2>
          </div>

          <dl className="space-y-3 text-xs leading-relaxed">
            <div className="border-t border-theme-border pt-3">
              <dt className="font-semibold text-theme-text">
                Code editing &amp; commits (vs Aider)
              </dt>
              <dd className="text-theme-text-secondary mt-0.5">
                Strictly read-only. RepoPilot verifies candidate diffs in memory and exports patches
                for review — it never writes to disk or commits branches.
              </dd>
            </div>
            <div className="border-t border-theme-border pt-3">
              <dt className="font-semibold text-theme-text">
                Multi-repo &amp; enterprise search (vs Sourcegraph Cody)
              </dt>
              <dd className="text-theme-text-secondary mt-0.5">
                Single-repository scope capped at 25 MB / 1,500 files per browser session. No
                cross-repo fleet indexing.
              </dd>
            </div>
            <div className="border-t border-theme-border pt-3">
              <dt className="font-semibold text-theme-text">
                Full type-aware semantics (vs LSP / IDE compilers)
              </dt>
              <dd className="text-theme-text-secondary mt-0.5">
                Uses Tree-sitter WASM (TS/JS/Python) and lexical symbol heuristics (Go/Rust/Java),
                not a full compiler or language server.
              </dd>
            </div>
          </dl>
        </aside>
      </MotionSectionReveal>
    </div>
  </section>
);
