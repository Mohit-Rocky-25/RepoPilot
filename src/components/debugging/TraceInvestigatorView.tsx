"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  BookmarkPlus,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  FileCode,
  FileText,
  FlaskConical,
  GitPullRequest,
  Loader2,
  Sparkles,
  Wand2
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { clientFetch } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { buildRawGitHubUrl } from "@/lib/rawCdnFetcher";
import type {
  BugHypothesis,
  PatchProposal,
  RepositoryFile,
  RepositoryReference
} from "@repopilot/core";
import type { DiffValidationResult, ParsedTrace, StackFrame } from "@repopilot/debugging";
import { buildAiFixPrompt, getCodeWindow, type SampleTracePreset } from "@/lib/debugWorkbench";

export interface DebugAnalysisPayload {
  parsedTrace: ParsedTrace;
  hypotheses: BugHypothesis[];
  candidatePatch?: PatchProposal;
  diffValidation?: DiffValidationResult;
  frameSnippets?: Record<string, string>;
  suggestedTests: string[];
  reproducibleReport: string;
  detectedFramework?: string;
  errorCategory?: string;
  fixGuidance?: string[];
  relatedTestFiles?: string[];
  crashingLineContent?: string;
  aiStatus?: "used" | "diff_rejected" | "unavailable" | "failed" | "skipped";
  aiNote?: string;
}

interface TraceInvestigatorViewProps {
  currentRepo: RepositoryReference | null;
  files: RepositoryFile[];
  samplePresets: SampleTracePreset[];
  title: string;
  setTitle: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  stackTrace: string;
  setStackTrace: (v: string) => void;
  loading: boolean;
  error: string | null;
  pythonEngineWarning?: string | null;
  isSampleTarget?: boolean;
  copied: boolean;
  analysisResult: DebugAnalysisPayload | null;
  onOpenImport: () => void;
  onAnalyze: () => void;
  onCopyReport: () => void;
  onSendToPatchReview: () => void;
  onTrackCase: () => void;
}

