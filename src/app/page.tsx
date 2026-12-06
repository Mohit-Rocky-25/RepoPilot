"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Bug,
  CheckCircle2,
  Code2,
  Cpu,
  FileCode,
  FolderUp,
  GitBranch,
  GitCommit,
  GitCompare,
  History,
  Lock,
  MessageSquareCode,
  Network,
  ShieldCheck,
  Terminal,
  XCircle
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { AccentCard } from "@/components/ui/signature/AccentCard";
import { FourDots } from "@/components/ui/signature/FourDots";
import { clientFetch } from "@/lib/api";
import { openCookieSettingsModal } from "@/lib/cookieConsent";

export const dynamic = "force-dynamic";

type WorkbenchTabId = "explorer" | "qa" | "architecture" | "debug";
type IngestionMode = "github" | "local";
type LanguageSampleId = "ts" | "py" | "go";
type AiPrivacyMode = "offline" | "ollama" | "byo";
type ScopeTabId = "guarantees" | "limits";

const INSTANT_EXAMPLES = [
  { label: "vercel/swr", href: "/explore?owner=vercel&repo=swr" },
  { label: "pallets/flask", href: "/explore?owner=pallets&repo=flask" },
  { label: "gin-gonic/gin", href: "/explore?owner=gin-gonic&repo=gin" }
] as const;

const WORKBENCH_TABS: ReadonlyArray<{
  id: WorkbenchTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "explorer", label: "AST Explorer", icon: Code2 },
  { id: "qa", label: "Grounded Q&A", icon: MessageSquareCode },
  { id: "architecture", label: "Architecture Map", icon: Network },
  { id: "debug", label: "Diff & Trace", icon: Bug }
];

const DEMO_FILES = [
  {
    id: "use-swr",
    path: "src/core/use-swr.ts",
    lang: "TypeScript",
    symbols: ["useSWRHandler", "revalidate", "softRevalidate"],
    highlightLine: 4,
    lines: [
      "export const useSWRHandler = <Data, Error>(",
      "  _key: Key,",
      "  fetcher: Fetcher<Data> | null,",
      "  config: FullConfiguration",
      ") => {",
      "  const [key, keyArgs] = serialize(_key)",
      "  const reqDedupe = cache.get(key)?.dedupe ?? false",
      "  if (reqDedupe) return useCachedState(key)",
      "  return startRevalidation(key, fetcher, config)",
      "}"
    ]
  },
  {
    id: "serialize",
    path: "src/core/serialize.ts",
    lang: "TypeScript",
    symbols: ["serialize", "stableHash"],
    highlightLine: 2,
    lines: [
      "export const serialize = (key: Key): [string, ArgumentsTuple] => {",
      "  const resolved = typeof key === 'function' ? key() : key",
      "  if (!resolved) return ['', []]",
      "  const hash = Array.isArray(resolved)",
      "    ? stableHash(resolved)",
      "    : String(resolved)",
      "  return [hash, Array.isArray(resolved) ? resolved : [resolved]]",
      "}"
    ]
  },
  {
    id: "cache",
    path: "src/utils/cache.ts",
    lang: "TypeScript",
    symbols: ["initCache", "mutateCacheEntry"],
    highlightLine: 3,
    lines: [
      "export const initCache = <Data = any>(",
      "  provider: Cache<Data>,",
      "  options?: Partial<CacheOptions>",
      ") => {",
      "  const subscriptions = new Map<string, Callback[]>()",
      "  const set = (key: string, value: State<Data>) => {",
      "    provider.set(key, value)",
      "    notifySubscribers(subscriptions, key)",
      "  }",
      "  return { get: provider.get, set }",
      "}"
    ]
  }
] as const;

const ARCH_NODES = [
  {
    id: "entry",
    label: "Entry Point",
    file: "src/index.ts",
    role: "Public hook exports & default config bindings",
    deps: ["src/core/use-swr.ts"],
    symbols: ["default useSWR", "SWRConfig", "preload"]
  },
  {
    id: "hooks",
    label: "Core Revalidator",
    file: "src/core/use-swr.ts",
    role: "Deduplication window, focus/reconnect listeners & state sync",
    deps: ["src/core/serialize.ts", "src/utils/cache.ts"],
    symbols: ["useSWRHandler", "revalidate", "startRevalidation"]
  },
  {
    id: "serialize",
    label: "Key Serializer",
    file: "src/core/serialize.ts",
    role: "Deterministic tuple hashing for cache keys",
    deps: ["src/utils/hash.ts"],
    symbols: ["serialize", "stableHash"]
  },
  {
    id: "cache",
    label: "Cache Engine",
    file: "src/utils/cache.ts",
    role: "Scoped Map adapter and key subscriber broadcasting",
    deps: [],
    symbols: ["initCache", "mutateCacheEntry"]
  }
] as const;

