"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Bug,
  Bookmark,
  AlertOctagon,
  FileCode,
  ArrowRight,
  Copy,
  Check,
  GitPullRequest,
  CheckCircle2,
  Loader2,
  FileText,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Terminal,
  AlertTriangle,
  X
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { copyToClipboard } from "@/lib/clipboard";
import { SaveSnapshotModal } from "@/components/modals/SaveSnapshotModal";
import type { BugHypothesis, PatchProposal } from "@repopilot/core";
import type { ParsedTrace, StackFrame } from "@repopilot/debugging";
import { clientFetch } from "@/lib/api";
import {
  GitHubTriageRateLimitError,
  investigateIssue,
  probePythonEngineHealth,
  traceWithPythonEngine,
  triageIssues,
  type IssueInvestigationReport,
  type IssueTriageItem
} from "@/lib/engineClient";

type TriageFilter = "all" | "beginner" | "critical" | "traceback" | "claimable";

export default function DebuggingPage() {
  const router = useRouter();
  const { currentRepo, setIsImportModalOpen, setActiveInvestigation, userIntent } = useRepository();

  // Mode toggle: Automated Issue Triage Board (Primary) vs Manual Stack Trace Paste (Secondary)
  const [activeMode, setActiveMode] = useState<"triage" | "manual">("triage");

  // Automated Issue Triage State
  const [issues, setIssues] = useState<IssueTriageItem[]>([]);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [rateLimitHit, setRateLimitHit] = useState(false);
  const [filter, setFilter] = useState<TriageFilter>("all");
  const [isSampleTriage, setIsSampleTriage] = useState(false);

  // Lazy Issue Investigation Drawer State
  const [selectedIssue, setSelectedIssue] = useState<IssueTriageItem | null>(null);
  const [investigation, setInvestigation] = useState<IssueInvestigationReport | null>(null);
  const [investigating, setInvestigating] = useState(false);
  const [investigationError, setInvestigationError] = useState<string | null>(null);
  const [copiedPrDraft, setCopiedPrDraft] = useState(false);
  const [pythonEngineOnline, setPythonEngineOnline] = useState(false);

  // Manual Stack Trace State (Secondary Toggle)
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stackTrace, setStackTrace] = useState("");
  const [wrapLines, setWrapLines] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

  const [analysisResult, setAnalysisResult] = useState<{
    parsedTrace: ParsedTrace;
    hypotheses: BugHypothesis[];
    candidatePatch?: PatchProposal;
    suggestedTests: string[];
    reproducibleReport: string;
  } | null>(null);

  useEffect(() => {
    probePythonEngineHealth(1000).then(setPythonEngineOnline);
  }, []);

  useEffect(() => {
    if (userIntent === "contributor") {
      setFilter("beginner");
    } else if (userIntent === "bug_hunter") {
      setFilter("critical");
    } else {
      setFilter("all");
    }
  }, [userIntent]);

  const loadTriageBoard = useCallback(
    async (sampleOverride?: boolean) => {
      const useSample = Boolean(sampleOverride || isSampleTriage);
      if (!useSample && (!currentRepo || currentRepo.isLocal)) return;

      setTriageLoading(true);
      setTriageError(null);
      setRateLimitHit(false);
      try {
        const targetUrl = useSample
          ? "https://github.com/vercel/swr"
          : currentRepo!.url;
        const items = await triageIssues(targetUrl, undefined, {
          sampleMode: useSample
        });
        setIssues(items);
      } catch (err: any) {
        if (err instanceof GitHubTriageRateLimitError) {
          setRateLimitHit(true);
          setTriageError(err.message);
        } else {
          setTriageError(err?.message || "Failed to load open issues.");
        }
      } finally {
        setTriageLoading(false);
      }
    },
    [currentRepo, isSampleTriage]
  );

  useEffect(() => {
    if (currentRepo && !currentRepo.isLocal) {
      setIsSampleTriage(false);
      setSelectedIssue(null);
      setInvestigation(null);
      loadTriageBoard(false);
    }
  }, [currentRepo, loadTriageBoard]);

  const handleSelectIssue = async (issue: IssueTriageItem) => {
    setSelectedIssue(issue);
    setInvestigation(null);
    setInvestigationError(null);
    setInvestigating(true);

    try {
      const targetUrl = isSampleTriage
        ? "https://github.com/vercel/swr"
        : currentRepo?.url || "https://github.com/vercel/swr";
      const report = await investigateIssue(targetUrl, issue.number, {
        localRepoPath: currentRepo?.isLocal ? currentRepo.url : undefined,
        sampleMode: isSampleTriage,
        cachedIssue: issue
      });
      setInvestigation(report);
      // Sync updated claimability back to the card list
      setIssues((prev) =>
        prev.map((item) =>
          item.number === issue.number
            ? { ...item, claimability: report.issue.claimability }
            : item
        )
      );
    } catch (err: any) {
      if (err instanceof GitHubTriageRateLimitError) {
        setRateLimitHit(true);
      }
      setInvestigationError(err?.message || "Could not load issue details.");
    } finally {
      setInvestigating(false);
    }
  };

  const handleCopyPrDraft = async () => {
    if (!investigation?.pr_draft_markdown) return;
    await copyToClipboard(investigation.pr_draft_markdown);
    setCopiedPrDraft(true);
    setTimeout(() => setCopiedPrDraft(false), 2000);
  };

  const filteredIssues = issues.filter((item) => {
    if (filter === "beginner") return item.difficulty === "beginner";
    if (filter === "critical") return item.severity === "critical";
    if (filter === "traceback") return item.has_traceback;
    if (filter === "claimable") {
      return item.claimability === "unclaimed" || item.claimability === "stale_pr";
    }
    return true;
  });

  const handleAnalyze = async () => {
    if (!currentRepo || !stackTrace.trim()) return;

    setLoading(true);
    setError(null);

    try {
      const pythonOnline = await probePythonEngineHealth(1000);
      if (pythonOnline && currentRepo.isLocal && currentRepo.url) {
        await traceWithPythonEngine(currentRepo.url, stackTrace);
      }

      const res = await clientFetch("/api/debugging/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: currentRepo.owner,
          repo: currentRepo.repo,
          sha: currentRepo.selectedRevision,
          title,
          description,
          stackTrace
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Analysis failed.");

      setAnalysisResult(data);
    } catch (err: any) {
      setError(err.message || "Failed to analyze bug report.");
    } finally {
      setLoading(false);
    }
  };

  const copyReport = async () => {
    if (analysisResult?.reproducibleReport) {
      await copyToClipboard(analysisResult.reproducibleReport);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSendToPatchReview = () => {
    if (!analysisResult || !currentRepo) return;
    setActiveInvestigation({
      id: "inv-" + Date.now(),
      repoKey: currentRepo.fullName,
      commitSha: currentRepo.selectedRevision || "HEAD",
      title: title || "Bug Investigation",
      description,
      stackTrace,
      parsedTrace: analysisResult.parsedTrace,
      hypotheses: analysisResult.hypotheses,
      candidatePatch: analysisResult.candidatePatch,
      suggestedTests: analysisResult.suggestedTests,
      reproducibleReport: analysisResult.reproducibleReport,
      createdAt: new Date().toISOString()
    });
    router.push("/patches");
  };

  const severityBadgeVariant = (sev: IssueTriageItem["severity"]) =>
    sev === "critical" ? "danger" : sev === "medium" ? "warning" : "neutral";

  const difficultyBadgeVariant = (diff: IssueTriageItem["difficulty"]) =>
    diff === "beginner" ? "success" : diff === "advanced" ? "violet" : "primary";

  const claimabilityLabel = (c: IssueTriageItem["claimability"]) =>
    c === "active_pr" ? "Active PR" : c === "stale_pr" ? "Stale PR >14d" : "Unclaimed";

  return (
    <div className="space-y-6">
      {/* Header & Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-theme-text flex items-center gap-2">
            <Bug className="w-5 h-5 text-theme-red" />
            <span>Issue Triage &amp; Bug Investigation</span>
          </h1>
          <p className="text-xs text-theme-text-muted mt-0.5">
            Auto-triage open GitHub issues by severity &amp; GSoC difficulty, inspect linked PR reviews, and map tracebacks to AST symbols.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-theme-border bg-theme-surface p-0.5 font-mono text-xs">
            <button
              type="button"
              onClick={() => setActiveMode("triage")}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                activeMode === "triage"
                  ? "bg-theme-blue text-white font-semibold"
                  : "text-theme-text-muted hover:text-theme-text"
              }`}
            >
              Issue Triage Board
            </button>
            <button
              type="button"
              onClick={() => setActiveMode("manual")}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                activeMode === "manual"
                  ? "bg-theme-blue text-white font-semibold"
                  : "text-theme-text-muted hover:text-theme-text"
              }`}
            >
              Paste Custom Stack Trace
            </button>
          </div>

          {analysisResult && activeMode === "manual" && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsSaveModalOpen(true)}
              icon={<Bookmark className="w-3.5 h-3.5 text-theme-yellow" />}
            >
              Save to Workplace
            </Button>
          )}
        </div>
      </div>

      {/* Non-blocking GitHub Rate Limit Notice */}
      {rateLimitHit && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-theme-warning-surface border border-theme-warning/40 text-theme-warning-text text-xs font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>GitHub Rate Limit Reached:</strong> Unauthenticated requests are capped at 60 req/hr. Add an optional GitHub PAT to raise your quota to 5,000 req/hr.
            </span>
          </div>
          <Link
            href="/settings"
            className="px-3 py-1.5 rounded-lg bg-theme-surface border border-theme-border text-theme-blue hover:underline shrink-0 text-center"
          >
            Add Token in Settings →
          </Link>
        </div>
      )}

      {activeMode === "triage" ? (
        !currentRepo && !isSampleTriage ? (
          <Card className="p-8 text-center space-y-4">
            <Bug className="w-10 h-10 text-theme-text-muted mx-auto" />
            <div>
              <h2 className="text-sm font-semibold text-theme-text">
                Connect a GitHub repository to auto-triage open issues
              </h2>
              <p className="text-xs text-theme-text-muted mt-1 max-w-md mx-auto">
                RepoPilot fetches the top 30 open issues in a single API call, classifies them by severity and contributor difficulty, and lazily inspects linked PRs on click.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button variant="primary" size="md" onClick={() => setIsImportModalOpen(true)}>
                Import GitHub Repository
              </Button>
              <Button
                variant="secondary"
                size="md"
                icon={<Sparkles className="w-4 h-4 text-theme-blue" />}
                onClick={() => {
                  setIsSampleTriage(true);
                  loadTriageBoard(true);
                }}
              >
                Load Offline Sample Triage (vercel/swr)
              </Button>
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            {/* Filter Pills & Refresh Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                {[
                  { id: "all" as const, label: `All (${issues.length})` },
                  {
                    id: "beginner" as const,
                    label: `Beginner / GSoC Ready (${issues.filter((i) => i.difficulty === "beginner").length})`
                  },
                  {
                    id: "critical" as const,
                    label: `Critical Bugs (${issues.filter((i) => i.severity === "critical").length})`
                  },
                  {
                    id: "traceback" as const,
                    label: `Has Stack Trace (${issues.filter((i) => i.has_traceback).length})`
                  },
                  {
                    id: "claimable" as const,
                    label: `Unclaimed / Stale PR (${issues.filter((i) => i.claimability !== "active_pr").length})`
                  }
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setFilter(pill.id)}
                    className={`px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                      filter === pill.id
                        ? "bg-theme-blue text-white border-theme-blue font-semibold"
                        : "bg-theme-surface hover:bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {isSampleTriage && (
                  <Badge variant="primary" size="sm">
                    Offline Sample: vercel/swr
                  </Badge>
                )}
                {!currentRepo?.isLocal && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => loadTriageBoard(isSampleTriage)}
                    disabled={triageLoading}
                    icon={<RefreshCw className={`w-3.5 h-3.5 ${triageLoading ? "animate-spin" : ""}`} />}
                  >
                    Refresh
                  </Button>
                )}
              </div>
            </div>

            {currentRepo?.isLocal && !isSampleTriage && (
              <Card className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-theme-surface-alt">
                <span className="text-xs font-mono text-theme-text-muted">
                  Local folder workspaces do not have a remote GitHub Issues feed. Switch to &ldquo;Paste Custom Stack Trace&rdquo; or preview the offline sample triage board.
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setIsSampleTriage(true);
                    loadTriageBoard(true);
                  }}
                >
                  Preview Sample Triage
                </Button>
              </Card>
            )}

            {triageError && !rateLimitHit && (
              <div className="p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 shrink-0" />
                <span>{triageError}</span>
              </div>
            )}

            {/* Issues List + Split Investigation View */}
            {triageLoading ? (
              <Card className="p-10 flex items-center justify-center gap-2 text-xs font-mono text-theme-text-muted">
                <Loader2 className="w-4 h-4 animate-spin text-theme-blue" />
                <span>Fetching &amp; classifying top 30 open issues...</span>
              </Card>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Issues Column */}
                <div className={`${selectedIssue ? "lg:col-span-5" : "lg:col-span-12"} space-y-2.5`}>
                  {filteredIssues.length === 0 ? (
                    <Card className="p-6 text-center text-xs font-mono text-theme-text-muted">
                      No open issues match this filter.
                    </Card>
                  ) : (
                    filteredIssues.map((issue) => {
                      const isSelected = selectedIssue?.number === issue.number;
                      return (
                        <button
                          key={issue.number}
                          type="button"
                          onClick={() => handleSelectIssue(issue)}
                          className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer space-y-2 ${
                            isSelected
                              ? "bg-theme-blue/5 border-theme-blue shadow-xs"
                              : "bg-theme-surface hover:bg-theme-surface-alt border-theme-border"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-mono text-theme-text-muted">
                              #{issue.number}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={severityBadgeVariant(issue.severity)} size="sm">
                                {issue.severity}
                              </Badge>
                              <Badge variant={difficultyBadgeVariant(issue.difficulty)} size="sm">
                                {issue.difficulty}
                              </Badge>
                              <Badge
                                variant={
                                  issue.claimability === "active_pr"
                                    ? "warning"
                                    : issue.claimability === "stale_pr"
                                    ? "primary"
                                    : "success"
                                }
                                size="sm"
                              >
                                {claimabilityLabel(issue.claimability)}
                              </Badge>
                              {issue.has_traceback && (
                                <Badge variant="cyan" size="sm">
                                  <Terminal className="w-3 h-3 mr-1" />
                                  Traceback Detected
                                </Badge>
                              )}
                            </div>
                          </div>

                          <h3 className="text-sm font-semibold text-theme-text leading-snug">
                            {issue.title}
                          </h3>

                          {issue.body_preview && (
                            <p className="text-xs text-theme-text-muted line-clamp-2">
                              {issue.body_preview}
                            </p>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Split-View Issue Investigation Panel */}
                {selectedIssue && (
                  <div className="lg:col-span-7 space-y-4">
                    <Card className="p-5 space-y-4 border-theme-blue/40">
                      <div className="flex items-start justify-between gap-3 pb-3 border-b border-theme-border">
                        <div>
                          <div className="flex items-center gap-2 text-xs font-mono text-theme-text-muted">
                            <span>Issue #{selectedIssue.number}</span>
                            <a
                              href={selectedIssue.html_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-theme-blue hover:underline inline-flex items-center gap-1"
                            >
                              <span>Open on GitHub</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                          <h2 className="text-base font-bold text-theme-text mt-1">
                            {selectedIssue.title}
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedIssue(null);
                            setInvestigation(null);
                          }}
                          aria-label="Close issue investigation panel"
                          className="p-1.5 rounded-lg hover:bg-theme-surface-alt text-theme-text-muted hover:text-theme-text cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {investigating ? (
                        <div className="py-10 flex items-center justify-center gap-2 text-xs font-mono text-theme-text-muted">
                          <Loader2 className="w-4 h-4 animate-spin text-theme-blue" />
                          <span>Extracting traceback, mapping AST &amp; fetching linked PR reviews...</span>
                        </div>
                      ) : investigationError ? (
                        <div className="p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono">
                          {investigationError}
                        </div>
                      ) : (
                        investigation && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Left Pane: OSS Context & Linked PR Review Insights */}
                            <div className="space-y-3">
                              <h3 className="text-xs font-mono font-semibold uppercase text-theme-text">
                                OSS Context &amp; Linked PRs
                              </h3>
                              {investigation.issue.labels.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {investigation.issue.labels.map((lbl) => (
                                    <Badge key={lbl} variant="neutral" size="sm">
                                      {lbl}
                                    </Badge>
                                  ))}
                                </div>
                              )}

                              {investigation.linked_prs.length === 0 ? (
                                <div className="p-3 rounded-lg bg-theme-green-surface border border-theme-green/30 text-theme-green text-xs font-mono">
                                  No open or linked PRs found — clean opportunity to claim!
                                </div>
                              ) : (
                                <div className="space-y-2.5">
                                  {investigation.linked_prs.map((pr) => (
                                    <div
                                      key={pr.number}
                                      className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-2 text-xs"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <a
                                          href={pr.html_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="font-mono font-semibold text-theme-blue hover:underline flex items-center gap-1"
                                        >
                                          <GitPullRequest className="w-3.5 h-3.5" />
                                          <span>#{pr.number}</span>
                                        </a>
                                        <Badge
                                          variant={pr.is_stale ? "warning" : "neutral"}
                                          size="sm"
                                        >
                                          {pr.state}
                                          {pr.is_stale ? " · Stale >14d" : ""}
                                        </Badge>
                                      </div>
                                      <div className="font-medium text-theme-text">{pr.title}</div>

                                      {pr.review_comments.length > 0 && (
                                        <div className="pt-2 border-t border-theme-border space-y-1.5">
                                          <div className="text-[11px] font-mono text-theme-text-muted flex items-center gap-1">
                                            <MessageSquare className="w-3 h-3 text-theme-blue" />
                                            <span>Maintainer Review Insights:</span>
                                          </div>
                                          {pr.review_comments.map((rc, idx) => (
                                            <div
                                              key={idx}
                                              className="p-2 rounded bg-theme-surface border border-theme-border text-[11px] space-y-0.5"
                                            >
                                              <div className="font-mono text-theme-blue">
                                                @{rc.author}
                                                {rc.path ? ` · ${rc.path}` : ""}
                                              </div>
                                              <p className="text-theme-text-muted">{rc.body}</p>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Right Pane: Deterministic AST, Traceback & GSoC PR Draft */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="text-xs font-mono font-semibold uppercase text-theme-text">
                                  AST Traceback &amp; PR Draft
                                </h3>
                                <Badge variant={pythonEngineOnline ? "success" : "neutral"} size="sm">
                                  {pythonEngineOnline ? "LibCST Ready" : "Browser Mode"}
                                </Badge>
                              </div>

                              {investigation.extracted_traceback ? (
                                <pre className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-danger overflow-x-auto whitespace-pre-wrap">
                                  {investigation.extracted_traceback}
                                </pre>
                              ) : (
                                <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted">
                                  No embedded stack trace in issue body.
                                </div>
                              )}

                              {investigation.mapped_frames.length > 0 && (
                                <div className="space-y-2">
                                  {investigation.mapped_frames.map((frame, i) => (
                                    <div
                                      key={i}
                                      className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-2 text-xs font-mono"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-theme-blue font-semibold truncate">
                                          {frame.enclosing_symbol?.qualified_name || frame.function_name}
                                        </span>
                                        <Link
                                          href={`/explore?file=${encodeURIComponent(frame.file_path)}&line=${frame.crash_line}`}
                                          className="text-theme-blue hover:underline shrink-0 inline-flex items-center gap-1"
                                        >
                                          <span>Open Line {frame.crash_line}</span>
                                          <ArrowRight className="w-3 h-3" />
                                        </Link>
                                      </div>
                                      {frame.source_snippet && (
                                        <pre className="p-2 rounded bg-theme-surface border border-theme-border text-[11px] text-theme-text overflow-x-auto">
                                          {frame.source_snippet}
                                        </pre>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              <div className="pt-2 border-t border-theme-border space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-mono font-semibold text-theme-text">
                                    GSoC PR Draft (Fixes #{investigation.issue.number})
                                  </span>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={handleCopyPrDraft}
                                    icon={
                                      copiedPrDraft ? (
                                        <Check className="w-3.5 h-3.5" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )
                                    }
                                  >
                                    {copiedPrDraft ? "Copied PR Draft!" : "Copy GSoC PR Draft"}
                                  </Button>
                                </div>
                                <pre className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-text-muted max-h-48 overflow-auto whitespace-pre-wrap">
                                  {investigation.pr_draft_markdown}
                                </pre>
                              </div>
                            </div>
                          </div>
                        )
                      )}
                    </Card>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      ) : !currentRepo ? (
        <Card className="p-8 text-center space-y-3">
          <Bug className="w-10 h-10 text-theme-text-muted mx-auto" />
          <p className="text-xs font-mono text-theme-text-muted">
            Import a repository to paste and analyze custom stack traces.
          </p>
          <Button variant="primary" size="md" onClick={() => setIsImportModalOpen(true)}>
            Import Repository
          </Button>
        </Card>
      ) : (
        /* Secondary Manual Stack-Trace Paste View */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <Card className="p-4 space-y-4">
              <div>
                <label className="text-xs font-mono text-theme-text-muted block mb-1">
                  Bug Title / Summary
                </label>
                <Input
                  placeholder="e.g. TypeError when parsing nested tree nodes"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-mono text-theme-text-muted block mb-1">
                  Context / Reproduction Steps
                </label>
                <textarea
                  rows={3}
                  placeholder="What were you doing when this happened?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-md bg-theme-surface-alt border border-theme-border p-2.5 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-mono text-theme-text-muted">
                    Error Log / Stack Trace
                  </label>
                  <button
                    type="button"
                    onClick={() => setWrapLines(!wrapLines)}
                    className="text-[11px] font-mono text-theme-blue hover:underline cursor-pointer"
                  >
                    {wrapLines ? "Disable Wrap" : "Wrap Lines"}
                  </button>
                </div>
                <textarea
                  rows={8}
                  placeholder="Paste Node.js, Python, Go, or Rust stack trace here..."
                  value={stackTrace}
                  onChange={(e) => setStackTrace(e.target.value)}
                  className={`w-full rounded-md bg-theme-surface-alt border border-theme-border p-2.5 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue ${
                    wrapLines ? "whitespace-pre-wrap" : "whitespace-pre overflow-x-auto"
                  }`}
                />
              </div>

              {error && (
                <div className="p-2.5 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono">
                  {error}
                </div>
              )}

              <Button
                variant="primary"
                size="md"
                onClick={handleAnalyze}
                disabled={loading || !stackTrace.trim()}
                icon={
                  loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Bug className="w-4 h-4" />
                  )
                }
                className="w-full"
              >
                {loading ? "Tracing Stack Frames..." : "Analyze & Map Culprit Files"}
              </Button>
            </Card>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {!analysisResult ? (
              <Card className="p-10 text-center text-xs font-mono text-theme-text-muted">
                Paste a stack trace on the left to map user-code frames, generate root-cause hypotheses, and prepare a reproducible patch handoff.
              </Card>
            ) : (
              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-theme-border">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-theme-green" />
                    <h2 className="text-sm font-semibold text-theme-text">
                      Mapped Frames ({analysisResult.parsedTrace.frames.length})
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={copyReport}
                      icon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    >
                      {copied ? "Copied" : "Copy Report"}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleSendToPatchReview}
                      icon={<GitPullRequest className="w-3.5 h-3.5" />}
                    >
                      Send to Patch Review
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  {analysisResult.parsedTrace.frames.map((frame: StackFrame, idx: number) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-between gap-2 text-xs font-mono"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <FileCode className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                        <span className="truncate text-theme-text">
                          {frame.filePath}:{frame.lineNumber || "?"}
                        </span>
                      </div>
                      <Link
                        href={`/explore?file=${encodeURIComponent(frame.filePath)}&line=${frame.lineNumber || 1}`}
                        className="text-theme-blue hover:underline shrink-0"
                      >
                        Inspect →
                      </Link>
                    </div>
                  ))}
                </div>

                {analysisResult.hypotheses.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-theme-border">
                    <h3 className="text-xs font-mono font-semibold text-theme-text flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-theme-blue" />
                      <span>Ranked Hypotheses</span>
                    </h3>
                    {analysisResult.hypotheses.map((h, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs space-y-1"
                      >
                        <div className="font-semibold text-theme-text">
                          #{h.rank} · {h.culpritFile} ({h.confidence})
                        </div>
                        <p className="text-theme-text-muted">{h.explanation}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </div>
        </div>
      )}

      <SaveSnapshotModal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} />
    </div>
  );
}