export const TraceInvestigatorView: React.FC<TraceInvestigatorViewProps> = ({
  currentRepo,
  files,
  samplePresets,
  title,
  setTitle,
  description,
  setDescription,
  stackTrace,
  setStackTrace,
  loading,
  error,
  pythonEngineWarning,
  isSampleTarget = false,
  copied,
  analysisResult,
  onOpenImport,
  onAnalyze,
  onCopyReport,
  onSendToPatchReview,
  onTrackCase
}) => {
  const [wrapLines, setWrapLines] = useState(true);
  const [showAllFrames, setShowAllFrames] = useState(false);
  const [activeFrameIdx, setActiveFrameIdx] = useState(0);
  const [remoteSnippets, setRemoteSnippets] = useState<Record<string, string>>({});
  const [loadingFrameFile, setLoadingFrameFile] = useState<string | null>(null);
  const [frameFetchError, setFrameFetchError] = useState<Record<string, string>>({});
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedTest, setCopiedTest] = useState(false);
  const [copyWarning, setCopyWarning] = useState<string | null>(null);
  const copyPromptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyWarnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyPromptTimerRef.current) clearTimeout(copyPromptTimerRef.current);
      if (copyTestTimerRef.current) clearTimeout(copyTestTimerRef.current);
      if (copyWarnTimerRef.current) clearTimeout(copyWarnTimerRef.current);
    };
  }, []);

  // Reset frame selection and cached remote snippets on each new analysis result
  useEffect(() => {
    setActiveFrameIdx(0);
    setShowAllFrames(false);
    setRemoteSnippets({});
    setFrameFetchError({});
  }, [analysisResult]);

  const showCopyWarning = (msg: string) => {
    if (copyWarnTimerRef.current) clearTimeout(copyWarnTimerRef.current);
    setCopyWarning(msg);
    copyWarnTimerRef.current = setTimeout(() => setCopyWarning(null), 2600);
  };

  const visibleFrames = useMemo(() => {
    const all = analysisResult?.parsedTrace.frames || [];
    if (showAllFrames) return all;
    const userOnly = all.filter((f) => f.isUserCode);
    return userOnly.length > 0 ? userOnly : all;
  }, [analysisResult, showAllFrames]);

  const activeFrame: StackFrame | undefined =
    visibleFrames[Math.min(activeFrameIdx, Math.max(0, visibleFrames.length - 1))];

  const activeFileContent = useMemo(() => {
    if (!activeFrame) return "";
    const inMem = files.find((f) => f.path === activeFrame.filePath)?.content;
    if (typeof inMem === "string" && inMem.length > 0) return inMem;
    const fromServer = analysisResult?.frameSnippets?.[activeFrame.filePath];
    if (typeof fromServer === "string" && fromServer.length > 0) return fromServer;
    return remoteSnippets[activeFrame.filePath] || "";
  }, [activeFrame, files, analysisResult?.frameSnippets, remoteSnippets]);

  const codeWindow = useMemo(() => {
    if (!activeFrame || !activeFileContent) return null;
    return getCodeWindow(activeFileContent, activeFrame.lineNumber, 6);
  }, [activeFrame, activeFileContent]);

  // Auto-load snippet for active frame (including frame 0) if missing from files[] & frameSnippets
  useEffect(() => {
    if (!activeFrame || !currentRepo || currentRepo.isLocal) return;
    if (activeFileContent) return;
    const filePath = activeFrame.filePath;
    if (frameFetchError[filePath]) return;

    let cancelled = false;
    setLoadingFrameFile(filePath);

    const fetchFrameSnippet = async () => {
      const sha = currentRepo.selectedRevision || currentRepo.defaultBranch || "HEAD";
      try {
        if (currentRepo.visibility !== "private") {
          try {
            const rawUrl = buildRawGitHubUrl(currentRepo.owner, currentRepo.repo, sha, filePath);
            const rawRes = await fetch(rawUrl);
            if (rawRes.ok) {
              const text = await rawRes.text();
              if (!cancelled) {
                setRemoteSnippets((prev) => ({ ...prev, [filePath]: text }));
              }
              return;
            }
          } catch {
            // Fall through to authenticated server proxy
          }
        }

        const qs = new URLSearchParams({
          owner: currentRepo.owner,
          repo: currentRepo.repo,
          sha,
          path: filePath
        });
        const proxyRes = await clientFetch(`/api/github/file?${qs.toString()}`);
        if (proxyRes.ok) {
          const data = (await proxyRes.json()) as { content?: unknown };
          if (typeof data.content === "string") {
            if (!cancelled) {
              setRemoteSnippets((prev) => ({ ...prev, [filePath]: data.content as string }));
            }
            return;
          }
        }
        if (!cancelled) {
          setFrameFetchError((prev) => ({
            ...prev,
            [filePath]: `Could not load ${filePath} (HTTP ${proxyRes.status}).`
          }));
        }
      } catch {
        if (!cancelled) {
          setFrameFetchError((prev) => ({
            ...prev,
            [filePath]: `Source preview unavailable for ${filePath}.`
          }));
        }
      } finally {
        if (!cancelled) {
          setLoadingFrameFile((curr) => (curr === filePath ? null : curr));
        }
      }
    };

    void fetchFrameSnippet();
    return () => {
      cancelled = true;
    };
  }, [activeFrame, activeFileContent, currentRepo, frameFetchError]);

  const handleSelectFrame = (idx: number) => {
    setActiveFrameIdx(idx);
  };

  const buildExploreHref = (filePath: string, line?: number) => {
    const params = new URLSearchParams();
    if (currentRepo && !currentRepo.isLocal) {
      params.set("owner", currentRepo.owner);
      params.set("repo", currentRepo.repo);
      if (currentRepo.selectedRevision) params.set("sha", currentRepo.selectedRevision);
    }
    params.set("file", filePath);
    if (line) params.set("line", String(line));
    return `/explore?${params.toString()}`;
  };

  const handleCopyAiPrompt = async () => {
    if (!currentRepo || !analysisResult) return;
    const culprit =
      analysisResult.parsedTrace.frames.find((f) => f.isUserCode) ||
      analysisResult.parsedTrace.frames[0];
    const culpritFile = culprit?.filePath || "unknown";
    const culpritContent =
      files.find((f) => f.path === culpritFile)?.content ||
      analysisResult.frameSnippets?.[culpritFile] ||
      remoteSnippets[culpritFile] ||
      "";

    const prompt = buildAiFixPrompt({
      repoKey: currentRepo.fullName,
      commitSha: currentRepo.selectedRevision || "HEAD",
      title,
      stackTrace,
      culpritFile,
      crashLine: culprit?.lineNumber || 1,
      fileContent: culpritContent,
      errorCategory: analysisResult.errorCategory
    });
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      if (copyPromptTimerRef.current) clearTimeout(copyPromptTimerRef.current);
      setCopiedPrompt(true);
      copyPromptTimerRef.current = setTimeout(() => setCopiedPrompt(false), 2000);
    } else {
      showCopyWarning("Clipboard blocked by browser — copy prompt manually.");
    }
  };

  const handleCopyTest = async () => {
    const testText = (analysisResult?.suggestedTests || []).join("\n\n");
    if (!testText) return;
    const ok = await copyTextToClipboard(testText);
    if (ok) {
      if (copyTestTimerRef.current) clearTimeout(copyTestTimerRef.current);
      setCopiedTest(true);
      copyTestTimerRef.current = setTimeout(() => setCopiedTest(false), 2000);
    } else {
      showCopyWarning("Clipboard blocked by browser — copy test manually.");
    }
  };

  const hasValidatedPatch =
    analysisResult?.aiStatus === "used" && Boolean(analysisResult?.candidatePatch);
  const diffRejected =
    analysisResult?.aiStatus === "diff_rejected" ||
    Boolean(analysisResult?.diffValidation && !analysisResult.diffValidation.valid);

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center space-y-3">
        <Bug className="w-10 h-10 text-theme-text-muted mx-auto" />
        <p className="text-xs font-mono text-theme-text-muted">
          Import a GitHub repository or open a local folder to paste and analyze custom stack
          traces.
        </p>
        <Button variant="primary" size="md" onClick={onOpenImport}>
          Import Repository
        </Button>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Input Column */}
      <div className="lg:col-span-5 space-y-4">
        <Card className="p-4 space-y-4">
          {samplePresets.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-mono text-theme-text-muted flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-theme-blue" />
                <span>Quick sample trace for this repo:</span>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {samplePresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setTitle(preset.title);
                      setDescription(preset.description);
                      setStackTrace(preset.stackTrace);
                    }}
                    className="px-2.5 py-1 rounded-md bg-theme-surface-alt hover:bg-theme-blue-surface border border-theme-border hover:border-theme-blue/40 text-[11px] font-mono text-theme-text transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isSampleTarget && (
            <div className="p-2.5 rounded-lg bg-theme-blue-surface border border-theme-blue/30 text-theme-blue-text text-xs font-mono flex items-center justify-between gap-2">
              <span>Analyzing against sample repository: {currentRepo.fullName}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="debug-bug-title"
              className="text-xs font-mono text-theme-text-muted block mb-1"
            >
              Bug Title / Summary
            </label>
            <Input
              id="debug-bug-title"
              placeholder="e.g. TypeError when parsing nested tree nodes"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="debug-bug-description"
              className="text-xs font-mono text-theme-text-muted block mb-1"
            >
              Context / Reproduction Steps
            </label>
            <textarea
              id="debug-bug-description"
              rows={2}
              placeholder="What were you doing when this happened?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md bg-theme-surface-alt border border-theme-border p-2.5 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="debug-stack-trace"
                className="text-xs font-mono text-theme-text-muted"
              >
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
              id="debug-stack-trace"
              rows={9}
              placeholder="Paste Node.js, Python, Go, or Rust stack trace here..."
              value={stackTrace}
              onChange={(e) => setStackTrace(e.target.value)}
              className={`w-full rounded-md bg-theme-surface-alt border border-theme-border p-2.5 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue ${
                wrapLines ? "whitespace-pre-wrap" : "whitespace-pre overflow-x-auto"
              }`}
            />
          </div>

          {pythonEngineWarning && (
            <div className="p-2.5 rounded-lg bg-theme-warning-surface border border-theme-yellow/40 text-theme-warning-text text-xs font-mono">
              {pythonEngineWarning}
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono">
              {error}
            </div>
          )}

          <Button
            variant="primary"
            size="md"
            onClick={onAnalyze}
            disabled={loading || !stackTrace.trim()}
            icon={
              loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bug className="w-4 h-4" />
            }
            className="w-full"
          >
            {loading ? "Tracing Stack Frames..." : "Analyze & Map Culprit Files"}
          </Button>
        </Card>
      </div>

      {/* Results Column */}
      <div className="lg:col-span-7 space-y-4">
        {!analysisResult ? (
          <Card className="p-10 text-center space-y-2 text-xs font-mono text-theme-text-muted">
            <Bug className="w-8 h-8 mx-auto text-theme-text-subtle" />
            <p className="text-theme-text font-semibold text-sm font-sans">
              Ready to diagnose Node, Python, Go, Rust, Java &amp; C# crashes
            </p>
            <p className="max-w-md mx-auto">
              Paste a stack trace on the left (or pick a quick sample preset) to isolate user-code
              frames, preview the failing lines, classify root causes, and draft a verified patch
              handoff.
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {/* Error Summary & Action Bar */}
            <Card className="p-5 space-y-4">
              <div className="space-y-3 pb-3 border-b border-theme-border">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-theme-green shrink-0" />
                    <h2 className="text-sm font-semibold text-theme-text">
                      Mapped Frames ({analysisResult.parsedTrace.frames.length})
                    </h2>
                    {analysisResult.errorCategory && (
                      <Badge variant="primary" size="sm">
                        {analysisResult.errorCategory}
                      </Badge>
                    )}
                    {analysisResult.detectedFramework && (
                      <Badge variant="neutral" size="sm">
                        {analysisResult.detectedFramework}
                      </Badge>
                    )}
                  </div>
                  {(analysisResult.parsedTrace.errorType ||
                    analysisResult.parsedTrace.errorMessage) && (
                    <p className="text-xs font-mono text-theme-danger-text break-words leading-relaxed">
                      {analysisResult.parsedTrace.errorType || "Error"}:{" "}
                      {analysisResult.parsedTrace.errorMessage || "Unhandled failure"}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onTrackCase}
                    icon={<BookmarkPlus className="w-3.5 h-3.5" />}
                  >
                    Track Case
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onCopyReport}
                    icon={
                      copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />
                    }
                  >
                    {copied ? "Copied" : "Copy Report"}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyAiPrompt()}
                    icon={
                      copiedPrompt ? (
                        <Check className="w-3.5 h-3.5 text-theme-green" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" />
                      )
                    }
                  >
                    {copiedPrompt ? "Copied Prompt" : "AI Fix Prompt"}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={onSendToPatchReview}
                    icon={<GitPullRequest className="w-3.5 h-3.5" />}
                  >
                    Send to Patch Review
                  </Button>
                </div>
                {copyWarning && (
                  <p className="text-[11px] font-mono text-theme-warning-text">{copyWarning}</p>
                )}
              </div>

              {/* Honest AI Diff Drafting & Validation Status Banner */}
              {hasValidatedPatch ? (
                <div className="p-2.5 rounded-lg border text-xs font-mono flex items-start gap-2 bg-theme-green-surface border-theme-green/30 text-theme-green-text">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    {analysisResult.aiNote ||
                      `Candidate diff for ${analysisResult.candidatePatch?.filePath} validated in memory (unverified: run tests locally).`}
                  </span>
                </div>
              ) : diffRejected ? (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border text-xs font-mono flex items-start gap-2 bg-theme-danger-surface border-theme-red/30 text-theme-danger-text"
                >
                  <AlertOctagon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">AI diff rejected by in-memory validator</div>
                    {analysisResult.aiNote && <div>{analysisResult.aiNote}</div>}
                    {analysisResult.diffValidation?.error &&
                      (!analysisResult.aiNote ||
                        !analysisResult.aiNote.includes(analysisResult.diffValidation.error)) && (
                        <div>{analysisResult.diffValidation.error}</div>
                      )}
                  </div>
                </div>
              ) : analysisResult.aiStatus === "failed" ? (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border text-xs font-mono flex items-start gap-2 bg-theme-danger-surface border-theme-red/30 text-theme-danger-text"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    {analysisResult.aiNote ||
                      "AI diff generation failed; showing deterministic analysis only."}
                  </span>
                </div>
              ) : analysisResult.aiNote ? (
                <div className="p-2.5 rounded-lg border text-xs font-mono flex items-start gap-2 bg-theme-warning-surface border-theme-yellow/40 text-theme-warning-text">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{analysisResult.aiNote}</span>
                </div>
              ) : null}

              {/* Chained Exceptions Timeline (Python) */}
              {analysisResult.parsedTrace.chainedExceptions &&
                analysisResult.parsedTrace.chainedExceptions.length > 0 && (
                  <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5 text-xs font-mono">
                    <div className="text-theme-text font-semibold">Chained Exception History</div>
                    {analysisResult.parsedTrace.chainedExceptions.map((exc, i) => (
                      <div key={i} className="text-theme-text-muted">
                        Cause {i + 1}: <span className="text-theme-danger-text">{exc.type}</span> —{" "}
                        {exc.message}
                      </div>
                    ))}
                  </div>
                )}

              {/* Interactive Call-Stack Inspector */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-theme-text">
                    Call Stack Inspector
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllFrames(!showAllFrames);
                      setActiveFrameIdx(0);
                    }}
                    className="text-[11px] font-mono text-theme-blue hover:underline cursor-pointer"
                  >
                    {showAllFrames
                      ? "Show User Code Only"
                      : `Show All Frames (${analysisResult.parsedTrace.frames.length})`}
                  </button>
                </div>

                <div className="space-y-1.5">
                  {visibleFrames.map((frame, idx) => {
                    const isSelected = activeFrame === frame;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectFrame(idx)}
                        className={`w-full text-left p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs font-mono transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-theme-blue/5 border-theme-blue"
                            : "bg-theme-surface-alt border-theme-border hover:border-theme-blue/50"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileCode className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                          <span className="truncate text-theme-text">
                            {frame.filePath}:{frame.lineNumber || "?"}
                            {frame.functionName ? ` · ${frame.functionName}()` : ""}
                          </span>
                          <Badge variant={frame.isUserCode ? "success" : "neutral"} size="sm">
                            {frame.isUserCode ? "User" : frame.isDependency ? "Vendor" : "Frame"}
                          </Badge>
                        </div>
                        <Link
                          href={buildExploreHref(frame.filePath, frame.lineNumber || 1)}
                          onClick={(e) => e.stopPropagation()}
                          className="text-theme-blue hover:underline shrink-0"
                        >
                          Inspect →
                        </Link>
                      </button>
                    );
                  })}
                </div>

                {/* Inline Source Code Preview for Selected Frame */}
                {activeFrame && (
                  <div className="rounded-lg border border-theme-border bg-theme-code-bg overflow-hidden">
                    <div className="px-3 py-1.5 border-b border-theme-border/30 flex items-center justify-between text-[11px] font-mono text-theme-code-comment">
                      <span className="truncate">
                        {activeFrame.filePath}:{activeFrame.lineNumber}
                      </span>
                      {loadingFrameFile === activeFrame.filePath && (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      )}
                    </div>
                    {codeWindow && codeWindow.lines.length > 0 ? (
                      <div className="overflow-x-auto py-2 text-[11px] font-mono leading-relaxed">
                        {codeWindow.lines.map((line) => (
                          <div
                            key={line.number}
                            className={`flex px-3 ${
                              line.isTarget
                                ? "bg-theme-red/25 text-white font-semibold"
                                : "text-theme-code-text/90"
                            }`}
                          >
                            <span className="w-9 shrink-0 select-none text-theme-code-comment text-right pr-3">
                              {line.number}
                            </span>
                            <pre className="whitespace-pre flex-1">{line.text || " "}</pre>
                          </div>
                        ))}
                      </div>
                    ) : loadingFrameFile === activeFrame.filePath ? (
                      <div className="p-3 text-[11px] font-mono text-theme-code-comment flex items-center gap-2">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Loading source snippet for {activeFrame.filePath}...</span>
                      </div>
                    ) : frameFetchError[activeFrame.filePath] ? (
                      <div className="p-3 text-[11px] font-mono text-theme-code-comment">
                        {frameFetchError[activeFrame.filePath]} Click &ldquo;Inspect →&rdquo; to
                        open in Explorer.
                      </div>
                    ) : (
                      <div className="p-3 text-[11px] font-mono text-theme-code-comment">
                        Source snippet not loaded in memory yet. Click &ldquo;Inspect →&rdquo; to
                        open the full file in Explorer.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Ranked Hypotheses */}
              {analysisResult.hypotheses.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-theme-border">
                  <h3 className="text-xs font-mono font-semibold text-theme-text flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-theme-blue" />
                    <span>Ranked Hypotheses</span>
                  </h3>
                  {analysisResult.hypotheses.map((h, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs space-y-1"
                    >
                      <div className="font-semibold text-theme-text font-mono">
                        #{h.rank} · {h.culpritFile} ({h.confidence})
                      </div>
                      <p className="text-theme-text-muted leading-relaxed">{h.explanation}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Actionable Fix Checklist & Related Test Files */}
              {analysisResult.fixGuidance?.length || analysisResult.relatedTestFiles?.length ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-theme-border">
                  {analysisResult.fixGuidance && analysisResult.fixGuidance.length > 0 && (
                    <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5">
                      <div className="text-[11px] font-mono font-semibold text-theme-text uppercase">
                        Resolution Checklist
                      </div>
                      <ul className="space-y-1 text-xs text-theme-text-muted list-disc pl-4">
                        {analysisResult.fixGuidance.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {analysisResult.relatedTestFiles &&
                    analysisResult.relatedTestFiles.length > 0 && (
                      <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5">
                        <div className="text-[11px] font-mono font-semibold text-theme-text uppercase flex items-center gap-1">
                          <FlaskConical className="w-3 h-3 text-theme-green" />
                          <span>Related Test Files</span>
                        </div>
                        <ul className="space-y-1 text-xs font-mono">
                          {analysisResult.relatedTestFiles.map((tf) => (
                            <li key={tf}>
                              <Link
                                href={buildExploreHref(tf)}
                                className="text-theme-blue hover:underline break-all"
                              >
                                {tf}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              ) : null}

              {/* Regression Test Scaffold */}
              {analysisResult.suggestedTests.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-theme-border">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-theme-text">
                      Suggested Regression Test ({analysisResult.detectedFramework || "checklist"})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyTest()}
                      className="text-[11px] font-mono text-theme-blue hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      {copiedTest ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedTest ? "Copied" : "Copy Test"}</span>
                    </button>
                  </div>
                  <pre className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-text overflow-x-auto whitespace-pre-wrap">
                    {analysisResult.suggestedTests.join("\n\n")}
                  </pre>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};