const LANGUAGE_SAMPLES: Record<
  LanguageSampleId,
  {
    name: string;
    repo: string;
    benchmark: string;
    symbolsSummary: string;
    snippet: string;
    extracted: string[];
  }
> = {
  ts: {
    name: "TypeScript / TSX",
    repo: "vercel/swr",
    benchmark: "18.70 ms · 160.43 files/sec",
    symbolsSummary: "7 AST symbols across 3 core files",
    snippet: "export const useSWRHandler = <Data>(key: Key, fetcher: Fetcher<Data>) => ...",
    extracted: ["fn useSWRHandler", "fn serialize", "fn initCache"]
  },
  py: {
    name: "Python",
    repo: "pallets/flask",
    benchmark: "19.57 ms · 153.29 files/sec",
    symbolsSummary: "12 AST symbols across 3 core files",
    snippet: "class Flask(App): def full_dispatch_request(self) -> Response:",
    extracted: ["class Flask", "method dispatch_request", "fn url_for"]
  },
  go: {
    name: "Go",
    repo: "gin-gonic/gin",
    benchmark: "Tree-sitter WASM + regex fallback",
    symbolsSummary: "Route handlers, structs & middleware chains",
    snippet: "func (engine *Engine) ServeHTTP(w http.ResponseWriter, req *http.Request)",
    extracted: ["struct Engine", "method ServeHTTP", "fn Default"]
  }
};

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

  // Interactive UI states
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>("explorer");
  const [selectedDemoFileId, setSelectedDemoFileId] = useState<string>("use-swr");
  const [strictGrounding, setStrictGrounding] = useState<boolean>(true);
  const [selectedArchNodeId, setSelectedArchNodeId] = useState<string>("hooks");
  const [diffVerified, setDiffVerified] = useState<boolean>(true);

  // Bento box interactive controls
  const [ingestionMode, setIngestionMode] = useState<IngestionMode>("github");
  const [langSample, setLangSample] = useState<LanguageSampleId>("ts");
  const [aiMode, setAiMode] = useState<AiPrivacyMode>("offline");
  const [scopeTab, setScopeTab] = useState<ScopeTabId>("guarantees");

  const activeDemoFile = DEMO_FILES.find((f) => f.id === selectedDemoFileId) || DEMO_FILES[0];
  const activeArchNode = ARCH_NODES.find((n) => n.id === selectedArchNodeId) || ARCH_NODES[1];
  const activeLanguage = LANGUAGE_SAMPLES[langSample];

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

  const handleWorkbenchTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = WORKBENCH_TABS.findIndex((t) => t.id === activeTab);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveTab(WORKBENCH_TABS[(idx + 1) % WORKBENCH_TABS.length].id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab(WORKBENCH_TABS[(idx - 1 + WORKBENCH_TABS.length) % WORKBENCH_TABS.length].id);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveTab(WORKBENCH_TABS[0].id);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveTab(WORKBENCH_TABS[WORKBENCH_TABS.length - 1].id);
    }
  };

  const handleFocusImport = () => {
    repoInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    repoInputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="bg-theme-bg text-theme-text">
      {/* Section 1: Hero + Interactive Workbench */}
      <section className="relative border-b border-theme-border bg-theme-bg">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 sm:pt-14 sm:pb-20">
          {/* Top Hero Copy + Import Bar */}
          <div className="max-w-3xl mx-auto text-center space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-theme-surface border border-theme-border shadow-xs text-xs font-medium text-theme-text-muted max-w-full">
              <FourDots size="sm" />
              <span className="truncate">Commit-Pinned Codebase Intelligence</span>
              <span className="text-theme-border hidden sm:inline">·</span>
              <span className="text-theme-green-text font-semibold shrink-0">Read-Only</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-theme-text leading-[1.12]">
              Explore any codebase interactively at an exact commit.
            </h1>

            <p className="text-base sm:text-lg text-theme-text-muted leading-relaxed max-w-2xl mx-auto">
              Import a public GitHub repository or open a local folder directly in your browser.
              Navigate Tree-sitter symbols, inspect module dependencies, and verify grounded answers
              and diffs with zero server execution.
            </p>

            {/* Primary Repository Command Form */}
            <form onSubmit={handleHeroImport} noValidate className="pt-2 space-y-2.5 text-left">
              <label htmlFor="hero-repo-url" className="sr-only">
                Public GitHub repository URL or owner and repository name
              </label>

              <div className="p-2 rounded-2xl bg-theme-surface border border-theme-border shadow-card flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 flex items-center">
                  <Terminal
                    aria-hidden="true"
                    className="w-4 h-4 text-theme-text-dim absolute left-3.5 pointer-events-none"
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
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 bg-transparent text-sm font-mono text-theme-text placeholder:text-theme-text-dim focus:outline-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    onClick={() => setIsImportModalOpen(true)}
                    icon={<FolderUp className="w-4 h-4 text-theme-text-muted" />}
                    className="min-h-[44px]"
                  >
                    Local Folder
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isLoading={loading}
                    icon={!loading ? <ArrowRight className="w-4 h-4" /> : undefined}
                    className="min-h-[44px]"
                  >
                    Explore Repository
                  </Button>
                </div>
              </div>

              {error ? (
                <p
                  id="hero-repo-error"
                  role="alert"
                  className="text-sm text-theme-danger-text bg-theme-danger-surface border border-theme-red/30 rounded-xl px-3.5 py-2"
                >
                  {error}
                </p>
              ) : (
                <p id="hero-repo-hint" className="sr-only">
                  Enter a public GitHub URL or owner/repo name to open it in RepoPilot Explorer.
                </p>
              )}
            </form>

            {/* Instant Launch Chips + Active Session Bar */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <span className="text-xs font-medium text-theme-text-dim mr-1">Instant examples:</span>
              {INSTANT_EXAMPLES.map((example) => (
                <Link
                  key={example.label}
                  href={example.href}
                  className="inline-flex items-center px-3 py-1.5 min-h-[36px] rounded-lg bg-theme-surface border border-theme-border hover:border-theme-blue/50 hover:text-theme-blue font-mono text-xs text-theme-text-muted transition-colors"
                >
                  {example.label}
                </Link>
              ))}
              <Link
                href="/assistant?mode=sample"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-theme-blue-surface border border-theme-blue/30 text-xs font-semibold text-theme-blue hover:bg-theme-blue/15 transition-colors"
              >
                <MessageSquareCode className="w-3.5 h-3.5" />
                Sample Q&amp;A
              </Link>
            </div>

            {(currentRepo || recentRepos.length > 0) && (
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
                {currentRepo && (
                  <Link
                    href="/explore"
                    className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[36px] rounded-lg bg-theme-surface border border-theme-blue/40 text-theme-text hover:bg-theme-surface-alt transition-colors"
                  >
                    <GitBranch className="w-3.5 h-3.5 text-theme-blue" />
                    <span className="text-theme-text-muted">Active:</span>
                    <span className="font-mono font-semibold">{currentRepo.fullName}</span>
                    <span className="text-theme-blue font-semibold">Resume →</span>
                  </Link>
                )}
                {recentRepos.slice(0, 3).map((repo) => (
                  <Link
                    key={`${repo.fullName}@${repo.selectedRevision || repo.defaultBranch}`}
                    href={`/explore?owner=${encodeURIComponent(repo.owner)}&repo=${encodeURIComponent(repo.repo)}`}
                    onClick={() => saveRecentRepo(repo)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-theme-surface-alt border border-theme-border-subtle hover:border-theme-border font-mono text-theme-text-muted hover:text-theme-text transition-colors"
                  >
                    <History className="w-3 h-3 text-theme-text-dim" />
                    <span>{repo.fullName}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Interactive Product Workbench Preview */}
          <div className="mt-10 sm:mt-12 rounded-2xl border border-theme-border bg-theme-surface shadow-elevated overflow-hidden">
            {/* Workbench Header + Accessible Single-Row Tablist */}
            <div className="border-b border-theme-border bg-theme-surface-alt/70 px-3 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Interactive RepoPilot workbench preview"
                onKeyDown={handleWorkbenchTabKeyDown}
                className="flex items-center overflow-x-auto no-scrollbar -mb-px"
              >
                {WORKBENCH_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isSelected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      id={`workbench-tab-${tab.id}`}
                      aria-selected={isSelected}
                      tabIndex={isSelected ? 0 : -1}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative shrink-0 inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[48px] text-xs sm:text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                        isSelected
                          ? "border-theme-blue text-theme-text"
                          : "border-transparent text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${isSelected ? "text-theme-blue" : "text-theme-text-dim"}`} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="hidden md:flex items-center gap-2 py-2 text-xs font-mono text-theme-text-muted shrink-0">
                <Lock className="w-3.5 h-3.5 text-theme-green-text" />
                <span>vercel/swr @ a1b2c3d</span>
                <span className="px-2 py-0.5 rounded bg-theme-green-surface text-theme-green-text font-sans font-semibold">
                  Interactive Preview
                </span>
              </div>
            </div>

            {/* Tab Panel 1: Interactive AST Explorer */}
            {activeTab === "explorer" && (
              <div
                role="tabpanel"
                id="workbench-panel-explorer"
                aria-labelledby="workbench-tab-explorer"
                className="grid grid-cols-1 lg:grid-cols-12"
              >
                {/* Interactive File Tree & Symbols Sidebar */}
                <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-theme-border p-4 bg-theme-surface space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold uppercase tracking-wider text-theme-text-dim">
                      Select File to Inspect
                    </span>
                    <span className="font-mono text-theme-green-text">18.70 ms</span>
                  </div>

                  <div className="space-y-1.5">
                    {DEMO_FILES.map((file) => {
                      const active = file.id === activeDemoFile.id;
                      return (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() => setSelectedDemoFileId(file.id)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            active
                              ? "bg-theme-blue-surface border-theme-blue/40 text-theme-text"
                              : "bg-theme-surface-alt/50 border-theme-border-subtle text-theme-text-muted hover:text-theme-text hover:border-theme-border"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 font-mono truncate">
                            <FileCode className={`w-3.5 h-3.5 shrink-0 ${active ? "text-theme-blue" : "text-theme-text-dim"}`} />
                            <span className="truncate">{file.path}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded bg-theme-surface border border-theme-border text-theme-text-dim">
                            {file.symbols.length} sym
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-theme-border-subtle space-y-2">
                    <div className="text-xs font-semibold text-theme-text-dim uppercase tracking-wider">
                      Tree-sitter AST Symbols
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeDemoFile.symbols.map((sym) => (
                        <span
                          key={sym}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-theme-surface-alt border border-theme-border font-mono text-[11px] text-theme-text"
                        >
                          <Cpu className="w-3 h-3 text-theme-blue" />
                          {sym}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Line-Numbered Code Preview */}
                <div className="lg:col-span-8 flex flex-col bg-theme-code-bg text-theme-code-text">
                  <div className="px-4 py-2.5 border-b border-theme-border/30 flex items-center justify-between text-xs font-mono">
                    <span className="truncate">{activeDemoFile.path}</span>
                    <span className="text-theme-code-comment shrink-0">{activeDemoFile.lang}</span>
                  </div>
                  <div className="p-4 font-mono text-xs sm:text-[13px] leading-relaxed overflow-x-auto flex-1">
                    {activeDemoFile.lines.map((line, i) => {
                      const lineNum = i + 1;
                      const isHighlighted = lineNum === activeDemoFile.highlightLine;
                      return (
                        <div
                          key={lineNum}
                          className={`flex gap-4 px-2 py-0.5 rounded ${
                            isHighlighted ? "bg-theme-blue/20" : ""
                          }`}
                        >
                          <span className="w-5 text-right select-none text-theme-code-comment shrink-0">
                            {lineNum}
                          </span>
                          <span className="whitespace-pre">{line}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="px-4 py-3 bg-theme-surface border-t border-theme-border flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-theme-text-muted">
                      Parsed locally in IndexedDB with zero remote execution.
                    </span>
                    <Link
                      href="/explore?owner=vercel&repo=swr"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-theme-blue hover:underline underline-offset-4"
                    >
                      Open vercel/swr in full Explorer
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {/* Tab Panel 2: Interactive Grounded Q&A */}
            {activeTab === "qa" && (
              <div
                role="tabpanel"
                id="workbench-panel-qa"
                aria-labelledby="workbench-tab-qa"
                className="p-5 sm:p-6 space-y-5 bg-theme-surface"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-theme-text-dim">
                      Prompt · vercel/swr @ a1b2c3d
                    </span>
                    <h3 className="text-base font-semibold text-theme-text">
                      &ldquo;How does SWR deduplicate concurrent fetches for the same cache key?&rdquo;
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => setStrictGrounding((v) => !v)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 min-h-[38px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      strictGrounding
                        ? "bg-theme-green-surface border-theme-green/30 text-theme-green-text"
                        : "bg-theme-warning-surface border-theme-yellow/40 text-theme-warning-text"
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {strictGrounding ? "Citation Verifier: Active" : "Showing Guarded Stripping"}
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <div className="lg:col-span-7 rounded-xl border border-theme-border bg-theme-surface-alt/50 p-4 space-y-3 text-sm text-theme-text leading-relaxed">
                    <p>
                      Keys are normalized with{" "}
                      <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-theme-surface border border-theme-border text-theme-blue">
                        serialize(_key)
                      </code>{" "}
                      into a deterministic hash string before revalidation checks the active timestamp
                      window inside{" "}
                      <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-theme-surface border border-theme-border text-theme-blue">
                        useSWRHandler
                      </code>
                      .
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-green-surface border border-theme-green/30 font-mono text-xs text-theme-green-text">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        src/core/use-swr.ts:L7
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-green-surface border border-theme-green/30 font-mono text-xs text-theme-green-text">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        src/core/serialize.ts:L4
                      </span>
                      {!strictGrounding && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-danger-surface border border-theme-red/30 font-mono text-xs text-theme-danger-text line-through">
                          <XCircle className="w-3.5 h-3.5" />
                          src/legacy/dedupe-old.ts (stripped: absent in SHA)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-5 rounded-xl border border-theme-border bg-theme-surface p-4 space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-theme-text-dim">
                      Evidence Verification
                    </div>
                    <p className="text-xs text-theme-text-muted leading-relaxed">
                      Every referenced file path is validated against the pinned repository tree.
                      Paths absent from the commit are flagged or stripped automatically.
                    </p>
                    <Link href="/assistant?mode=sample" className="block">
                      <Button variant="primary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />} className="w-full">
                        Try Interactive Sample Q&amp;A
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {/* Tab Panel 3: Interactive Architecture Map */}
            {activeTab === "architecture" && (
              <div
                role="tabpanel"
                id="workbench-panel-architecture"
                aria-labelledby="workbench-tab-architecture"
                className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 bg-theme-surface items-center"
              >
                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {ARCH_NODES.map((node) => {
                    const active = node.id === activeArchNode.id;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => setSelectedArchNodeId(node.id)}
                        className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? "bg-theme-blue-surface border-theme-blue/50 shadow-xs"
                            : "bg-theme-surface-alt/50 border-theme-border hover:border-theme-blue/40"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-semibold uppercase tracking-wider text-theme-blue">
                            {node.label}
                          </span>
                          <GitCommit className="w-3.5 h-3.5 text-theme-text-dim" />
                        </div>
                        <div className="font-mono text-xs font-semibold text-theme-text truncate">
                          {node.file}
                        </div>
                        <div className="mt-1.5 text-xs text-theme-text-muted line-clamp-2">
                          {node.role}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="lg:col-span-5 rounded-xl border border-theme-border bg-theme-surface-alt/60 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-theme-text-dim">
                      Selected Module Inspector
                    </span>
                    <span className="font-mono text-xs text-theme-blue">{activeArchNode.file}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-theme-text-muted leading-relaxed">
                    {activeArchNode.role}
                  </p>
                  <div className="space-y-1.5 text-xs">
                    <div className="font-semibold text-theme-text">Exported symbols:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeArchNode.symbols.map((s) => (
                        <span
                          key={s}
                          className="px-2 py-0.5 rounded bg-theme-surface border border-theme-border font-mono text-[11px]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-theme-text">Imports:</div>
                    <div className="font-mono text-theme-text-muted">
                      {activeArchNode.deps.length > 0 ? activeArchNode.deps.join(", ") : "Leaf cache utility (no internal imports)"}
                    </div>
                  </div>
                  <Link href="/architecture" className="block pt-1">
                    <Button variant="secondary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />} className="w-full">
                      Open Full Architecture Map
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            {/* Tab Panel 4: Interactive Diff & Trace Debugger */}
            {activeTab === "debug" && (
              <div
                role="tabpanel"
                id="workbench-panel-debug"
                aria-labelledby="workbench-tab-debug"
                className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 bg-theme-surface"
              >
                <div className="lg:col-span-5 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-theme-text-dim">
                    Parsed Stack Frames
                  </div>
                  <div className="rounded-xl border border-theme-red/30 bg-theme-danger-surface p-3 font-mono text-xs text-theme-danger-text">
                    TypeError: Cannot read properties of undefined (reading &apos;dedupe&apos;)
                  </div>
                  <div className="space-y-1.5 font-mono text-xs">
                    <div className="px-3 py-2 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text">
                      at useSWRHandler (src/core/use-swr.ts:7)
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text-muted">
                      at initCache (src/utils/cache.ts:6)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDiffVerified((v) => !v)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-blue text-xs font-semibold text-theme-text transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <GitCompare className="w-4 h-4 text-theme-blue" />
                    {diffVerified ? "Simulate Hunk Mismatch Check" : "Verify Unified Diff Patch"}
                  </button>
                </div>

                <div className="lg:col-span-7 rounded-xl border border-theme-border overflow-hidden flex flex-col bg-theme-code-bg text-theme-code-text">
                  <div className="px-4 py-2.5 border-b border-theme-border/30 flex items-center justify-between text-xs font-mono">
                    <span>src/core/use-swr.ts @@ -6,2 +6,2 @@</span>
                    <span
                      className={`px-2 py-0.5 rounded font-sans font-semibold ${
                        diffVerified
                          ? "bg-theme-green-surface text-theme-green-text"
                          : "bg-theme-warning-surface text-theme-warning-text"
                      }`}
                    >
                      {diffVerified ? "Deterministic Match · Valid" : "Fuzzy Offset Detected"}
                    </span>
                  </div>
                  <div className="p-4 font-mono text-xs space-y-1 overflow-x-auto flex-1">
                    <div className="text-theme-code-comment">
                      {" "}
                      const [key, keyArgs] = serialize(_key)
                    </div>
                    <div className="bg-theme-danger-surface text-theme-danger-text px-2 py-0.5 rounded">
                      - const reqDedupe = cache.get(key).dedupe
                    </div>
                    <div className="bg-theme-green-surface text-theme-green-text px-2 py-0.5 rounded">
                      + const reqDedupe = cache.get(key)?.dedupe ?? false
                    </div>
                  </div>
                  <div className="px-4 py-2.5 bg-theme-surface border-t border-theme-border flex items-center justify-between">
                    <span className="text-xs text-theme-text-muted">Read-only diff validation</span>
                    <Link
                      href="/debugging"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-theme-blue hover:underline underline-offset-4"
                    >
                      Open Debugger Workspace
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Interactive Bento Modules */}
      <section className="py-16 sm:py-20 bg-theme-bg border-b border-theme-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-theme-text">
              Interactive capabilities, transparent engineering.
            </h2>
            <p className="text-sm sm:text-base text-theme-text-muted leading-relaxed">
              Every module is built to inspect real repositories cleanly in your browser—inspect how
              ingestion, symbol extraction, AI boundaries, and scope limits work below.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Bento Box 1: Dual Ingestion Interactive Switcher (7 cols) */}
            <AccentCard accent="blue" className="lg:col-span-7 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-theme-blue">
                      01 · Dual Ingestion
                    </span>
                    <h3 className="text-lg font-bold text-theme-text">
                      GitHub Commit Pinning or Browser-Only Local Folders
                    </h3>
                  </div>

                  <div className="inline-flex rounded-xl bg-theme-surface-alt border border-theme-border p-1">
                    <button
                      type="button"
                      onClick={() => setIngestionMode("github")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        ingestionMode === "github"
                          ? "bg-theme-surface text-theme-text shadow-xs"
                          : "text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      GitHub SHA
                    </button>
                    <button
                      type="button"
                      onClick={() => setIngestionMode("local")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        ingestionMode === "local"
                          ? "bg-theme-surface text-theme-text shadow-xs"
                          : "text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      Local Folder
                    </button>
                  </div>
                </div>

                {ingestionMode === "github" ? (
                  <div className="rounded-xl bg-theme-surface-alt/70 border border-theme-border p-4 space-y-2.5 text-sm">
                    <div className="font-mono text-xs text-theme-blue flex items-center gap-2">
                      <GitCommit className="w-4 h-4" />
                      <span>HEAD → resolved immutable SHA snapshot</span>
                    </div>
                    <p className="text-xs sm:text-sm text-theme-text-muted leading-relaxed">
                      Every public repository URL resolves to an exact commit hash before indexing so
                      symbol references, line numbers, and diffs never drift beneath your feet.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl bg-theme-surface-alt/70 border border-theme-border p-4 space-y-2.5 text-sm">
                    <div className="font-mono text-xs text-theme-green-text flex items-center gap-2">
                      <FolderUp className="w-4 h-4" />
                      <span>webkitdirectory → IndexedDB (0 bytes uploaded)</span>
                    </div>
                    <p className="text-xs sm:text-sm text-theme-text-muted leading-relaxed">
                      Open unreleased private projects or local checkouts directly from disk. Files
                      stay strictly in your browser&apos;s IndexedDB and are never sent to a server.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-theme-border-subtle">
                <span className="text-xs text-theme-text-muted">
                  Ready for GitHub URLs, owner/repo shortcuts, or local directories
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsImportModalOpen(true)}
                  icon={<ArrowRight className="w-3.5 h-3.5" />}
                >
                  Open Import Dialog
                </Button>
              </div>
            </AccentCard>

            {/* Bento Box 2: Language & WASM AST Switcher (5 cols) */}
            <AccentCard accent="green" className="lg:col-span-5 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-theme-green-text">
                    02 · Tree-sitter WASM + TF-IDF
                  </span>
                  <h3 className="text-lg font-bold text-theme-text">
                    Multi-Language Symbol Extraction
                  </h3>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(["ts", "py", "go"] as const).map((langKey) => {
                    const selected = langSample === langKey;
                    return (
                      <button
                        key={langKey}
                        type="button"
                        onClick={() => setLangSample(langKey)}
                        className={`px-3 py-1.5 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? "bg-theme-green-surface border-theme-green/40 text-theme-green-text"
                            : "bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text"
                        }`}
                      >
                        {LANGUAGE_SAMPLES[langKey].name}
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-xl bg-theme-code-bg text-theme-code-text p-3.5 font-mono text-xs space-y-2">
                  <div className="flex items-center justify-between text-theme-code-comment">
                    <span>{activeLanguage.repo}</span>
                    <span className="text-theme-green-text">{activeLanguage.benchmark}</span>
                  </div>
                  <div className="truncate">{activeLanguage.snippet}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {activeLanguage.extracted.map((item) => (
                      <span
                        key={item}
                        className="px-2 py-0.5 rounded bg-theme-surface/10 border border-theme-border/30 text-[11px]"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="text-xs text-theme-text-muted pt-2 border-t border-theme-border-subtle">
                {activeLanguage.symbolsSummary}
              </div>
            </AccentCard>

            {/* Bento Box 3: AI & Privacy Modes (5 cols) */}
            <AccentCard accent="yellow" className="lg:col-span-5 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-theme-warning-text">
                    03 · Privacy &amp; AI Control
                  </span>
                  <h3 className="text-lg font-bold text-theme-text">
                    Zero Server Key Storage
                  </h3>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "offline", label: "Offline" },
                      { id: "ollama", label: "Ollama" },
                      { id: "byo", label: "BYO Key" }
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAiMode(item.id)}
                      className={`py-2 px-2 min-h-[38px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        aiMode === item.id
                          ? "bg-theme-warning-surface border-theme-yellow/50 text-theme-warning-text"
                          : "bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="rounded-xl bg-theme-surface-alt/70 border border-theme-border p-3.5 text-xs sm:text-sm text-theme-text-muted leading-relaxed">
                  {aiMode === "offline" &&
                    "Uses deterministic TF-IDF search, Tree-sitter AST navigation, and heuristic code answers without any external LLM call."}
                  {aiMode === "ollama" &&
                    "Connect directly from your browser to a local Ollama model (localhost:11434) for completely air-gapped natural language Q&A."}
                  {aiMode === "byo" &&
                    "Supply your own Gemini, OpenAI, or Anthropic key in browser session settings—never logged or persisted server-side."}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-theme-border-subtle text-xs">
                <Link href="/settings" className="font-semibold text-theme-blue hover:underline underline-offset-4">
                  Configure AI &amp; Tokens →
                </Link>
                <button
                  type="button"
                  onClick={openCookieSettingsModal}
                  className="font-medium text-theme-text-muted hover:text-theme-text cursor-pointer"
                >
                  Cookie Settings
                </button>
              </div>
            </AccentCard>

            {/* Bento Box 4: Honest Scope & Limitations Comparator (7 cols) */}
            <AccentCard accent="red" className="lg:col-span-7 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-theme-danger-text">
                      04 · Honest Engineering Scope
                    </span>
                    <h3 className="text-lg font-bold text-theme-text">
                      Verified Guarantees vs. Intentional Boundaries
                    </h3>
                  </div>

                  <div className="inline-flex rounded-xl bg-theme-surface-alt border border-theme-border p-1">
                    <button
                      type="button"
                      onClick={() => setScopeTab("guarantees")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        scopeTab === "guarantees"
                          ? "bg-theme-surface text-theme-text shadow-xs"
                          : "text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      What It Guarantees
                    </button>
                    <button
                      type="button"
                      onClick={() => setScopeTab("limits")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        scopeTab === "limits"
                          ? "bg-theme-surface text-theme-text shadow-xs"
                          : "text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      Honest Limits
                    </button>
                  </div>
                </div>

                {scopeTab === "guarantees" ? (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-theme-text-muted">
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-theme-green-text shrink-0 mt-0.5" />
                      <span>Citations are verified to exist inside the pinned commit tree before rendering.</span>
                    </li>
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-theme-green-text shrink-0 mt-0.5" />
                      <span>Strict read-only exploration—zero automated PRs, pushes, or filesystem mutations.</span>
                    </li>
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-theme-green-text shrink-0 mt-0.5" />
                      <span>Deterministic unified diff checking validated across clean, fuzzy &amp; invalid fixtures.</span>
                    </li>
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-theme-green-text shrink-0 mt-0.5" />
                      <span>Works offline via heuristic indexing and browser IndexedDB caching.</span>
                    </li>
                  </ul>
                ) : (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-theme-text-muted">
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <XCircle className="w-4 h-4 text-theme-danger-text shrink-0 mt-0.5" />
                      <span>Uses Tree-sitter syntax parsing and regex—not a full compiler or type-checking LSP.</span>
                    </li>
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <XCircle className="w-4 h-4 text-theme-danger-text shrink-0 mt-0.5" />
                      <span>Does not run untrusted repository unit tests inside hosted cloud sandboxes.</span>
                    </li>
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <XCircle className="w-4 h-4 text-theme-danger-text shrink-0 mt-0.5" />
                      <span>Public GitHub API unauthenticated quota is rate-limited; sign in or use local folders for heavy runs.</span>
                    </li>
                    <li className="p-3 rounded-xl bg-theme-surface-alt/60 border border-theme-border flex items-start gap-2.5">
                      <XCircle className="w-4 h-4 text-theme-danger-text shrink-0 mt-0.5" />
                      <span>Citation path existence is verified; semantic relevance is flagged, never blindly assumed.</span>
                    </li>
                  </ul>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-theme-border-subtle text-xs">
                <span className="text-theme-text-muted">Full architecture &amp; threat model documented</span>
                <Link href="/docs" className="font-semibold text-theme-blue hover:underline underline-offset-4">
                  Read Docs →
                </Link>
              </div>
            </AccentCard>
          </div>
        </div>
      </section>

      {/* Section 3: System Benchmarks */}
      <section className="py-16 sm:py-20 bg-theme-bg border-b border-theme-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2
                id="benchmarks-heading"
                className="text-2xl sm:text-3xl font-bold tracking-tight text-theme-text"
              >
                System Benchmarks
              </h2>
              <p className="mt-1.5 text-sm text-theme-text-muted">
                Measured locally on real repositories and deterministic unified diff verification fixtures.
              </p>
            </div>
            <a
              href="https://github.com/Mohit-Rocky-25/RepoPilot/actions"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-theme-blue hover:underline underline-offset-4 shrink-0"
            >
              Inspect GitHub Actions CI
              <ArrowUpRight className="w-4 h-4" />
            </a>
          </div>

          <Card variant="default" className="overflow-hidden">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="benchmarks-heading"
              className="overflow-x-auto focus:outline-none focus:ring-2 focus:ring-theme-blue/40"
            >
              <table className="w-full text-left border-collapse">
                <caption className="sr-only">
                  Measured Tree-sitter WASM throughput and deterministic unified diff verifier accuracy
                </caption>
                <thead>
                  <tr className="border-b border-theme-border bg-theme-surface-alt/70 text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-theme-text-dim">
                    <th scope="col" className="px-3 sm:px-5 py-3.5">
                      Component
                    </th>
                    <th scope="col" className="px-3 sm:px-5 py-3.5">
                      Measured Result
                    </th>
                    <th scope="col" className="px-3 sm:px-5 py-3.5">
                      Scope
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-border text-xs sm:text-sm">
                  <tr className="hover:bg-theme-surface-alt/40 transition-colors">
                    <td className="px-3 sm:px-5 py-4 font-semibold text-theme-text">
                      Tree-sitter WASM (pallets/flask)
                    </td>
                    <td className="px-3 sm:px-5 py-4 font-mono text-theme-green-text">
                      19.57 ms · 153.29 files/sec
                    </td>
                    <td className="px-3 sm:px-5 py-4 text-theme-text-muted">
                      12 AST symbols (3 core Python files)
                    </td>
                  </tr>
                  <tr className="hover:bg-theme-surface-alt/40 transition-colors">
                    <td className="px-3 sm:px-5 py-4 font-semibold text-theme-text">
                      Tree-sitter WASM (vercel/swr)
                    </td>
                    <td className="px-3 sm:px-5 py-4 font-mono text-theme-green-text">
                      18.70 ms · 160.43 files/sec
                    </td>
                    <td className="px-3 sm:px-5 py-4 text-theme-text-muted">
                      7 AST symbols (3 core TypeScript files)
                    </td>
                  </tr>
                  <tr className="hover:bg-theme-surface-alt/40 transition-colors">
                    <td className="px-3 sm:px-5 py-4 font-semibold text-theme-text">
                      Deterministic Unified Diff Verifier
                    </td>
                    <td className="px-3 sm:px-5 py-4 font-mono text-theme-blue">
                      100% accuracy (4/4 fixtures)
                    </td>
                    <td className="px-3 sm:px-5 py-4 text-theme-text-muted">
                      Clean, fuzzy, mismatch &amp; invalid diff fixtures
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </section>

      {/* Section 4: Focused Launch CTA */}
      <section className="py-14 sm:py-16 bg-theme-bg">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <Card variant="elevated" className="p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="text-2xl font-bold tracking-tight text-theme-text">
                Start exploring a real repository.
              </h2>
              <p className="text-sm sm:text-base text-theme-text-muted leading-relaxed">
                Paste any public GitHub URL, load a local project directory, or inspect an offline
                sample workspace immediately.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button
                type="button"
                variant="primary"
                size="lg"
                onClick={handleFocusImport}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Import Repository
              </Button>
              <Link href="/assistant?mode=sample">
                <Button type="button" variant="secondary" size="lg">
                  Sample Q&amp;A
                </Button>
              </Link>
              <Link href="/docs">
                <Button type="button" variant="outline" size="lg">
                  Docs
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-theme-border bg-theme-surface/70">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-theme-text-muted">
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
