"use client";

import React, { Suspense, useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Cpu,
  Layers,
  FileCode,
  FolderTree,
  Folder,
  FileText,
  Box,
  AlertCircle,
  Loader2,
  Code,
  Copy,
  Check,
  RefreshCw,
  GitCommit,
  Network,
  GitBranch,
  Download,
  Printer,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  ArrowUpRight,
  ExternalLink
} from "lucide-react";
import dynamic from "next/dynamic";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { copyTextToClipboard } from "@/lib/clipboard";

const ArchitectureMap3D = dynamic(
  () => import("@/components/architecture/ArchitectureMap3D").then((m) => m.ArchitectureMap3D),
  {
    ssr: false,
    loading: () => (
      <div className="h-[550px] flex items-center justify-center border border-theme-border rounded-xl bg-theme-surface text-xs font-mono text-theme-text-muted gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-theme-blue" />
        <span>Initializing spatial architecture engine...</span>
      </div>
    )
  }
);

const FolderMapView = dynamic(
  () => import("@/components/architecture/FolderMapView").then((m) => m.FolderMapView),
  { ssr: false }
);

const MermaidViewer = dynamic(
  () => import("@/components/architecture/MermaidViewer").then((m) => m.MermaidViewer),
  {
    ssr: false,
    loading: () => (
      <div className="h-[400px] flex items-center justify-center border border-theme-border rounded-xl bg-theme-surface text-xs font-mono text-theme-text-muted gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-theme-blue" />
        <span>Rendering module diagram...</span>
      </div>
    )
  }
);

import type { ArchitectureSummary, ArchitectureGraph } from "@repopilot/core";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import { clientFetch } from "@/lib/api";
import {
  generateMarkdownReport,
  downloadMarkdownReport,
  printOrSavePdfReport,
  calculateHealthScore
} from "@/lib/reportGenerator";

function getRegistryLink(depName: string, manifestFiles: string[], primaryLanguage?: string): { href: string; registry: string } {
  const lowerManifests = manifestFiles.map((m) => m.toLowerCase());
  const lang = (primaryLanguage || "").toLowerCase();

  if (lowerManifests.some((m) => m.endsWith("package.json")) || lang.includes("typescript") || lang.includes("javascript")) {
    return { href: `https://www.npmjs.com/package/${encodeURIComponent(depName)}`, registry: "npm" };
  }
  if (lowerManifests.some((m) => m.endsWith("pyproject.toml") || m.endsWith("requirements.txt") || m.endsWith("setup.py")) || lang.includes("python")) {
    return { href: `https://pypi.org/project/${encodeURIComponent(depName)}/`, registry: "PyPI" };
  }
  if (lowerManifests.some((m) => m.endsWith("go.mod")) || lang === "go") {
    return { href: `https://pkg.go.dev/${encodeURIComponent(depName).replace(/%2F/g, "/")}`, registry: "pkg.go.dev" };
  }
  if (lowerManifests.some((m) => m.endsWith("cargo.toml")) || lang.includes("rust")) {
    return { href: `https://crates.io/crates/${encodeURIComponent(depName)}`, registry: "crates.io" };
  }
  return {
    href: `https://www.google.com/search?q=${encodeURIComponent(`${depName} ${primaryLanguage || ""} package`)}`,
    registry: "search"
  };
}

