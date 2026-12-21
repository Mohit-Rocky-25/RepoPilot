"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bookmark, Bug, Layers, Search, Terminal } from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { copyToClipboard } from "@/lib/clipboard";
import { SaveSnapshotModal } from "@/components/modals/SaveSnapshotModal";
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
import {
  buildSampleTraces,
  loadDebugCases,
  mapFramesAgainstInMemoryFiles,
  removeDebugCase,
  saveDebugCase,
  type BugQueryHit,
  type DebugCaseItem,
  type DebugCaseStatus
} from "@/lib/debugWorkbench";
import { IssueTriageView, type TriageFilter } from "@/components/debugging/IssueTriageView";
import {
  TraceInvestigatorView,
  type DebugAnalysisPayload
} from "@/components/debugging/TraceInvestigatorView";
import { BugQuerySolverView } from "@/components/debugging/BugQuerySolverView";
import { CaseQueueView } from "@/components/debugging/CaseQueueView";

type DebuggingTab = "triage" | "manual" | "query" | "cases";

export default function DebuggingPage() {
  const router = useRouter();
  const { currentRepo, files, setIsImportModalOpen, setActiveInvestigation, userIntent } =
    useRepository();

  const [activeMode, setActiveMode] = useState<DebuggingTab>("triage");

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

  // Stack Trace Investigator State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stackTrace, setStackTrace] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<DebugAnalysisPayload | null>(null);

  // Persisted Bug Case Queue (sessionStorage)
  const [cases, setCases] = useState<DebugCaseItem[]>([]);
  const [caseToast, setCaseToast] = useState<string | null>(null);

  const activeRepoKey = currentRepo?.fullName || (isSampleTriage ? "vercel/swr" : "workspace");

  useEffect(() => {
    probePythonEngineHealth(1000).then(setPythonEngineOnline);
  }, []);

  useEffect(() => {
    setCases(loadDebugCases(currentRepo?.fullName));
  }, [currentRepo?.fullName]);

  useEffect(() => {
    if (userIntent === "contributor") {
      setFilter("beginner");
    } else if (userIntent === "bug_hunter") {
      setFilter("critical");
    } else {
      setFilter("all");
    }
  }, [userIntent]);

  const showToast = (msg: string) => {
    setCaseToast(msg);
    setTimeout(() => setCaseToast(null), 2200);
  };

  const samplePresets = useMemo(
    () => buildSampleTraces(currentRepo?.fullName || "", files),
    [currentRepo?.fullName, files]
  );

  const trackedIssueNumbers = useMemo(() => {
    const s = new Set<number>();
    for (const c of cases) {
      if (c.issueNumber) s.add(c.issueNumber);
    }
    return s;
  }, [cases]);

  const loadTriageBoard = useCallback(
    async (sampleOverride?: boolean) => {
      const useSample = Boolean(sampleOverride || isSampleTriage);
      if (!useSample && (!currentRepo || currentRepo.isLocal)) return;

      setTriageLoading(true);
      setTriageError(null);
      setRateLimitHit(false);
      try {
        const targetUrl = useSample ? "https://github.com/vercel/swr" : currentRepo!.url;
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
      void loadTriageBoard(false);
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

      // Upgrade: map extracted traceback directly against loaded browser files[] if Python engine is offline
      if (report.extracted_traceback && report.mapped_frames.length === 0 && files.length > 0) {
        report.mapped_frames = mapFramesAgainstInMemoryFiles(report.extracted_traceback, files);
      }

      setInvestigation(report);
      setIssues((prev) =>
        prev.map((item) =>
          item.number === issue.number ? { ...item, claimability: report.issue.claimability } : item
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

  const runAnalysis = useCallback(
    async (params: { title: string; description: string; stackTrace: string }) => {
      if (!currentRepo || !params.stackTrace.trim()) return;

      setLoading(true);
      setError(null);

      try {
        const pythonOnline = await probePythonEngineHealth(1000);
        if (pythonOnline && currentRepo.isLocal && currentRepo.url) {
          await traceWithPythonEngine(currentRepo.url, params.stackTrace);
        }

        // Collect up to 3 matching in-memory file snippets to support local folders & avoid redundant fetches
        const inMemorySnippets: Record<string, string> = {};
        const repoFilePaths = files.map((f) => f.path);
        const quickLower = params.stackTrace.toLowerCase();
        for (const f of files) {
          if (Object.keys(inMemorySnippets).length >= 3) break;
          if (!f.content || f.content.length > 90000) continue;
          const baseName = (f.path.split("/").pop() || "").toLowerCase();
          if (baseName && baseName.length >= 4 && quickLower.includes(baseName)) {
            inMemorySnippets[f.path] = f.content;
          }
        }

        const res = await clientFetch("/api/debugging/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: currentRepo.isLocal ? "local" : currentRepo.owner,
            repo: currentRepo.isLocal ? currentRepo.repo || "workspace" : currentRepo.repo,
            sha: currentRepo.isLocal ? "LOCAL" : currentRepo.selectedRevision,
            isLocal: Boolean(currentRepo.isLocal),
            title: params.title,
            description: params.description,
            stackTrace: params.stackTrace,
            repoFilePaths: repoFilePaths.length > 0 ? repoFilePaths : undefined,
            inMemorySnippets:
              Object.keys(inMemorySnippets).length > 0 ? inMemorySnippets : undefined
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
    },
    [currentRepo, files]
  );

  const handleAnalyze = async () => {
    await runAnalysis({ title, description, stackTrace });
  };

  const handleInvestigateIssueTraceback = (issue: IssueTriageItem, tb: string) => {
    const nextTitle = `#${issue.number}: ${issue.title}`;
    const nextDesc = issue.body_preview || "";
    setTitle(nextTitle);
    setDescription(nextDesc);
    setStackTrace(tb);
    setActiveMode("manual");
    void runAnalysis({ title: nextTitle, description: nextDesc, stackTrace: tb });
  };

  const copyReport = async () => {
    if (analysisResult?.reproducibleReport) {
      await copyToClipboard(analysisResult.reproducibleReport);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleTrackIssueCase = (
    issue: IssueTriageItem,
    report: IssueInvestigationReport | null
  ) => {
    const now = new Date().toISOString();
    const firstFrame = report?.mapped_frames?.[0];
    const nextCase: DebugCaseItem = {
      id: `issue-${activeRepoKey}-${issue.number}`,
      repoKey: activeRepoKey,
      commitSha: currentRepo?.selectedRevision || "HEAD",
      title: `#${issue.number}: ${issue.title}`,
      sourceType: "issue",
      issueNumber: issue.number,
      issueUrl: issue.html_url,
      severity: issue.severity,
      status: report?.extracted_traceback ? "investigating" : "triaged",
      culpritFile: firstFrame?.file_path,
      startLine: firstFrame?.crash_line,
      summary: issue.body_preview || `GitHub issue #${issue.number}`,
      stackTrace: report?.extracted_traceback || undefined,
      reproducibleReport: report?.pr_draft_markdown,
      createdAt: now,
      updatedAt: now
    };
    const updated = saveDebugCase(nextCase);
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
    showToast(`Tracked issue #${issue.number} in Cases`);
  };

  const handleTrackTraceCase = () => {
    if (!analysisResult || !currentRepo) return;
    const now = new Date().toISOString();
    const primary = analysisResult.hypotheses[0];
    const nextCase: DebugCaseItem = {
      id: `trace-${Date.now()}`,
      repoKey: currentRepo.fullName,
      commitSha: currentRepo.selectedRevision || "HEAD",
      title: title || `${analysisResult.parsedTrace.errorType || "Runtime"} crash`,
      sourceType: "trace",
      severity: analysisResult.candidatePatch?.confidence === "high" ? "critical" : "medium",
      status: analysisResult.candidatePatch ? "patch_ready" : "investigating",
      culpritFile: primary?.culpritFile !== "Unknown" ? primary?.culpritFile : undefined,
      startLine: primary?.startLine,
      summary: primary?.explanation || "Stack trace investigation",
      stackTrace,
      errorCategory: analysisResult.errorCategory,
      fixGuidance: analysisResult.fixGuidance,
      relatedTestFiles: analysisResult.relatedTestFiles,
      parsedTrace: analysisResult.parsedTrace,
      hypotheses: analysisResult.hypotheses,
      candidatePatch: analysisResult.candidatePatch,
      suggestedTests: analysisResult.suggestedTests,
      reproducibleReport: analysisResult.reproducibleReport,
      createdAt: now,
      updatedAt: now
    };
    const updated = saveDebugCase(nextCase);
    setCases(updated.filter((c) => c.repoKey === currentRepo.fullName));
    showToast("Saved investigation to Cases");
  };

  const handleTrackQueryHit = (q: string, hit: BugQueryHit) => {
    if (!currentRepo) return;
    const now = new Date().toISOString();
    const nextCase: DebugCaseItem = {
      id: `query-${hit.filePath}-${hit.startLine}`,
      repoKey: currentRepo.fullName,
      commitSha: currentRepo.selectedRevision || "HEAD",
      title: `Symptom: ${q.slice(0, 64)}`,
      sourceType: "query",
      severity: hit.tags.includes("error-site") ? "medium" : "low",
      status: "triaged",
      culpritFile: hit.filePath,
      startLine: hit.startLine,
      summary: `Matched ${hit.reason} (${hit.matchedTerms.join(", ")})`,
      createdAt: now,
      updatedAt: now
    };
    const updated = saveDebugCase(nextCase);
    setCases(updated.filter((c) => c.repoKey === currentRepo.fullName));
    showToast("Added culprit match to Cases");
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

  const handleOpenCaseInPatchReview = (item: DebugCaseItem) => {
    setActiveInvestigation({
      id: item.id,
      repoKey: item.repoKey,
      commitSha: item.commitSha,
      title: item.title,
      description: item.summary,
      stackTrace: item.stackTrace || "",
      parsedTrace: item.parsedTrace || { frames: [] },
      hypotheses:
        item.hypotheses ||
        (item.culpritFile
          ? [
              {
                id: "case-hypo-1",
                rank: 1,
                culpritFile: item.culpritFile,
                startLine: item.startLine || 1,
                confidence: "medium",
                explanation: item.summary,
                evidenceCitations: []
              }
            ]
          : []),
      candidatePatch: item.candidatePatch,
      suggestedTests: item.suggestedTests || [
        "Add a regression test reproducing this bug before applying changes."
      ],
      reproducibleReport: item.reproducibleReport || item.summary,
      createdAt: item.createdAt
    });
    router.push("/patches");
  };

  const handleUpdateCaseStatus = (caseId: string, status: DebugCaseStatus) => {
    const existing = cases.find((c) => c.id === caseId);
    if (!existing) return;
    const updated = saveDebugCase({
      ...existing,
      status,
      updatedAt: new Date().toISOString()
    });
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
  };

  const handleUpdateCaseNotes = (caseId: string, notes: string) => {
    const existing = cases.find((c) => c.id === caseId);
    if (!existing) return;
    const updated = saveDebugCase({
      ...existing,
      notes,
      updatedAt: new Date().toISOString()
    });
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
  };

  const handleRemoveCase = (caseId: string) => {
    const updated = removeDebugCase(caseId);
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
  };

  const criticalCount = issues.filter((i) => i.severity === "critical").length;
  const tracebackCount = issues.filter((i) => i.has_traceback).length;

  return (
    <div className="space-y-5">
      {/* Header & Status Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-theme-text flex items-center gap-2">
              <Bug className="w-5 h-5 text-theme-red" />
              <span>Bug Resolution &amp; Debugging Workbench</span>
            </h1>
            <Badge variant={pythonEngineOnline ? "success" : "neutral"} size="sm">
              {pythonEngineOnline ? "Python AST/LibCST Online" : "In-Memory Engine"}
            </Badge>
          </div>
          <p className="text-xs text-theme-text-muted mt-0.5">
            Triage open issues, trace multi-language crashes to exact source lines, solve symptom
            queries, and track verified patch handoffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {caseToast && (
            <Badge variant="success" size="sm">
              {caseToast}
            </Badge>
          )}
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

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveMode("triage");
            setFilter("all");
          }}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-blue transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">Open Issues</div>
          <div className="text-xl font-bold text-theme-text mt-0.5">{issues.length}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveMode("triage");
            setFilter("critical");
          }}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-red transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">
            High Severity
          </div>
          <div className="text-xl font-bold text-theme-danger-text mt-0.5">{criticalCount}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveMode("triage");
            setFilter("traceback");
          }}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-blue transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">
            With Traceback
          </div>
          <div className="text-xl font-bold text-theme-blue mt-0.5">{tracebackCount}</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveMode("cases")}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-green transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">Tracked Cases</div>
          <div className="text-xl font-bold text-theme-green-text mt-0.5">{cases.length}</div>
        </button>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-theme-border bg-theme-surface p-1 font-mono text-xs">
        {[
          { id: "triage" as const, label: "Issue Triage Board", icon: Bug },
          { id: "manual" as const, label: "Paste Custom Stack Trace", icon: Terminal },
          { id: "query" as const, label: "Bug Query Solver", icon: Search },
          { id: "cases" as const, label: `Cases (${cases.length})`, icon: Layers }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveMode(tab.id)}
              className={`px-3 py-2 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                active
                  ? "bg-theme-blue text-white font-semibold"
                  : "text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Non-blocking GitHub Rate Limit Notice */}
      {rateLimitHit && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-theme-warning-surface border border-theme-yellow/40 text-theme-warning-text text-xs font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>GitHub Rate Limit Reached:</strong> Add an optional GitHub PAT or sign in with
              GitHub to raise your quota to 5,000 req/hr.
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

      {/* Active Workbench Pane */}
      {activeMode === "triage" && (
        <IssueTriageView
          currentRepoIsLocal={Boolean(currentRepo?.isLocal)}
          hasRepoOrSample={Boolean(currentRepo || isSampleTriage)}
          issues={issues}
          triageLoading={triageLoading}
          triageError={triageError}
          rateLimitHit={rateLimitHit}
          isSampleTriage={isSampleTriage}
          filter={filter}
          setFilter={setFilter}
          selectedIssue={selectedIssue}
          investigation={investigation}
          investigating={investigating}
          investigationError={investigationError}
          copiedPrDraft={copiedPrDraft}
          pythonEngineOnline={pythonEngineOnline}
          onOpenImport={() => setIsImportModalOpen(true)}
          onLoadSample={() => {
            setIsSampleTriage(true);
            void loadTriageBoard(true);
          }}
          onRefresh={() => void loadTriageBoard(isSampleTriage)}
          onSelectIssue={(issue) => void handleSelectIssue(issue)}
          onCloseDrawer={() => {
            setSelectedIssue(null);
            setInvestigation(null);
          }}
          onCopyPrDraft={() => void handleCopyPrDraft()}
          onInvestigateTraceback={handleInvestigateIssueTraceback}
          onTrackCase={handleTrackIssueCase}
          trackedIssueNumbers={trackedIssueNumbers}
        />
      )}

      {activeMode === "manual" && (
        <TraceInvestigatorView
          currentRepo={currentRepo}
          files={files}
          samplePresets={samplePresets}
          title={title}
          setTitle={setTitle}
          description={description}
          setDescription={setDescription}
          stackTrace={stackTrace}
          setStackTrace={setStackTrace}
          loading={loading}
          error={error}
          copied={copied}
          analysisResult={analysisResult}
          onOpenImport={() => setIsImportModalOpen(true)}
          onAnalyze={() => void handleAnalyze()}
          onCopyReport={() => void copyReport()}
          onSendToPatchReview={handleSendToPatchReview}
          onTrackCase={handleTrackTraceCase}
        />
      )}

      {activeMode === "query" && (
        <BugQuerySolverView
          currentRepo={currentRepo}
          files={files}
          onOpenImport={() => setIsImportModalOpen(true)}
          onTrackHit={handleTrackQueryHit}
        />
      )}

      {activeMode === "cases" && (
        <CaseQueueView
          repoKey={activeRepoKey}
          cases={cases}
          onUpdateStatus={handleUpdateCaseStatus}
          onUpdateNotes={handleUpdateCaseNotes}
          onRemoveCase={handleRemoveCase}
          onOpenPatchReview={handleOpenCaseInPatchReview}
        />
      )}

      <SaveSnapshotModal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} />
    </div>
  );
}
