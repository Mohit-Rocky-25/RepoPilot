"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  GitPullRequest,
  CheckCircle2,
  FileCode,
  Copy,
  Check,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Terminal,
  ExternalLink,
  Trash2,
  GitCommit,
  Clock
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { copyToClipboard } from "@/lib/clipboard";
import { verifyUnifiedDiff, type DiffVerificationResult } from "@/lib/diffVerifier";
import { buildRawGitHubUrl } from "@/lib/rawCdnFetcher";

export default function PatchesPage() {
  const { currentRepo, files, activeInvestigation, setActiveInvestigation, setIsImportModalOpen } = useRepository();
  const [copiedDiff, setCopiedDiff] = useState(false);
  const [copiedPR, setCopiedPR] = useState(false);
  const [verification, setVerification] = useState<DiffVerificationResult | null>(null);

  const candidate = activeInvestigation?.candidatePatch;

  useEffect(() => {
    let cancelled = false;
    if (!currentRepo || !candidate?.diff || !candidate?.filePath) {
      setVerification(null);
      return;
    }

    const inMemory = files.find((f) => f.path === candidate.filePath)?.content;
    if (typeof inMemory === "string") {
      setVerification(verifyUnifiedDiff(inMemory, candidate.diff));
      return;
    }

    const sha = currentRepo.selectedRevision || currentRepo.defaultBranch || "HEAD";
    const rawUrl = buildRawGitHubUrl(currentRepo.owner, currentRepo.repo, sha, candidate.filePath);
    fetch(rawUrl)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error("Fetch failed"))))
      .then((text) => {
        if (!cancelled) {
          setVerification(verifyUnifiedDiff(text, candidate.diff));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVerification(verifyUnifiedDiff("", candidate.diff));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentRepo, files, candidate?.diff, candidate?.filePath]);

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

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto my-12 space-y-4 bg-theme-surface border border-theme-border">
        <div className="w-12 h-12 rounded-full bg-theme-blue/15 border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto">
          <GitPullRequest className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-theme-text">
            No Active Repository
          </h2>
          <p className="text-xs text-theme-text-muted mt-1 leading-relaxed">
            Import a public GitHub repository to review proposed candidate diffs, regression test recommendations, and export reproducible PR drafts.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link href="/">
            <Button variant="secondary" size="md">
              Go Home
            </Button>
          </Link>
          <Button
            variant="primary"
            size="md"
            onClick={() => setIsImportModalOpen(true)}
          >
            Import Repository
          </Button>
        </div>
      </Card>
    );
  }

  // Generate reproducible PR markdown draft if candidate patch exists
  const prDraft = activeInvestigation && candidate
    ? `### Summary of Changes
This pull request addresses the runtime exception discovered during investigation:
**${activeInvestigation.title}**

### Root Cause Analysis
${activeInvestigation.hypotheses?.[0]?.explanation || "Unchecked property access or boundary error identified during stack trace parsing."}

### Target File
\`${candidate.filePath}\`

### Proposed Unified Diff
\`\`\`diff
${candidate.diff}
\`\`\`

### Verification & Regression Tests
${activeInvestigation.suggestedTests?.map(t => `- [ ] ${t}`).join("\n") || "- [ ] Verify fix locally"}

---
*Generated autonomously by [RepoPilot](https://github.com/Mohit-Rocky-25/RepoPilot) Codebase Intelligence.*`
    : "";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-theme-border gap-2">
        <div>
          <h1 className="text-lg font-semibold text-theme-text font-mono flex items-center gap-2">
            <GitPullRequest className="w-5 h-5 text-theme-blue" />
            <span>Patch Review & Pull Request Export</span>
          </h1>
          <p className="text-xs text-theme-text-muted mt-0.5">
            Review candidate minimal unified diffs and prepare reproducible PR drafts for {currentRepo.owner}/{currentRepo.repo}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeInvestigation && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Trash2 className="w-3.5 h-3.5 text-theme-text-muted" />}
              onClick={() => setActiveInvestigation(null)}
            >
              Clear Candidate
            </Button>
          )}
          <Badge variant="neutral" size="sm">
            Human Review Required
          </Badge>
        </div>
      </div>

      {/* Safety Notice */}
      <div className="p-4 rounded-lg bg-theme-surface border border-theme-border flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-theme-warning-text shrink-0 mt-0.5" />
        <div className="text-xs font-mono space-y-1">
          <span className="text-theme-text font-semibold block">
            Zero-Budget Security Policy: No Arbitrary Auto-Patch Execution
          </span>
          <p className="text-theme-text-muted leading-relaxed">
            In adherence to strict open-source developer safety standards, RepoPilot does not execute or apply patches directly to arbitrary repositories without explicit human approval. Review the proposed diff, run the suggested regression tests locally, and submit via GitHub PR.
          </p>
        </div>
      </div>

      {/* Active Investigation Handoff Card */}
      {activeInvestigation && candidate ? (
        <div className="space-y-6">
          {/* Metadata Card */}
          <Card className="p-5 space-y-3 bg-theme-surface border-theme-border">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-theme-border pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="primary" size="sm">
                    Active Candidate Patch
                  </Badge>
                  <span className="text-xs font-mono text-theme-text-muted flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(activeInvestigation.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <h2 className="text-sm font-semibold text-theme-text font-mono mt-1">
                  {activeInvestigation.title}
                </h2>
              </div>

              <div className="flex items-center gap-2 font-mono text-xs text-theme-text-muted">
                <GitCommit className="w-3.5 h-3.5 text-theme-text-muted" />
                <span>Commit: {activeInvestigation.commitSha.slice(0, 7)}</span>
              </div>
            </div>

            {activeInvestigation.hypotheses?.[0] && (
              <div className="p-3 bg-theme-surface-alt border border-theme-border rounded-lg space-y-1 font-mono text-xs">
                <span className="text-theme-text font-semibold block">
                  Root Cause Rationale:
                </span>
                <p className="text-theme-text-muted leading-relaxed">
                  {activeInvestigation.hypotheses[0].explanation}
                </p>
              </div>
            )}
          </Card>

          {/* Unified Diff View */}
          <Card className="p-5 space-y-4 bg-theme-surface border-theme-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileCode className="w-4 h-4 text-theme-blue" />
                <span className="text-sm font-semibold text-theme-text font-mono">
                  {candidate.filePath}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  href={`/explore?file=${encodeURIComponent(candidate.filePath)}`}
                  className="text-xs font-mono text-theme-blue hover:text-theme-blue-hover hover:underline flex items-center gap-1"
                >
                  <span>Open Source File</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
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
                    Hunk Mismatch — Do Not Apply
                  </Badge>
                ) : (
                  <Badge variant="warning" size="sm">
                    Verifying Diff...
                  </Badge>
                )}
              </div>
            </div>

            {verification && verification.status !== "VERIFIED_CLEAN" && verification.errorReason && (
              <div className="p-3 rounded-xl bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text text-xs font-sans flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{verification.errorReason}</span>
              </div>
            )}

            <p className="text-xs text-theme-text-muted">
              {candidate.rationale}
            </p>

            <div className="bg-theme-bg border border-theme-border rounded-lg p-3 overflow-x-auto font-mono text-xs">
              <pre className="text-theme-text leading-relaxed">
                {candidate.diff.split("\n").map((line, idx) => {
                  const isAdd = line.startsWith("+");
                  const isDel = line.startsWith("-");
                  return (
                    <div
                      key={idx}
                      className={
                        isAdd
                          ? "bg-emerald-950/40 text-emerald-300 font-medium px-1.5 py-0.5 rounded-xs"
                          : isDel
                          ? "bg-rose-950/40 text-rose-300 font-medium px-1.5 py-0.5 rounded-xs"
                          : "text-theme-text-muted px-1.5 py-0.5"
                      }
                    >
                      {line || " "}
                    </div>
                  );
                })}
              </pre>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                icon={copiedDiff ? <Check className="w-3.5 h-3.5 text-theme-green" /> : <Copy className="w-3.5 h-3.5" />}
                onClick={() => copyDiff(candidate.diff)}
              >
                {copiedDiff ? "Copied Diff!" : "Copy Unified Diff"}
              </Button>
            </div>
          </Card>

          {/* Suggested Regression Tests */}
          {activeInvestigation.suggestedTests && activeInvestigation.suggestedTests.length > 0 && (
            <Card className="p-5 space-y-3 bg-theme-surface border-theme-border">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-theme-blue" />
                <h2 className="text-sm font-semibold text-theme-text font-mono uppercase">
                  Required Regression Verification
                </h2>
              </div>
              <ul className="space-y-1.5 font-mono text-xs text-theme-text-muted">
                {activeInvestigation.suggestedTests.map((test, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-theme-blue font-bold">✓</span>
                    <span>{test}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* Pull Request Draft Markdown Export */}
          <Card className="p-5 space-y-3 bg-theme-surface border-theme-border">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <GitPullRequest className="w-4 h-4 text-theme-blue" />
                <h2 className="text-sm font-semibold text-theme-text font-mono uppercase">
                  Reproducible Pull Request Draft
                </h2>
              </div>
              <Button
                variant={verification?.status === "VERIFIED_CLEAN" ? "primary" : "secondary"}
                size="sm"
                disabled={verification?.status === "HUNK_MISMATCH" || verification?.status === "INVALID_DIFF"}
                className="w-full sm:w-auto"
                icon={copiedPR ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
                onClick={() => copyPRMarkdown(prDraft)}
              >
                {copiedPR ? "Copied PR Draft!" : verification?.status === "VERIFIED_CLEAN" ? "Export PR Draft" : "Review Required Before Export"}
              </Button>
            </div>

            <div className="bg-theme-bg border border-theme-border rounded-lg p-3 font-mono text-xs text-theme-text whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
              {prDraft}
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <Card className="p-8 text-center max-w-2xl mx-auto space-y-4 bg-theme-surface border-theme-border">
            <div className="w-12 h-12 rounded-full bg-theme-surface-alt border border-theme-border flex items-center justify-center text-theme-text-muted mx-auto">
              <GitPullRequest className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-theme-text font-mono">
                No Candidate Patches Formulated Yet
              </h2>
              <p className="text-xs text-theme-text-muted leading-relaxed max-w-lg mx-auto">
                Candidate patches are generated dynamically during bug investigation. Paste an exception log or stack trace from {currentRepo.owner}/{currentRepo.repo} into the Bug Investigation workspace to correlate source lines, formulate root causes, and propose a minimal unified diff.
              </p>
            </div>
            <div className="pt-2">
              <Link href="/debugging">
                <Button variant="primary" size="md" icon={<ArrowRight className="w-4 h-4" />}>
                  Launch Bug Investigation
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