function ArchitecturePageContent() {
  const searchParams = useSearchParams();
  const ownerParam = searchParams.get("owner");
  const repoParam = searchParams.get("repo");
  const shaParam = searchParams.get("sha");
  const { currentRepo, files, setFiles, saveRecentRepo, setIsImportModalOpen } = useRepository();

  // Auto-connect when opened directly via /architecture?owner=x&repo=y(&sha=z)
  useEffect(() => {
    if (ownerParam && repoParam) {
      if (
        !currentRepo ||
        currentRepo.owner !== ownerParam ||
        currentRepo.repo !== repoParam ||
        (shaParam && currentRepo.selectedRevision !== shaParam)
      ) {
        saveRecentRepo({
          owner: ownerParam,
          repo: repoParam,
          fullName: `${ownerParam}/${repoParam}`,
          url: `https://github.com/${ownerParam}/${repoParam}`,
          defaultBranch: "main",
          selectedRevision: shaParam || undefined,
          stars: 0,
          forks: 0,
          openIssuesCount: 0
        });
      }
    }
  }, [ownerParam, repoParam, shaParam, currentRepo, saveRecentRepo]);

  const [summary, setSummary] = useState<ArchitectureSummary | null>(null);
  const [graph, setGraph] = useState<ArchitectureGraph | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingTree, setLoadingTree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [activeTab, setActiveTab] = useState<"map" | "mermaid" | "brief" | "health">("map");
  const [show3D, setShow3D] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const buildExploreUrl = useCallback(
    (opts: { file?: string; dir?: string }) => {
      const params = new URLSearchParams();
      if (currentRepo && !currentRepo.isLocal) {
        params.set("owner", currentRepo.owner);
        params.set("repo", currentRepo.repo);
        if (currentRepo.selectedRevision) {
          params.set("sha", currentRepo.selectedRevision);
        }
      }
      if (opts.dir) params.set("dir", opts.dir);
      if (opts.file) params.set("file", opts.file);
      return `/explore?${params.toString()}`;
    },
    [currentRepo]
  );

  const loadFileTreeForHealth = useCallback(async () => {
    if (!currentRepo || currentRepo.isLocal) return;
    setLoadingTree(true);
    setError(null);
    try {
      const res = await clientFetch("/api/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: currentRepo.url,
          sha: currentRepo.selectedRevision
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to load repository tree (HTTP ${res.status}).`);
      }
      if (Array.isArray(data.tree)) {
        setFiles(data.tree);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load file tree for health checks.");
    } finally {
      setLoadingTree(false);
    }
  }, [currentRepo, setFiles]);

  const loadArchitecture = useCallback(() => {
    if (!currentRepo) return;

    if (abortRef.current) {
      abortRef.current.abort();
    }

    // In-memory instant architecture analysis for local repositories
    if (currentRepo.isLocal) {
      setLoading(true);
      setError(null);
      try {
        const manifestFile = files.find(
          (f) =>
            f.path === "package.json" ||
            f.path === "requirements.txt" ||
            f.path === "go.mod" ||
            f.path === "Cargo.toml" ||
            f.path === "pyproject.toml"
        );
        const localSummary = ArchitectureAnalyzer.analyze(files, manifestFile?.content);
        const localGraph = ArchitectureAnalyzer.generateGraph(files, currentRepo.fullName);
        setSummary(localSummary);
        setGraph(localGraph);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to analyze local repository architecture.");
      } finally {
        setLoading(false);
      }
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    clientFetch("/api/architecture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        owner: currentRepo.owner,
        repo: currentRepo.repo,
        sha: currentRepo.selectedRevision
      })
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Architecture request failed (HTTP ${res.status}).`);
        }
        return data;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.summary) {
          setSummary(data.summary);
          setGraph(data.graph || null);
        } else {
          setSummary(null);
          setGraph(null);
          setError(data.error || "Failed to analyze architecture.");
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Error loading architecture intelligence.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
  }, [currentRepo, files]);

  // Re-run on repo change and (for local repos) whenever in-memory files change
  const localFilesKey = currentRepo?.isLocal ? `${files.length}:${files[0]?.path || ""}` : "";
  const loadArchitectureRef = useRef(loadArchitecture);
  loadArchitectureRef.current = loadArchitecture;

  useEffect(() => {
    loadArchitectureRef.current();
    return () => {
      abortRef.current?.abort();
    };
  }, [currentRepo, localFilesKey]);

  const copyMarkdownBrief = () => {
    if (!summary || !currentRepo) return;
    const briefMd = generateMarkdownReport(currentRepo, summary, files);
    void copyTextToClipboard(briefMd).then((ok) => {
      if (ok) {
        setCopiedBrief(true);
        setTimeout(() => setCopiedBrief(false), 2000);
      }
    });
  };

  const handleDownloadReport = () => {
    if (!summary || !currentRepo) return;
    const markdown = generateMarkdownReport(currentRepo, summary, files);
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `repopilot-audit-${currentRepo.repo}-${dateStr}.md`;
    downloadMarkdownReport(filename, markdown);
  };

  const handlePrintPdf = () => {
    if (!summary || !currentRepo) return;
    const markdown = generateMarkdownReport(currentRepo, summary, files);
    printOrSavePdfReport(`RepoPilot Architecture & Health Audit - ${currentRepo.fullName}`, markdown);
  };

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto my-12 space-y-4">
        <div className="w-12 h-12 rounded-xl bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto shadow-xs">
          <Cpu className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-theme-text">
            No Active Repository
          </h1>
          <p className="text-xs text-theme-text-muted mt-1.5 leading-relaxed max-w-md mx-auto">
            Import a public GitHub repository or open a local folder to explore its interactive 2D/3D architecture graph, Mermaid dependency diagrams, and evidence-backed brief.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-theme-text text-sm font-medium transition-colors"
          >
            Go Home
          </Link>
          <Button
            variant="primary"
            size="md"
            onClick={() => setIsImportModalOpen(true)}
          >
            Connect Repository
          </Button>
        </div>
      </Card>
    );
  }

  // Only compute health scorecard when the repository file tree is actually hydrated
  const hasFileTree = files.length > 0;
  const healthScore = summary && hasFileTree ? calculateHealthScore(files, summary) : null;

  return (
    <div className="space-y-6 max-w-[1280px] mx-auto">
      {/* Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-theme-border gap-3">
        <div>
          <h1 className="text-lg font-semibold text-theme-text font-sans flex flex-wrap items-center gap-2">
            <Cpu className="w-5 h-5 text-theme-blue shrink-0" />
            <span>Architecture Intelligence &amp; Spatial Map</span>
            {currentRepo.isLocal && (
              <Badge variant="success" size="sm" className="ml-1">
                Local Workspace
              </Badge>
            )}
          </h1>
          <p className="text-xs text-theme-text-muted mt-0.5 font-mono">
            Deterministic AST analysis and spatial hierarchy for {currentRepo.fullName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />}
            onClick={loadArchitecture}
            disabled={loading}
          >
            Refresh
          </Button>

          <Button
            variant="secondary"
            size="sm"
            icon={copiedBrief ? <Check className="w-3.5 h-3.5 text-theme-green" /> : <Copy className="w-3.5 h-3.5" />}
            onClick={copyMarkdownBrief}
            disabled={!summary}
            title="Copy Markdown Brief to clipboard"
          >
            {copiedBrief ? "Copied Brief!" : "Copy Brief"}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5 text-theme-blue" />}
            onClick={handleDownloadReport}
            disabled={!summary}
            title="Download complete Markdown audit report (.md)"
          >
            Download .md
          </Button>

          <Button
            variant="secondary"
            size="sm"
            icon={<Printer className="w-3.5 h-3.5 text-theme-blue" />}
            onClick={handlePrintPdf}
            disabled={!summary}
            title="Print or Save as PDF"
          >
            Print / PDF
          </Button>

          <Badge variant="neutral" size="sm">
            <GitCommit className="w-3 h-3 mr-1 inline text-theme-text-muted" />
            {currentRepo.selectedRevision ? currentRepo.selectedRevision.slice(0, 7) : currentRepo.defaultBranch || "HEAD"}
          </Badge>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Architecture views"
        className="flex flex-wrap items-center gap-2 border-b border-theme-border pb-3 font-mono text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "map"}
          onClick={() => setActiveTab("map")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
            activeTab === "map"
              ? "bg-theme-blue text-white"
              : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
          }`}
        >
          <Network className="w-3.5 h-3.5" />
          <span>Map</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "mermaid"}
          onClick={() => setActiveTab("mermaid")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
            activeTab === "mermaid"
              ? "bg-theme-blue text-white"
              : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
          }`}
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>Mermaid Dependency Diagram</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "brief"}
          onClick={() => setActiveTab("brief")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
            activeTab === "brief"
              ? "bg-theme-blue text-white"
              : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Architecture Brief</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "health"}
          onClick={() => setActiveTab("health")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
            activeTab === "health"
              ? "bg-theme-blue text-white"
              : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-theme-green" />
          <span>Code Health &amp; Scorecard</span>
          {healthScore ? (
            <Badge variant="primary" size="sm" className="ml-1 py-0 px-1 text-[10px]">
              {healthScore.grade}
            </Badge>
          ) : summary ? (
            <Badge variant="neutral" size="sm" className="ml-1 py-0 px-1.5 text-[10px]">
              Needs file tree
            </Badge>
          ) : null}
        </button>
      </div>

      {loading ? (
        <div className="h-72 flex flex-col items-center justify-center border border-theme-border rounded-xl bg-theme-surface text-xs font-mono text-theme-text-muted gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-theme-blue" />
          <span>Analyzing repository AST, manifests, and spatial hierarchy...</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="p-5 rounded-xl bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text text-xs font-mono flex items-center justify-between gap-3 flex-wrap"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadArchitecture}>
            Retry
          </Button>
        </div>
      ) : summary ? (
        <div className="space-y-6">
          {/* Top Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Card className="p-4 space-y-1">
              <span className="text-[11px] font-mono text-theme-text-muted uppercase">
                Primary Language
              </span>
              <div className="text-base font-semibold text-theme-text font-mono flex items-center gap-2">
                <Code className="w-4 h-4 text-theme-blue shrink-0" />
                <span>{summary.primaryLanguage || "Multi-language"}</span>
              </div>
            </Card>

            <Card className="p-4 space-y-1">
              <span className="text-[11px] font-mono text-theme-text-muted uppercase">
                Detected Frameworks
              </span>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {summary.detectedFrameworks.length > 0 ? (
                  summary.detectedFrameworks.map((fw) => (
                    <Badge key={fw} variant="primary" size="sm">
                      {fw}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-theme-text-muted font-mono">
                    Standard Library
                  </span>
                )}
              </div>
            </Card>

            <button
              type="button"
              onClick={() => setActiveTab("brief")}
              className="text-left p-4 rounded-xl bg-theme-surface border border-theme-border shadow-card space-y-1 cursor-pointer hover:border-theme-blue/40 hover:bg-theme-surface-alt transition-all group focus:outline-none focus:ring-2 focus:ring-theme-blue"
              title="Click to view identified application entry points in brief"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-theme-text-muted uppercase">
                  Identified Entry Points
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue-text transition-colors" />
              </div>
              <div className="text-base font-semibold text-theme-text font-mono group-hover:text-theme-blue-text transition-colors">
                {summary.entryPoints.length} Files
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("brief")}
              className="text-left p-4 rounded-xl bg-theme-surface border border-theme-border shadow-card space-y-1 cursor-pointer hover:border-theme-blue/40 hover:bg-theme-surface-alt transition-all group focus:outline-none focus:ring-2 focus:ring-theme-blue"
              title="Click to view modular directory roles in brief"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-theme-text-muted uppercase">
                  Modular Hierarchy
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue-text transition-colors" />
              </div>
              <div className="text-base font-semibold text-theme-text font-mono group-hover:text-theme-blue-text transition-colors">
                {summary.keyModules.length} Modules
              </div>
            </button>
          </div>

          {/* Tab 1: Interactive Spatial Map */}
          {activeTab === "map" && (
            <div className="space-y-3">
              {graph?.imports && graph.imports.files.length > 0 && (
                <div role="group" aria-label="Map style" className="flex gap-2 text-xs">
                  {[
                    { label: "Folders and links", value: false },
                    { label: "3D view", value: true }
                  ].map(({ label, value }) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={show3D === value}
                      onClick={() => setShow3D(value)}
                      className={`min-h-[36px] px-3 rounded-lg border font-medium cursor-pointer ${
                        show3D === value
                          ? "border-theme-blue bg-theme-blue-surface text-theme-blue-text"
                          : "border-theme-border text-theme-text-muted hover:text-theme-text"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {graph?.imports && graph.imports.files.length > 0 && !show3D ? (
                <FolderMapView
                  key={currentRepo.fullName}
                  imports={graph.imports}
                  repoName={currentRepo.fullName}
                  buildExploreUrl={buildExploreUrl}
                />
              ) : graph && graph.nodes.length > 0 ? (
                <ArchitectureMap3D
                  graph={graph}
                  repoFullName={currentRepo.fullName}
                  summary={summary}
                  owner={currentRepo.isLocal ? undefined : currentRepo.owner}
                  repo={currentRepo.isLocal ? undefined : currentRepo.repo}
                  sha={currentRepo.selectedRevision}
                />
              ) : (
                <Card className="p-8 text-center space-y-3 bg-theme-surface border-theme-border">
                  <Network className="w-8 h-8 text-theme-text-muted mx-auto opacity-70" />
                  <h2 className="text-sm font-mono font-semibold text-theme-text">
                    Spatial Graph Unavailable
                  </h2>
                  <p className="text-xs text-theme-text-muted max-w-md mx-auto">
                    No spatial graph nodes were generated for this repository snapshot. Try switching to the Mermaid Dependency Diagram or Architecture Brief tabs, or refresh the analysis.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <Button variant="secondary" size="sm" onClick={() => setActiveTab("mermaid")}>
                      Open Mermaid Diagram
                    </Button>
                    <Button variant="primary" size="sm" onClick={loadArchitecture}>
                      Retry Analysis
                    </Button>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* Tab 2: Mermaid Diagram View */}
          {activeTab === "mermaid" && (
            <MermaidViewer
              summary={summary}
              graph={graph}
              repoFullName={currentRepo.fullName}
            />
          )}

          {/* Tab 3: Architecture Brief */}
          {activeTab === "brief" && (
            <div className="space-y-6">
              {/* Entry Points Section */}
              <Card className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCode className="w-4 h-4 text-theme-blue" />
                    <h2 className="text-sm font-semibold text-theme-text font-mono uppercase">
                      Application Entry Points ({summary.entryPoints.length})
                    </h2>
                  </div>
                  <span className="text-[11px] font-mono text-theme-text-muted">
                    Click any entrypoint to inspect in Code Explorer
                  </span>
                </div>

                {summary.entryPoints.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 font-mono text-xs">
                    {summary.entryPoints.map((ep) => {
                      const cleanEp = ep.replace(/^\/+/, "");
                      return (
                        <Link
                          key={ep}
                          href={buildExploreUrl({ file: cleanEp })}
                          className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border hover:border-theme-blue/40 text-theme-blue-text flex items-center justify-between group transition-all cursor-pointer"
                          title={`Open ${cleanEp} in Code Explorer`}
                        >
                          <span className="truncate group-hover:text-theme-blue-hover transition-colors">{cleanEp}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge variant="primary" size="sm">
                              Entry
                            </Badge>
                            <ArrowUpRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue-text transition-colors" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 text-center text-xs text-theme-text-muted font-mono">
                    No conventional entry point files detected.
                  </div>
                )}
              </Card>

              {/* Module Roles & Directory Hierarchy */}
              <Card className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FolderTree className="w-4 h-4 text-theme-blue" />
                    <h2 className="text-sm font-semibold text-theme-text font-mono uppercase">
                      Module Roles &amp; Responsibilities (Inferred)
                    </h2>
                  </div>
                  <span className="text-[11px] font-mono text-theme-text-muted">
                    Click any directory to open in Code Explorer
                  </span>
                </div>

                <div className="divide-y divide-theme-border border border-theme-border rounded-xl overflow-hidden font-mono text-xs">
                  {summary.keyModules.map((mod) => {
                    const cleanDir = mod.directory.replace(/^\/+|\/+$/g, "");
                    return (
                      <Link
                        key={mod.directory}
                        href={buildExploreUrl({ dir: cleanDir })}
                        className="flex items-center justify-between p-3.5 bg-theme-surface hover:bg-theme-surface-alt transition-all group cursor-pointer"
                        title={`Explore ${cleanDir}/ (${mod.fileCount} files) in Code Explorer`}
                      >
                        <div className="flex items-center gap-2.5 truncate">
                          <Folder className="w-4 h-4 text-theme-blue shrink-0" />
                          <span className="font-semibold text-theme-text group-hover:text-theme-blue-text transition-colors">
                            {cleanDir}/
                          </span>
                          <span className="text-theme-text-muted text-[11px] group-hover:text-theme-text transition-colors">
                            ({mod.description})
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <Badge
                            variant="neutral"
                            size="sm"
                            className="group-hover:border-theme-blue/40 group-hover:text-theme-blue-text transition-colors"
                          >
                            {mod.fileCount} files
                          </Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue-text transition-colors" />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </Card>

              {/* Manifest & Configuration Files */}
              {summary.manifestFiles && summary.manifestFiles.length > 0 && (
                <Card className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-theme-blue" />
                      <h2 className="text-sm font-semibold text-theme-text font-mono uppercase">
                        Configuration &amp; Manifest Files ({summary.manifestFiles.length})
                      </h2>
                    </div>
                    <span className="text-[11px] font-mono text-theme-text-muted">
                      Click to open file in Code Explorer
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 font-mono text-xs">
                    {summary.manifestFiles.map((mf) => {
                      const cleanMf = mf.replace(/^\/+/, "");
                      return (
                        <Link
                          key={mf}
                          href={buildExploreUrl({ file: cleanMf })}
                          className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border hover:border-theme-blue/40 text-theme-text flex items-center justify-between group transition-all cursor-pointer"
                          title={`Open ${cleanMf} in Code Explorer`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <FileCode className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                            <span className="truncate group-hover:text-theme-blue-text transition-colors font-medium">{cleanMf}</span>
                          </div>
                          <ArrowUpRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue-text transition-colors" />
                        </Link>
                      );
                    })}
                  </div>
                </Card>
              )}

              {/* Dependencies Section */}
              {summary.dependencies.length > 0 && (
                <Card className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Box className="w-4 h-4 text-theme-blue" />
                      <h2 className="text-sm font-semibold text-theme-text font-mono uppercase">
                        Declared Dependencies ({summary.dependencies.length})
                      </h2>
                    </div>
                    <span className="text-[11px] font-mono text-theme-text-muted">
                      Opens matching package registry
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 font-mono text-xs">
                    {summary.dependencies.map((dep) => {
                      const linkInfo = getRegistryLink(
                        dep.name,
                        summary.manifestFiles || [],
                        summary.primaryLanguage
                      );
                      return (
                        <a
                          key={dep.name}
                          href={linkInfo.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border hover:border-theme-blue/40 flex items-center justify-between group transition-all cursor-pointer"
                          title={`Open ${dep.name} on ${linkInfo.registry}`}
                        >
                          <span className="text-theme-text group-hover:text-theme-blue-text truncate font-medium transition-colors">
                            {dep.name}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge variant={dep.isDev ? "neutral" : "primary"} size="sm">
                              {dep.isDev ? "dev" : "prod"}
                            </Badge>
                            <ExternalLink className="w-3 h-3 text-theme-text-muted group-hover:text-theme-blue-text transition-colors" />
                          </div>
                        </a>
                      );
                    })}
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* Tab 4: Code Health & Scorecard */}
          {activeTab === "health" && (
            healthScore ? (
              <div className="space-y-6">
                {/* Grade Hero Card */}
                <Card className="p-6 bg-theme-surface border border-theme-border flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                  <div className="flex items-center gap-5">
                    <div className="w-16 h-16 rounded-2xl bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-2xl font-bold font-mono text-theme-blue-text shadow-xs shrink-0">
                      {healthScore.grade}
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-theme-text flex flex-wrap items-center gap-2">
                        <span>Codebase Health &amp; Hygiene Rating</span>
                        <Badge variant="primary" size="sm">
                          {healthScore.score} / {healthScore.maxScore} Checks Passing
                        </Badge>
                      </h2>
                      <p className="text-xs text-theme-text-muted mt-1 font-mono">
                        Deterministic verification of test coverage, licensing, version hygiene, and continuous integration across {files.length} indexed files.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={handleDownloadReport}
                    >
                      Download Audit (.md)
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Printer className="w-3.5 h-3.5" />}
                      onClick={handlePrintPdf}
                    >
                      Save as PDF
                    </Button>
                  </div>
                </Card>

                {/* Inspection Checks Breakdown */}
                <Card className="p-5 space-y-4">
                  <h3 className="text-xs font-mono font-semibold text-theme-text uppercase tracking-wider">
                    Deterministic Audit Checks Breakdown
                  </h3>

                  <div className="divide-y divide-theme-border border border-theme-border rounded-xl overflow-hidden font-mono text-xs">
                    {healthScore.checks.map((check) => (
                      <div
                        key={check.name}
                        className="p-4 flex items-start justify-between gap-4 bg-theme-surface hover:bg-theme-surface-alt/60 transition-colors"
                      >
                        <div className="flex items-start gap-3">
                          {check.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-theme-green shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-theme-danger-text shrink-0 mt-0.5" />
                          )}
                          <div>
                            <span className="font-semibold text-theme-text block">
                              {check.name}
                            </span>
                            <span className="text-[11px] text-theme-text-muted mt-0.5 block leading-relaxed">
                              {check.reason}
                            </span>
                          </div>
                        </div>

                        <Badge variant={check.passed ? "success" : "danger"} size="sm">
                          {check.passed ? "PASSED" : "MISSING"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            ) : (
              <Card className="p-8 text-center space-y-4 bg-theme-surface border-theme-border">
                <ShieldCheck className="w-10 h-10 text-theme-text-muted mx-auto opacity-70" />
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-theme-text font-mono">
                    Needs File Tree for Accurate Health Scorecard
                  </h2>
                  <p className="text-xs text-theme-text-muted max-w-md mx-auto leading-relaxed">
                    The repository file tree is not currently cached in memory (for example, after a page refresh). Load the file tree so test suites, licenses, CI workflows, and hygiene checks are scored accurately instead of defaulting to missing.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {!currentRepo.isLocal && (
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={loadingTree}
                      onClick={() => void loadFileTreeForHealth()}
                    >
                      Load File Tree &amp; Score
                    </Button>
                  )}
                  <Link
                    href={buildExploreUrl({})}
                    className="inline-flex items-center justify-center h-8 px-3 rounded-lg bg-theme-surface-alt hover:bg-theme-surface border border-theme-border text-theme-text text-xs font-medium transition-colors"
                  >
                    Open Code Explorer
                  </Link>
                </div>
              </Card>
            )
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function ArchitecturePage() {
  return (
    <Suspense
      fallback={
        <div className="h-72 flex items-center justify-center text-xs font-mono text-theme-text-muted gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-theme-blue" />
          <span>Loading architecture workbench...</span>
        </div>
      }
    >
      <ArchitecturePageContent />
    </Suspense>
  );
}
