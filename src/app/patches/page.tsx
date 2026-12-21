"use client";

import React, { useState, useEffect, useMemo } from "react";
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
  ShieldCheck,
  Trash2
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { copyToClipboard } from "@/lib/clipboard";
import { verifyUnifiedDiff, type DiffVerificationResult } from "@/lib/diffVerifier";
import { buildRawGitHubUrl } from "@/lib/rawCdnFetcher";
import {
  loadDebugCases,
  saveDebugCase,
  type DebugCaseItem,
  type DebugCaseStatus
} from "@/lib/debugWorkbench";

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
  const [cases, setCases] = useState<DebugCaseItem[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const candidate = activeInvestigation?.candidatePatch;

  useEffect(() => {
    setCases(loadDebugCases(currentRepo?.fullName));
  }, [currentRepo?.fullName, activeInvestigation?.id]);

  // Pre-seed interactive diff editor from candidate patch or culprit hypothesis
  useEffect(() => {
    if (candidate?.filePath) {
      setManualFilePath(candidate.filePath);
      setManualDiffText(candidate.diff || "");
    } else if (activeInvestigation?.hypotheses?.[0]?.culpritFile) {
      const culprit = activeInvestigation.hypotheses[0].culpritFile;
      if (culprit !== "Unknown") {
        setManualFilePath(culprit);
      }
      setManualDiffText("");
    }
  }, [candidate?.filePath, candidate?.diff, activeInvestigation?.hypotheses]);

  const effectiveFilePath = manualFilePath.trim() || candidate?.filePath || "";
  const effectiveDiff = manualDiffText.trim() || candidate?.diff || "";

  // Resolve target file source from memory or raw GitHub CDN
  useEffect(() => {
    let cancelled = false;
    if (!currentRepo || !effectiveFilePath) {
      setManualSource(null);
      setVerification(null);
      return;
    }

    const inMemory = files.find((f) => f.path === effectiveFilePath)?.content;
    if (typeof inMemory === "string") {
      setManualSource(inMemory);
      return;
    }

    if (currentRepo.isLocal) {
      setManualSource(null);
      return;
    }

    const sha = currentRepo.selectedRevision || currentRepo.defaultBranch || "HEAD";
    const rawUrl = buildRawGitHubUrl(currentRepo.owner, currentRepo.repo, sha, effectiveFilePath);
    fetch(rawUrl)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error("Fetch failed"))))
      .then((text) => {
        if (!cancelled) setManualSource(text);
      })
      .catch(() => {
        if (!cancelled) setManualSource(null);
      });

    return () => {
      cancelled = true;
    };
  }, [currentRepo, files, effectiveFilePath]);

  // Re-verify live whenever diff text or target source changes
  useEffect(() => {
    if (!effectiveDiff) {
      setVerification(null);
      return;
    }
    setVerification(verifyUnifiedDiff(manualSource ?? "", effectiveDiff));
  }, [manualSource, effectiveDiff]);

  const diffStats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const line of effectiveDiff.split(/\r?\n/)) {
      if (line.startsWith("+") && !line.startsWith("+++")) added++;
      if (line.startsWith("-") && !line.startsWith("---")) removed++;
    }
    return { added, removed };
  }, [effectiveDiff]);

  const copyDiff = async (text: string) => {
    await copyToClipboard(text);
    setCopiedDiff(true);
    setTimeout(() => setCopiedDiff(false), 2000);
  };

  const copyPRMarkdown = async (markdown: string) => {
    await copyToClipboard(markdown);
    setCopiedPR(true);
    setTimeout(() => setCopiedPR(false), 2000);
  };

  const handleDownloadPatch = () => {
    if (!effectiveDiff) return;
    const blob = new Blob([effectiveDiff + "\n"], { type: "text/x-diff;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(effectiveFilePath || "fix").replace(/[^a-zA-Z0-9_-]/g, "_")}.patch`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleMarkCaseStatus = (status: DebugCaseStatus) => {
    if (!activeInvestigation || !currentRepo) return;
    const existing = cases.find((c) => c.id === activeInvestigation.id);
    const now = new Date().toISOString();
    const updated = saveDebugCase({
      id: existing?.id || activeInvestigation.id,
      repoKey: currentRepo.fullName,
      commitSha: activeInvestigation.commitSha,
      title: activeInvestigation.title,
      sourceType: existing?.sourceType || "trace",
      severity: existing?.severity || "medium",
      status,
      culpritFile: effectiveFilePath || existing?.culpritFile,
      startLine: existing?.startLine,
      summary:
        existing?.summary ||
        activeInvestigation.hypotheses?.[0]?.explanation ||
        activeInvestigation.description ||
        "Patch review case",
      stackTrace: activeInvestigation.stackTrace,
      candidatePatch: effectiveDiff
        ? {
            id: "manual-patch",
            bugId: activeInvestigation.id,
            filePath: effectiveFilePath,
            diff: effectiveDiff,
            rationale:
              candidate?.rationale ||
              "Human-reviewed unified diff validated in memory (Unverified: run tests locally).",
            suggestedTests: activeInvestigation.suggestedTests || [],
            verificationStatus: "unverified",
            confidence: verification?.status === "VERIFIED_CLEAN" ? "high" : "medium"
          }
        : existing?.candidatePatch,
      suggestedTests: activeInvestigation.suggestedTests,
      reproducibleReport: activeInvestigation.reproducibleReport,
      createdAt: existing?.createdAt || activeInvestigation.createdAt,
      updatedAt: now
    });
    setCases(updated.filter((c) => c.repoKey === currentRepo.fullName));
    setStatusNotice(status === "resolved" ? "Marked Resolved in Cases" : "Saved as Patch Ready");
    setTimeout(() => setStatusNotice(null), 2200);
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
          <h2 className="text-base font-semibold text-theme-text">No Active Repository</h2>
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

  const prDraft =
    effectiveDiff && effectiveFilePath
      ? `### Summary
${activeInvestigation?.title || `Fix in \`${effectiveFilePath}\``}

### Root Cause Analysis
${activeInvestigation?.hypotheses?.[0]?.explanation || "See unified diff and verification checklist below."}

### Target File
\`${effectiveFilePath}\` (\`+${diffStats.added}\` / \`-${diffStats.removed}\` lines · Verification: \`${verification?.status || "PENDING"}\`)

### Proposed Unified Diff
\`\`\`diff
${effectiveDiff}
\`\`\`

### Regression Test Checklist
${activeInvestigation?.suggestedTests?.map((t) => `- [ ] ${t}`).join("\n") || "- [ ] Add regression test covering failing input\n- [ ] Run test suite locally"}

---
*Drafted and diff-checked in memory with [RepoPilot](https://github.com/Mohit-Rocky-25/RepoPilot).*`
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
            Verify unified diffs in memory against pinned source files for {currentRepo.owner}/
            {currentRepo.repo}, track resolution status, and export PR drafts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusNotice && (
            <Badge variant="success" size="sm">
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
          {activeInvestigation && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 className="w-3.5 h-3.5 text-theme-text-muted" />}
              onClick={() => setActiveInvestigation(null)}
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
                  {(activeInvestigation.commitSha || "HEAD").slice(0, 7)}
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
                href={`/explore?file=${encodeURIComponent(effectiveFilePath)}`}
                className="text-xs font-mono text-theme-blue hover:underline inline-flex items-center gap-1"
              >
                <span>Open Source File</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
            {verification?.status === "VERIFIED_CLEAN" ? (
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
                Awaiting Unified Diff
              </Badge>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-mono text-theme-text-muted block mb-1">
              Target Repository File Path
            </label>
            <input
              type="text"
              value={manualFilePath}
              onChange={(e) => setManualFilePath(e.target.value)}
              placeholder="e.g. src/core/use-swr.ts"
              className="w-full px-3 py-2 rounded-lg bg-theme-surface-alt border border-theme-border text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
            />
          </div>
          <div className="flex items-end gap-2 text-xs font-mono text-theme-text-muted pb-2">
            <span className="px-2.5 py-1 rounded-md bg-theme-green-surface text-theme-green-text">
              +{diffStats.added} added
            </span>
            <span className="px-2.5 py-1 rounded-md bg-theme-danger-surface text-theme-danger-text">
              -{diffStats.removed} removed
            </span>
            <span>{manualSource ? "Source loaded" : "No source loaded"}</span>
          </div>
        </div>

        <div>
          <label className="text-[11px] font-mono text-theme-text-muted block mb-1">
            Unified Diff (paste from AI Fix Prompt, local git diff, or Ollama draft)
          </label>
          <textarea
            rows={7}
            value={manualDiffText}
            onChange={(e) => setManualDiffText(e.target.value)}
            placeholder={`--- a/${effectiveFilePath || "src/file.ts"}\n+++ b/${effectiveFilePath || "src/file.ts"}\n@@ -10,3 +10,3 @@\n-  const value = input.data;\n+  const value = input?.data ?? null;`}
            className="w-full rounded-lg bg-theme-surface-alt border border-theme-border p-3 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue whitespace-pre overflow-x-auto"
          />
        </div>

        {verification && verification.status !== "VERIFIED_CLEAN" && verification.errorReason && (
          <div className="p-3 rounded-xl bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text text-xs flex items-center gap-2">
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
                                ? "bg-theme-blue-surface text-theme-blue font-semibold px-2 py-0.5 rounded-xs"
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
                Paste a unified diff above to generate a complete GitHub PR Markdown draft.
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
