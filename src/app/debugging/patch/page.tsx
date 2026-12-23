"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  GitCommit,
  GitPullRequest,
  Loader2,
  ShieldCheck,
  Trash2
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { clientFetch } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { downloadTextFile } from "@/lib/download";
import { verifyUnifiedDiff, type DiffVerificationResult } from "@/lib/diffVerifier";
import { buildRawGitHubUrl } from "@/lib/rawCdnFetcher";
import {
  loadDebugCases,
  saveDebugCase,
  type DebugCaseItem,
  type DebugCaseStatus
} from "@/lib/debugWorkbench";

type SourceStatus = "idle" | "loading" | "loaded" | "unavailable";

export default function PatchesPage() {
  const { currentRepo, files, activeInvestigation, setActiveInvestigation, setIsImportModalOpen } =
    useRepository();

  const [copiedDiff, setCopiedDiff] = useState(false);
  const [copiedPR, setCopiedPR] = useState(false);
  const [verification, setVerification] = useState<DiffVerificationResult | null>(null);
  const [showPatchedPreview, setShowPatchedPreview] = useState(false);

  // Interactive manual/edited diff verifier state
  const [manualFilePath, setManualFilePath] = useState("");
  const [manualDiffText, setManualDiffText] = useState("");
  const [manualSource, setManualSource] = useState<string | null>(null);
  const [sourceStatus, setSourceStatus] = useState<SourceStatus>("idle");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [pastedOriginalSource, setPastedOriginalSource] = useState("");
  const [showOriginalInput, setShowOriginalInput] = useState(false);

  const [cases, setCases] = useState<DebugCaseItem[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [noticeVariant, setNoticeVariant] = useState<"success" | "warning">("success");

  const seededKeyRef = useRef<string | null>(null);
  const lastSavedManualIdRef = useRef<string | null>(null);
  const prevFilePathRef = useRef<string>("");
  const copyDiffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyPrTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const candidate = activeInvestigation?.candidatePatch;

  useEffect(() => {
    return () => {
      if (copyDiffTimerRef.current) clearTimeout(copyDiffTimerRef.current);
      if (copyPrTimerRef.current) clearTimeout(copyPrTimerRef.current);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  const flashNotice = (msg: string, variant: "success" | "warning" = "success") => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setNoticeVariant(variant);
    setStatusNotice(msg);
    statusTimerRef.current = setTimeout(() => setStatusNotice(null), 2600);
  };

  useEffect(() => {
    setCases(loadDebugCases(currentRepo?.fullName));
  }, [currentRepo?.fullName, activeInvestigation?.id]);

  // Seed interactive diff editor ONCE per activeInvestigation / candidate change.
  // Never re-seed on unrelated hypothesis array updates or when the user clears inputs.
  useEffect(() => {
    if (!activeInvestigation) {
      seededKeyRef.current = null;
      return;
    }

    const seedKey = `${activeInvestigation.id}::${candidate?.filePath || ""}::${candidate?.diff || ""}`;
    if (seededKeyRef.current === seedKey) return;
    seededKeyRef.current = seedKey;

    if (candidate?.filePath) {
      setManualFilePath(candidate.filePath);
      setManualDiffText(candidate.diff || "");
    } else {
      const culprit = activeInvestigation.hypotheses?.[0]?.culpritFile;
      setManualFilePath(culprit && culprit !== "Unknown" ? culprit : "");
      setManualDiffText(candidate?.diff || "");
    }
    setPastedOriginalSource("");
    setShowOriginalInput(false);
    setShowPatchedPreview(false);
  }, [activeInvestigation, candidate?.filePath, candidate?.diff]);

  const effectiveFilePath = manualFilePath.trim();
  const effectiveDiff = manualDiffText.trim();

  // Clear pasted fallback source when target file path changes
  useEffect(() => {
    if (prevFilePathRef.current !== effectiveFilePath) {
      prevFilePathRef.current = effectiveFilePath;
      setPastedOriginalSource("");
      setShowPatchedPreview(false);
    }
  }, [effectiveFilePath]);

  // Resolve target file source from memory -> raw CDN (public) -> authenticated /api/github/file proxy
  useEffect(() => {
    let cancelled = false;

    if (!currentRepo || !effectiveFilePath) {
      setManualSource(null);
      setSourceStatus("idle");
      setSourceError(null);
      return;
    }

    const inMemory = files.find((f) => f.path === effectiveFilePath)?.content;
    if (typeof inMemory === "string") {
      setManualSource(inMemory);
      setSourceStatus("loaded");
      setSourceError(null);
      return;
    }

    if (currentRepo.isLocal) {
      setManualSource(null);
      setSourceStatus("unavailable");
      setSourceError(
        `Local file "${effectiveFilePath}" is not loaded in memory. Paste the original file below to verify hunks.`
      );
      return;
    }

    setManualSource(null);
    setSourceStatus("loading");
    setSourceError(null);

    const sha = currentRepo.selectedRevision || currentRepo.defaultBranch || "HEAD";

    const loadRemoteSource = async () => {
      try {
        if (currentRepo.visibility !== "private") {
          try {
            const rawUrl = buildRawGitHubUrl(
              currentRepo.owner,
              currentRepo.repo,
              sha,
              effectiveFilePath
            );
            const rawRes = await fetch(rawUrl);
            if (rawRes.ok) {
              const text = await rawRes.text();
              if (!cancelled) {
                setManualSource(text);
                setSourceStatus("loaded");
                setSourceError(null);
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
          path: effectiveFilePath
        });
        const proxyRes = await clientFetch(`/api/github/file?${qs.toString()}`);
        if (proxyRes.ok) {
          const data = (await proxyRes.json()) as { content?: unknown };
          if (typeof data.content === "string") {
            if (!cancelled) {
              setManualSource(data.content);
              setSourceStatus("loaded");
              setSourceError(null);
            }
            return;
          }
        }

        if (!cancelled) {
          setManualSource(null);
          setSourceStatus("unavailable");
          setSourceError(
            `Could not load "${effectiveFilePath}" (HTTP ${proxyRes.status}). Paste the original file below or open it in Explorer.`
          );
        }
      } catch {
        if (!cancelled) {
          setManualSource(null);
          setSourceStatus("unavailable");
          setSourceError(
            `Source unavailable for "${effectiveFilePath}". Paste the original file below or open it in Explorer.`
          );
        }
      }
    };

    void loadRemoteSource();
    return () => {
      cancelled = true;
    };
  }, [currentRepo, files, effectiveFilePath]);

  const effectiveSource =
    sourceStatus === "loaded"
      ? manualSource
      : pastedOriginalSource.length > 0
        ? pastedOriginalSource
        : null;
  const effectiveSourceStatus: SourceStatus =
    sourceStatus === "loaded"
      ? "loaded"
      : pastedOriginalSource.length > 0
        ? "loaded"
        : sourceStatus;

  // NEVER call verifyUnifiedDiff("", effectiveDiff) when source isn't loaded!
  useEffect(() => {
    if (!effectiveDiff || effectiveSourceStatus !== "loaded" || effectiveSource === null) {
      setVerification(null);
      return;
    }
    setVerification(verifyUnifiedDiff(effectiveSource, effectiveDiff));
  }, [effectiveSourceStatus, effectiveSource, effectiveDiff]);

  const diffStats = useMemo(() => {
    let added = 0;
    let removed = 0;
    if (!effectiveDiff) return { added, removed };
    for (const line of effectiveDiff.split(/\r?\n/)) {
      if (line.startsWith("+") && !line.startsWith("+++")) added++;
      if (line.startsWith("-") && !line.startsWith("---")) removed++;
    }
    return { added, removed };
  }, [effectiveDiff]);

  const buildExploreHref = (filePath: string) => {
    const params = new URLSearchParams();
    if (currentRepo && !currentRepo.isLocal) {
      params.set("owner", currentRepo.owner);
      params.set("repo", currentRepo.repo);
      if (currentRepo.selectedRevision) params.set("sha", currentRepo.selectedRevision);
    }
    params.set("file", filePath);
    return `/explore?${params.toString()}`;
  };

  const copyDiff = async (text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      if (copyDiffTimerRef.current) clearTimeout(copyDiffTimerRef.current);
      setCopiedDiff(true);
      copyDiffTimerRef.current = setTimeout(() => setCopiedDiff(false), 2000);
    } else {
      flashNotice("Clipboard blocked by browser — select diff manually.", "warning");
    }
  };

  const copyPRMarkdown = async (markdown: string) => {
    const ok = await copyTextToClipboard(markdown);
    if (ok) {
      if (copyPrTimerRef.current) clearTimeout(copyPrTimerRef.current);
      setCopiedPR(true);
      copyPrTimerRef.current = setTimeout(() => setCopiedPR(false), 2000);
    } else {
      flashNotice("Clipboard blocked by browser — copy PR draft manually.", "warning");
    }
  };

  const handleDownloadPatch = () => {
    if (!effectiveDiff) return;
    const filename = `${(effectiveFilePath || "fix").replace(/[^a-zA-Z0-9_-]/g, "_")}.patch`;
    const ok = downloadTextFile(filename, effectiveDiff + "\n", "text/x-diff;charset=utf-8");
    if (!ok) {
      flashNotice("Download failed in this browser environment.", "warning");
    }
  };

  const handleClearActive = () => {
    setActiveInvestigation(null);
    setManualFilePath("");
    setManualDiffText("");
    setManualSource(null);
    setSourceStatus("idle");
    setSourceError(null);
    setPastedOriginalSource("");
    setShowOriginalInput(false);
    setShowPatchedPreview(false);
    setVerification(null);
    seededKeyRef.current = null;
    lastSavedManualIdRef.current = null;
  };

  const handleMarkCaseStatus = (status: DebugCaseStatus) => {
    if (!currentRepo) return;
    if (!activeInvestigation && !effectiveDiff) return;

    const repoCases = loadDebugCases(currentRepo.fullName);
    const now = new Date().toISOString();

    const targetId = activeInvestigation
      ? activeInvestigation.id
      : lastSavedManualIdRef.current ||
        `manual-${currentRepo.fullName}-${(effectiveFilePath || "patch").replace(/[^a-zA-Z0-9_-]/g, "_")}-${Date.now()}`;

    if (!activeInvestigation) {
      lastSavedManualIdRef.current = targetId;
    }

    const existing = repoCases.find((c) => c.id === targetId);
    const confidence: "high" | "medium" | "low" =
      verification?.status === "VERIFIED_CLEAN"
        ? "high"
        : verification?.status === "FUZZY_MATCH"
          ? "medium"
          : "low";

    const patchRationale =
      candidate?.rationale && effectiveFilePath === candidate?.filePath
        ? candidate.rationale
        : effectiveSourceStatus === "loaded"
          ? `Human-reviewed unified diff (${verification?.status || "CHECKED"} in memory; run tests locally).`
          : "Manually pasted unified diff (source file was unavailable for in-memory verification).";

    const updated = saveDebugCase({
      ...(existing || {}),
      id: existing?.id || targetId,
      repoKey: currentRepo.fullName,
      commitSha:
        existing?.commitSha ||
        activeInvestigation?.commitSha ||
        currentRepo.selectedRevision ||
        currentRepo.defaultBranch ||
        "HEAD",
      title:
        existing?.title ||
        activeInvestigation?.title ||
        (effectiveFilePath ? `Manual patch: ${effectiveFilePath}` : "Manual patch draft"),
      sourceType: existing?.sourceType || "trace",
      issueNumber: existing?.issueNumber,
      issueUrl: existing?.issueUrl,
      severity: existing?.severity || "medium",
      status,
      culpritFile: effectiveFilePath || existing?.culpritFile,
      startLine: existing?.startLine,
      summary:
        existing?.summary ||
        activeInvestigation?.hypotheses?.[0]?.explanation ||
        activeInvestigation?.description ||
        (effectiveFilePath ? `Manual patch review for ${effectiveFilePath}` : "Manual patch review"),
      notes: existing?.notes,
      stackTrace: existing?.stackTrace ?? activeInvestigation?.stackTrace,
      errorCategory: existing?.errorCategory,
      fixGuidance: existing?.fixGuidance,
      relatedTestFiles: existing?.relatedTestFiles,
      parsedTrace: existing?.parsedTrace ?? activeInvestigation?.parsedTrace,
      hypotheses: existing?.hypotheses ?? activeInvestigation?.hypotheses,
      candidatePatch: effectiveDiff
        ? {
            id: existing?.candidatePatch?.id || `patch-${Date.now()}`,
            bugId: existing?.id || targetId,
            filePath: effectiveFilePath || existing?.culpritFile || "unknown",
            diff: effectiveDiff,
            rationale: patchRationale,
            suggestedTests:
              existing?.suggestedTests || activeInvestigation?.suggestedTests || [],
            verificationStatus: "unverified",
            confidence
          }
        : existing?.candidatePatch,
      suggestedTests: existing?.suggestedTests ?? activeInvestigation?.suggestedTests,
      reproducibleReport: existing?.reproducibleReport ?? activeInvestigation?.reproducibleReport,
      createdAt: existing?.createdAt || activeInvestigation?.createdAt || now,
      updatedAt: now
    });

    setCases(updated.filter((c) => c.repoKey === currentRepo.fullName));
    flashNotice(
      status === "resolved"
        ? "Marked Resolved in Cases"
        : activeInvestigation
          ? "Saved as Patch Ready"
          : "Saved Manual Diff to Cases"
    );
  };

  const loadCaseIntoWorkbench = (item: DebugCaseItem) => {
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
      suggestedTests: item.suggestedTests || ["Verify fix with regression test locally."],
      reproducibleReport: item.reproducibleReport || item.summary,
      createdAt: item.createdAt
    });
  };

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto my-12 space-y-4 bg-theme-surface border border-theme-border">
        <div className="w-12 h-12 rounded-full bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto">
          <GitPullRequest className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-theme-text">No Active Repository</h1>
          <p className="text-xs text-theme-text-muted mt-1 leading-relaxed">
            Import a GitHub repository or open a local folder to verify unified diffs against pinned
            source lines and export reproducible PR drafts.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link href="/">
            <Button variant="secondary" size="md">
              Go Home
            </Button>
          </Link>
          <Button variant="primary" size="md" onClick={() => setIsImportModalOpen(true)}>
            Import Repository
          </Button>
        </div>
      </Card>
    );
  }

  const verificationLabel =
    effectiveSourceStatus === "loaded" && verification
      ? verification.status
      : effectiveSourceStatus === "unavailable"
        ? "SOURCE_UNAVAILABLE"
        : effectiveSourceStatus === "loading"
          ? "LOADING_SOURCE"
          : "PENDING";

  const pinnedShaShort = (
    activeInvestigation?.commitSha ||
    currentRepo.selectedRevision ||
    currentRepo.defaultBranch ||
    "HEAD"
  ).slice(0, 7);

  const prFooterRepoRef =
    !currentRepo.isLocal && currentRepo.url
      ? `[${currentRepo.fullName}](${currentRepo.url}) (commit \`${pinnedShaShort}\`)`
      : `\`${currentRepo.fullName}\``;

  const prTargetLabel = effectiveFilePath || "(target file not specified)";
  const prSummary =
    activeInvestigation && effectiveFilePath === (candidate?.filePath || activeInvestigation.hypotheses?.[0]?.culpritFile)
      ? activeInvestigation.title
      : effectiveFilePath
        ? `Fix in \`${effectiveFilePath}\``
        : activeInvestigation?.title || "Proposed patch draft";

  const prDraft =
    effectiveDiff && effectiveFilePath
      ? `### Summary
${prSummary}

### Root Cause Analysis
${activeInvestigation?.hypotheses?.[0]?.explanation || "See unified diff and verification checklist below."}

### Target File
\`${prTargetLabel}\` (\`+${diffStats.added}\` / \`-${diffStats.removed}\` lines · Verification: \`${verificationLabel}\`)

### Proposed Unified Diff
\`\`\`diff
${effectiveDiff}
\`\`\`

### Regression Test Checklist
${activeInvestigation?.suggestedTests?.map((t) => `- [ ] ${t}`).join("\n") || "- [ ] Add regression test covering failing input\n- [ ] Run test suite locally"}

---
*Drafted and diff-checked in memory against ${prFooterRepoRef} with RepoPilot.*`
      : "";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-theme-border gap-3">
        <div>
          <h1 className="text-lg font-semibold text-theme-text flex items-center gap-2">
            <GitPullRequest className="w-5 h-5 text-theme-blue" />
            <span>Patch Review &amp; Live Diff Verifier</span>
          </h1>
          <p className="text-xs text-theme-text-muted mt-0.5">
            Verify unified diffs in memory against pinned source files for {currentRepo.fullName},
            track resolution status, and export PR drafts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusNotice && (
            <Badge variant={noticeVariant} size="sm">
              {statusNotice}
            </Badge>
          )}
          <Link
            href="/debugging"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-theme-surface border border-theme-border text-xs font-mono text-theme-text hover:border-theme-blue transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Debugging</span>
          </Link>
          {(activeInvestigation || effectiveDiff || effectiveFilePath) && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 className="w-3.5 h-3.5 text-theme-text-muted" />}
              onClick={handleClearActive}
            >
              Clear Active
            </Button>
          )}
        </div>
      </div>

      {/* Read-Only Safety Notice */}
      <div className="p-4 rounded-xl bg-theme-surface border border-theme-border flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-theme-green shrink-0 mt-0.5" />
        <div className="text-xs space-y-0.5">
          <span className="text-theme-text font-semibold block">
            Read-Only Verification Policy: Human Review Required
          </span>
          <p className="text-theme-text-muted leading-relaxed">
            RepoPilot never modifies files on disk or executes untrusted test scripts on the server.
            Paste or inspect unified diffs below to verify hunk line matching against the pinned
            commit before applying locally.
          </p>
        </div>
      </div>

      {/* Saved Cases Quick Switcher */}
      {cases.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
          <span className="text-theme-text-muted mr-1">Tracked Cases:</span>
          {cases.slice(0, 6).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => loadCaseIntoWorkbench(c)}
              className={`px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                activeInvestigation?.id === c.id
                  ? "bg-theme-blue text-white border-theme-blue font-semibold"
                  : "bg-theme-surface hover:bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text"
              }`}
            >
              {c.title.slice(0, 32)}
              {c.title.length > 32 ? "..." : ""}
            </button>
          ))}
        </div>
      )}

      {/* Active Investigation Summary */}
      {activeInvestigation && (
        <Card className="p-5 space-y-3 bg-theme-surface border-theme-border">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-theme-border pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="primary" size="sm">
                  Active Investigation
                </Badge>
                <span className="text-xs font-mono text-theme-text-muted flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(activeInvestigation.createdAt).toLocaleTimeString()}
                </span>
                <span className="text-xs font-mono text-theme-text-muted flex items-center gap-1">
                  <GitCommit className="w-3.5 h-3.5" />
                  {pinnedShaShort}
                </span>
              </div>
              <h2 className="text-sm font-semibold text-theme-text mt-1">
                {activeInvestigation.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleMarkCaseStatus("patch_ready")}
              >
                Mark Patch Ready
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleMarkCaseStatus("resolved")}
                icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              >
                Mark Resolved
              </Button>
            </div>
          </div>

          {activeInvestigation.hypotheses?.[0] && (
            <div className="p-3 bg-theme-surface-alt border border-theme-border rounded-lg space-y-1 text-xs">
              <span className="text-theme-text font-semibold font-mono block">
                Root Cause Hypothesis ({activeInvestigation.hypotheses[0].culpritFile}):
              </span>
              <p className="text-theme-text-muted leading-relaxed">
                {activeInvestigation.hypotheses[0].explanation}
              </p>
            </div>
          )}
        </Card>
      )}

      {/* Interactive Live Unified Diff Verifier */}
      <Card className="p-5 space-y-4 bg-theme-surface border-theme-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCode className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text">
              Unified Diff Editor &amp; Live Verification
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {effectiveFilePath && (
              <Link
                href={buildExploreHref(effectiveFilePath)}
                className="text-xs font-mono text-theme-blue hover:underline inline-flex items-center gap-1"
              >
                <span>Open Source File</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
            {!effectiveDiff ? (
              <Badge variant="neutral" size="sm">
                Awaiting Unified Diff
              </Badge>
            ) : effectiveSourceStatus === "idle" ? (
              <Badge variant="neutral" size="sm">
                Enter Target File Path
              </Badge>
            ) : effectiveSourceStatus === "loading" ? (
              <Badge variant="neutral" size="sm" icon={<Loader2 className="w-3 h-3 animate-spin" />}>
                Loading Source File...
              </Badge>
            ) : effectiveSourceStatus === "unavailable" ? (
              <Badge variant="warning" size="sm">
                Source Unavailable — paste original file or load in Explorer
              </Badge>
            ) : verification?.status === "VERIFIED_CLEAN" ? (
              <Badge variant="success" size="sm">
                Patch Applies Cleanly (Strict SHA Match)
              </Badge>
            ) : verification?.status === "FUZZY_MATCH" ? (
              <Badge variant="warning" size="sm">
                Offset Drift — Review Required
              </Badge>
            ) : verification ? (
              <Badge variant="danger" size="sm">
                {verification.status === "INVALID_DIFF"
                  ? "Invalid Diff Format"
                  : "Hunk Mismatch — Do Not Apply"}
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm">
                Awaiting Verification
              </Badge>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="patch-file-path"
              className="text-[11px] font-mono text-theme-text-muted block mb-1"
            >
              Target Repository File Path
            </label>
            <input
              id="patch-file-path"
              type="text"
              value={manualFilePath}
              onChange={(e) => setManualFilePath(e.target.value)}
              placeholder="e.g. src/core/use-swr.ts"
              className="w-full px-3 py-2 rounded-lg bg-theme-surface-alt border border-theme-border text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
            />
          </div>
          <div className="flex flex-wrap items-end gap-2 text-xs font-mono text-theme-text-muted pb-2">
            <span className="px-2.5 py-1 rounded-md bg-theme-green-surface text-theme-green-text">
              +{diffStats.added} added
            </span>
            <span className="px-2.5 py-1 rounded-md bg-theme-danger-surface text-theme-danger-text">
              -{diffStats.removed} removed
            </span>
            <span>
              {effectiveSourceStatus === "loaded"
                ? pastedOriginalSource.length > 0 && sourceStatus !== "loaded"
                  ? "Using pasted original source"
                  : "Source loaded"
                : effectiveSourceStatus === "loading"
                  ? "Loading source..."
                  : effectiveSourceStatus === "unavailable"
                    ? "Source unavailable"
                    : "No target file"}
            </span>
          </div>
        </div>

        {/* Honest Source Unavailable Notice + Paste Original Source Fallback */}
        {sourceStatus === "unavailable" && (
          <div className="p-3 rounded-xl bg-theme-warning-surface border border-theme-yellow/40 text-theme-warning-text text-xs space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {sourceError ||
                    "Source file unavailable. Paste the original file contents to verify hunks in memory, or load it in Explorer."}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowOriginalInput((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-theme-surface border border-theme-border text-theme-blue font-mono text-[11px] hover:underline cursor-pointer"
                >
                  {showOriginalInput ? "Hide Source Box" : "Paste Original File"}
                </button>
                {effectiveFilePath && (
                  <Link
                    href={buildExploreHref(effectiveFilePath)}
                    className="px-2.5 py-1 rounded-lg bg-theme-surface border border-theme-border text-theme-blue font-mono text-[11px] hover:underline"
                  >
                    Load in Explorer →
                  </Link>
                )}
              </div>
            </div>
            {showOriginalInput && (
              <div>
                <label
                  htmlFor="patch-original-source"
                  className="text-[11px] font-mono text-theme-text block mb-1"
                >
                  Original Source File Contents (used strictly in browser memory)
                </label>
                <textarea
                  id="patch-original-source"
                  rows={5}
                  value={pastedOriginalSource}
                  onChange={(e) => setPastedOriginalSource(e.target.value)}
                  placeholder="Paste the exact original contents of the target file here..."
                  className="w-full rounded-lg bg-theme-surface border border-theme-border p-2.5 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue whitespace-pre overflow-x-auto"
                />
              </div>
            )}
          </div>
        )}

        <div>
          <label
            htmlFor="patch-diff-text"
            className="text-[11px] font-mono text-theme-text-muted block mb-1"
          >
            Unified Diff (paste from AI Fix Prompt, local git diff, or Ollama draft)
          </label>
          <textarea
            id="patch-diff-text"
            rows={7}
            value={manualDiffText}
            onChange={(e) => setManualDiffText(e.target.value)}
            placeholder={`--- a/${effectiveFilePath || "src/file.ts"}\n+++ b/${effectiveFilePath || "src/file.ts"}\n@@ -10,3 +10,3 @@\n-  const value = input.data;\n+  const value = input?.data ?? null;`}
            className="w-full rounded-lg bg-theme-surface-alt border border-theme-border p-3 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue whitespace-pre overflow-x-auto"
          />
        </div>

        {verification && verification.status !== "VERIFIED_CLEAN" && verification.errorReason && (
          <div
            role="alert"
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              verification.status === "FUZZY_MATCH"
                ? "bg-theme-warning-surface border-theme-yellow/40 text-theme-warning-text"
                : "bg-theme-danger-surface border-theme-red/30 text-theme-danger-text"
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{verification.errorReason}</span>
          </div>
        )}

        {/* Theme-Safe Rendered Unified Diff View */}
        {effectiveDiff && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-theme-text-muted">
              <span>Rendered Diff Preview</span>
              {verification?.patchedContent && (
                <button
                  type="button"
                  onClick={() => setShowPatchedPreview(!showPatchedPreview)}
                  className="text-theme-blue hover:underline cursor-pointer"
                >
                  {showPatchedPreview ? "Show Unified Diff" : "Preview Patched File"}
                </button>
              )}
            </div>

            {showPatchedPreview && verification?.patchedContent ? (
              <div className="bg-theme-code-bg border border-theme-border rounded-lg p-3 overflow-x-auto font-mono text-xs max-h-80 overflow-y-auto">
                <pre className="text-theme-code-text leading-relaxed">
                  {verification.patchedContent}
                </pre>
              </div>
            ) : (
              <div className="bg-theme-surface-alt border border-theme-border rounded-lg p-3 overflow-x-auto font-mono text-xs">
                <pre className="leading-relaxed">
                  {effectiveDiff.split(/\r?\n/).map((line, idx) => {
                    const isAdd = line.startsWith("+") && !line.startsWith("+++");
                    const isDel = line.startsWith("-") && !line.startsWith("---");
                    const isHunk = line.startsWith("@@");
                    return (
                      <div
                        key={idx}
                        className={
                          isAdd
                            ? "bg-theme-green-surface text-theme-green-text font-medium px-2 py-0.5 rounded-xs"
                            : isDel
                              ? "bg-theme-danger-surface text-theme-danger-text font-medium px-2 py-0.5 rounded-xs"
                              : isHunk
                                ? "bg-theme-blue-surface text-theme-blue-text font-semibold px-2 py-0.5 rounded-xs"
                                : "text-theme-text-muted px-2 py-0.5"
                        }
                      >
                        {line || " "}
                      </div>
                    );
                  })}
                </pre>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {!activeInvestigation && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleMarkCaseStatus("patch_ready")}
                  >
                    Save Manual Diff to Cases
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                    onClick={() => handleMarkCaseStatus("resolved")}
                  >
                    Save as Resolved
                  </Button>
                </>
              )}
              <Button
                variant="secondary"
                size="sm"
                icon={<Download className="w-3.5 h-3.5" />}
                onClick={handleDownloadPatch}
              >
                Download .patch
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={
                  copiedDiff ? (
                    <Check className="w-3.5 h-3.5 text-theme-green" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )
                }
                onClick={() => void copyDiff(effectiveDiff)}
              >
                {copiedDiff ? "Copied Diff!" : "Copy Unified Diff"}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Regression Test Checklist & PR Draft Export */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3 bg-theme-surface border-theme-border">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text">
              Regression Verification Checklist
            </h2>
          </div>
          {activeInvestigation?.suggestedTests && activeInvestigation.suggestedTests.length > 0 ? (
            <ul className="space-y-2 font-mono text-xs text-theme-text-muted">
              {activeInvestigation.suggestedTests.map((test, idx) => (
                <li
                  key={idx}
                  className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border whitespace-pre-wrap"
                >
                  {test}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-theme-text-muted leading-relaxed">
              Run an investigation in{" "}
              <Link href="/debugging" className="text-theme-blue hover:underline">
                Debugging Workbench
              </Link>{" "}
              to generate a framework-specific regression test skeleton automatically.
            </p>
          )}
        </Card>

        <Card className="p-5 space-y-3 bg-theme-surface border-theme-border">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-theme-text">Pull Request Markdown Draft</h2>
            {prDraft && (
              <Button
                variant="primary"
                size="sm"
                icon={
                  copiedPR ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />
                }
                onClick={() => void copyPRMarkdown(prDraft)}
              >
                {copiedPR ? "Copied PR!" : "Copy PR Draft"}
              </Button>
            )}
          </div>
          {prDraft ? (
            <pre className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-text-muted max-h-60 overflow-auto whitespace-pre-wrap">
              {prDraft}
            </pre>
          ) : (
            <div className="p-4 rounded-lg bg-theme-surface-alt border border-theme-border text-xs text-theme-text-muted flex items-center justify-between gap-2">
              <span>
                Enter a target file path and paste a unified diff above to generate a complete GitHub
                PR Markdown draft.
              </span>
              <Link
                href="/debugging"
                className="text-theme-blue hover:underline inline-flex items-center gap-1 shrink-0 font-medium"
              >
                <span>Investigate</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
