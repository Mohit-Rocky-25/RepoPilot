"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Bug,
  Check,
  Copy,
  ExternalLink,
  GitPullRequest,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Terminal,
  X
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import type { IssueInvestigationReport, IssueTriageItem } from "@/lib/engineClient";

export type TriageFilter = "all" | "beginner" | "critical" | "traceback" | "claimable";
export type IssueStateFilter = "open" | "closed" | "all";
type TriageSort = "severity" | "quick_wins" | "newest" | "comments";

interface IssueRepoContext {
  owner: string;
  repo: string;
  sha?: string;
  isLocal?: boolean;
}

interface IssueTriageViewProps {
  currentRepoIsLocal: boolean;
  hasRepoOrSample: boolean;
  repoContext?: IssueRepoContext | null;
  issues: IssueTriageItem[];
  issueState?: IssueStateFilter;
  onIssueStateChange?: (state: IssueStateFilter) => void;
  hasMoreIssues?: boolean;
  loadingMoreIssues?: boolean;
  onLoadMore?: () => void;
  triageLoading: boolean;
  triageError: string | null;
  rateLimitHit: boolean;
  searchRateLimited?: boolean;
  isSampleTriage: boolean;
  filter: TriageFilter;
  setFilter: (f: TriageFilter) => void;
  selectedIssue: IssueTriageItem | null;
  investigation: IssueInvestigationReport | null;
  investigating: boolean;
  investigationError: string | null;
  copiedPrDraft: boolean;
  pythonEngineOnline: boolean;
  onOpenImport: () => void;
  onLoadSample: () => void;
  onRefresh: () => void;
  onSelectIssue: (issue: IssueTriageItem) => void;
  onCloseDrawer: () => void;
  onCopyPrDraft: () => void;
  onInvestigateTraceback: (issue: IssueTriageItem, traceback: string) => void;
  onTrackCase: (issue: IssueTriageItem, investigation: IssueInvestigationReport | null) => void;
  trackedIssueNumbers: Set<number>;
}

const SEVERITY_RANK: Record<IssueTriageItem["severity"], number> = {
  critical: 3,
  medium: 2,
  low: 1
};

const DIFFICULTY_RANK: Record<IssueTriageItem["difficulty"], number> = {
  beginner: 3,
  intermediate: 2,
  advanced: 1
};

export const IssueTriageView: React.FC<IssueTriageViewProps> = ({
  currentRepoIsLocal,
  hasRepoOrSample,
  repoContext,
  issues,
  issueState = "open",
  onIssueStateChange,
  hasMoreIssues = false,
  loadingMoreIssues = false,
  onLoadMore,
  triageLoading,
  triageError,
  rateLimitHit,
  searchRateLimited = false,
  isSampleTriage,
  filter,
  setFilter,
  selectedIssue,
  investigation,
  investigating,
  investigationError,
  copiedPrDraft,
  pythonEngineOnline,
  onOpenImport,
  onLoadSample,
  onRefresh,
  onSelectIssue,
  onCloseDrawer,
  onCopyPrDraft,
  onInvestigateTraceback,
  onTrackCase,
  trackedIssueNumbers
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<TriageSort>("severity");

  const buildExploreHref = (filePath: string, line: number) => {
    const params = new URLSearchParams();
    if (isSampleTriage) {
      params.set("owner", "vercel");
      params.set("repo", "swr");
    } else if (repoContext && !repoContext.isLocal) {
      params.set("owner", repoContext.owner);
      params.set("repo", repoContext.repo);
      if (repoContext.sha) params.set("sha", repoContext.sha);
    }
    params.set("file", filePath);
    params.set("line", String(line));
    return `/explore?${params.toString()}`;
  };

  const buildAssistantHref = (issue: IssueTriageItem, report: IssueInvestigationReport) => {
    const params = new URLSearchParams();
    params.set("q", `Investigate issue #${issue.number}: ${issue.title}`);
    const firstFile = report.mapped_frames?.[0]?.file_path;
    if (firstFile) params.set("file", firstFile);
    return `/assistant?${params.toString()}`;
  };

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = issues.filter((item) => {
      if (filter === "beginner" && item.difficulty !== "beginner") return false;
      if (filter === "critical" && item.severity !== "critical") return false;
      if (filter === "traceback" && !item.has_traceback) return false;
      if (filter === "claimable" && item.claimability === "active_pr") return false;

      if (q) {
        const hay =
          `${item.number} ${item.title} ${item.body_preview} ${item.labels.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === "severity") {
        const sDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
        if (sDiff !== 0) return sDiff;
        return Number(b.has_traceback) - Number(a.has_traceback);
      }
      if (sortBy === "quick_wins") {
        const dDiff = DIFFICULTY_RANK[b.difficulty] - DIFFICULTY_RANK[a.difficulty];
        if (dDiff !== 0) return dDiff;
        return (a.claimability === "active_pr" ? 1 : 0) - (b.claimability === "active_pr" ? 1 : 0);
      }
      if (sortBy === "comments") {
        return b.comments_count - a.comments_count;
      }
      return Date.parse(b.updated_at || "") - Date.parse(a.updated_at || "");
    });
  }, [issues, filter, searchQuery, sortBy]);

  const severityBadgeVariant = (sev: IssueTriageItem["severity"]) =>
    sev === "critical" ? "danger" : sev === "medium" ? "warning" : "neutral";

  const difficultyBadgeVariant = (diff: IssueTriageItem["difficulty"]) =>
    diff === "beginner" ? "success" : diff === "advanced" ? "violet" : "primary";

  const claimabilityLabel = (c: IssueTriageItem["claimability"]) =>
    c === "active_pr" ? "Active PR" : c === "stale_pr" ? "Stale PR >14d" : "Unclaimed";

  if (!hasRepoOrSample) {
    return (
      <Card className="p-8 text-center space-y-4">
        <Bug className="w-10 h-10 text-theme-text-muted mx-auto" />
        <div>
          <h2 className="text-sm font-semibold text-theme-text">
            Connect a GitHub repository to auto-triage open issues
          </h2>
          <p className="text-xs text-theme-text-muted mt-1 max-w-md mx-auto leading-relaxed">
            RepoPilot fetches the top 30 open issues through the authenticated server waterfall,
            classifies severity and difficulty, extracts embedded tracebacks, and maps crash frames
            to your indexed files.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="primary" size="md" onClick={onOpenImport}>
            Import GitHub Repository
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon={<Sparkles className="w-4 h-4 text-theme-blue" />}
            onClick={onLoadSample}
          >
            Try with vercel/swr issues
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter Pills, Search & Sort Controls */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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
                aria-pressed={filter === pill.id}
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

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!currentRepoIsLocal && !isSampleTriage && onIssueStateChange && (
              <div
                className="inline-flex rounded-lg border border-theme-border bg-theme-surface p-0.5 text-[11px] font-mono"
                role="group"
                aria-label="Filter issues by GitHub state"
              >
                {(["open", "closed", "all"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={issueState === st}
                    onClick={() => onIssueStateChange(st)}
                    className={`px-2.5 py-1 rounded-md capitalize transition-colors cursor-pointer ${
                      issueState === st
                        ? "bg-theme-blue text-white font-semibold"
                        : "text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}
            {isSampleTriage && (
              <Badge variant="primary" size="sm">
                Demo: vercel/swr
              </Badge>
            )}
            {!currentRepoIsLocal && !isSampleTriage && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onRefresh}
                disabled={triageLoading}
                icon={
                  <RefreshCw className={`w-3.5 h-3.5 ${triageLoading ? "animate-spin" : ""}`} />
                }
              >
                Refresh
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-theme-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search issues by title, #number, or label..."
              aria-label="Filter open issues"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-theme-surface border border-theme-border text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as TriageSort)}
            aria-label="Sort issues"
            className="px-3 py-2 rounded-lg bg-theme-surface border border-theme-border text-base sm:text-xs font-mono text-theme-text focus:outline-none focus:ring-2 focus:ring-theme-blue cursor-pointer"
          >
            <option value="severity">Sort: Severity &amp; Tracebacks</option>
            <option value="quick_wins">Sort: Quick Wins First</option>
            <option value="newest">Sort: Recently Updated</option>
            <option value="comments">Sort: Most Discussed</option>
          </select>
        </div>
      </div>

      {currentRepoIsLocal && !isSampleTriage && (
        <Card className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-theme-surface-alt">
          <span className="text-xs font-mono text-theme-text-muted">
            Local folder workspaces do not have a remote GitHub Issues feed. Switch to &ldquo;Paste
            Custom Stack Trace&rdquo;, &ldquo;Bug Query Solver&rdquo;, or try the board with
            issues from vercel/swr.
          </span>
          <Button variant="secondary" size="sm" onClick={onLoadSample}>
            Try with vercel/swr issues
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
          <span>Fetching &amp; classifying {issueState} issues...</span>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Issues Column */}
          <div className={`${selectedIssue ? "lg:col-span-5" : "lg:col-span-12"} space-y-2.5`}>
            {triageError && issues.length === 0 ? (
              <Card className="p-6 text-center text-xs font-mono text-theme-text-muted space-y-3">
                <p>Issues could not be loaded. Check the message above and retry.</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(!currentRepoIsLocal || isSampleTriage) && (
                    <Button variant="secondary" size="sm" onClick={onRefresh}>
                      Retry
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={onLoadSample}>
                    Try with vercel/swr issues
                  </Button>
                </div>
              </Card>
            ) : issues.length === 0 ? (
              <Card className="p-6 text-center text-xs font-mono text-theme-text-muted space-y-3">
                <p>
                  {currentRepoIsLocal && !isSampleTriage
                    ? "No remote issues loaded for this local folder workspace."
                    : `No ${issueState === "all" ? "" : `${issueState} `}issues found for this repository.`}
                </p>
                {!currentRepoIsLocal && !isSampleTriage && onIssueStateChange && issueState === "open" && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onIssueStateChange("all")}
                  >
                    View All States
                  </Button>
                )}
              </Card>
            ) : filteredIssues.length === 0 ? (
              <Card className="p-6 text-center text-xs font-mono text-theme-text-muted space-y-2">
                <p>No {issueState === "all" ? "" : `${issueState} `}issues match this filter or search query.</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setFilter("all");
                    setSearchQuery("");
                  }}
                >
                  Clear Filters
                </Button>
              </Card>
            ) : (
              <>
              {filteredIssues.map((issue) => {
                const isSelected = selectedIssue?.number === issue.number;
                const isTracked = trackedIssueNumbers.has(issue.number);
                return (
                  <button
                    key={issue.number}
                    type="button"
                    onClick={() => onSelectIssue(issue)}
                    className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      isSelected
                        ? "bg-theme-blue/5 border-theme-blue shadow-xs"
                        : "bg-theme-surface hover:bg-theme-surface-alt border-theme-border"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono text-theme-text-muted">
                        <span>#{issue.number}</span>
                        {issue.comments_count > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="w-3 h-3" />
                            {issue.comments_count}
                          </span>
                        )}
                        {isTracked && (
                          <Badge variant="primary" size="sm">
                            Tracked
                          </Badge>
                        )}
                      </div>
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
                            Traceback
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
              })}
              {hasMoreIssues && !currentRepoIsLocal && !isSampleTriage && onLoadMore && (
                <div className="pt-2 flex justify-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onLoadMore}
                    disabled={loadingMoreIssues}
                    icon={
                      loadingMoreIssues ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : undefined
                    }
                  >
                    {loadingMoreIssues ? "Loading More..." : "Load More Issues"}
                  </Button>
                </div>
              )}
              </>
            )}
          </div>

          {/* Split-View Issue Investigation Panel */}
          {selectedIssue && (
            <div className="lg:col-span-7 space-y-4">
              <Card className="p-5 space-y-4 border-theme-blue/40">
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-theme-border">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-theme-text-muted">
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
                    <h2 className="text-base font-bold text-theme-text mt-1 leading-snug">
                      {selectedIssue.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={onCloseDrawer}
                    aria-label="Close issue investigation panel"
                    className="p-1.5 rounded-lg hover:bg-theme-surface-alt text-theme-text-muted hover:text-theme-text cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Quick Resolution Action Bar */}
                {investigation && !investigating && (
                  <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-theme-border">
                    {investigation.extracted_traceback && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          onInvestigateTraceback(selectedIssue, investigation.extracted_traceback!)
                        }
                        icon={<Terminal className="w-3.5 h-3.5" />}
                      >
                        Open Traceback in Investigator
                      </Button>
                    )}
                    {!isSampleTriage && repoContext && !repoContext.isLocal && (
                      <Link
                        href={`/issues?issue=${encodeURIComponent(`${repoContext.owner}/${repoContext.repo}#${selectedIssue.number}`)}`}
                        className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-theme-surface-alt border border-theme-border text-theme-text hover:border-theme-blue transition-colors"
                      >
                        Find the files
                      </Link>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onTrackCase(selectedIssue, investigation)}
                      icon={<BookmarkPlus className="w-3.5 h-3.5" />}
                    >
                      {trackedIssueNumbers.has(selectedIssue.number) ? "Update Case" : "Track Case"}
                    </Button>
                    <Link
                      href={buildAssistantHref(selectedIssue, investigation)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-theme-surface-alt border border-theme-border text-theme-text hover:border-theme-blue transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-theme-blue" />
                      <span>Ask Assistant</span>
                    </Link>
                  </div>
                )}

                {investigating ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs font-mono text-theme-text-muted">
                    <Loader2 className="w-4 h-4 animate-spin text-theme-blue" />
                    <span>
                      Extracting traceback, mapping frames &amp; fetching linked PR reviews...
                    </span>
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

                        {searchRateLimited && (
                          <div
                            role="status"
                            className="p-2.5 rounded-lg bg-theme-warning-surface border border-theme-yellow/40 text-theme-warning-text text-xs font-mono flex items-start gap-2"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>
                              GitHub Search API rate limit hit while checking linked PRs. PR
                              claimability may be incomplete — add a PAT in Settings for higher
                              quota.
                            </span>
                          </div>
                        )}

                        {investigation.linked_prs.length === 0 ? (
                          searchRateLimited ? (
                            <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text-muted text-xs font-mono">
                              Linked PR status could not be verified due to GitHub Search rate
                              limiting. Check directly on GitHub before claiming.
                            </div>
                          ) : (
                            <div className="p-3 rounded-lg bg-theme-green-surface border border-theme-green/30 text-theme-green-text text-xs font-mono">
                              No open or linked PRs found — clean opportunity to claim.
                            </div>
                          )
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
                                  <Badge variant={pr.is_stale ? "warning" : "neutral"} size="sm">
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

                      {/* Right Pane: Mapped Traceback & GSoC PR Draft */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-mono font-semibold uppercase text-theme-text">
                            Traceback Mapping &amp; PR Draft
                          </h3>
                          <Badge
                            variant={pythonEngineOnline ? "success" : "neutral"}
                            size="sm"
                            className="whitespace-nowrap shrink-0"
                          >
                            {pythonEngineOnline ? "LibCST Ready" : "In-Memory AST"}
                          </Badge>
                        </div>

                        {investigation.extracted_traceback ? (
                          <pre className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-danger-text overflow-x-auto whitespace-pre-wrap max-h-40">
                            {investigation.extracted_traceback}
                          </pre>
                        ) : (
                          <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted">
                            No embedded stack trace in issue body. Use &ldquo;Bug Query
                            Solver&rdquo; to locate relevant handlers in the repo.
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
                                    href={buildExploreHref(frame.file_path, frame.crash_line)}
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
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-semibold text-theme-text">
                              GSoC PR Draft (Fixes #{investigation.issue.number})
                            </span>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={onCopyPrDraft}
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
  );
};
