"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, FileCode, GitPullRequest, Layers, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { copyTextToClipboard } from "@/lib/clipboard";
import { downloadTextFile } from "@/lib/download";
import {
  exportCasesMarkdown,
  type DebugCaseItem,
  type DebugCaseStatus
} from "@/lib/debugWorkbench";

interface RepoLinkContext {
  owner: string;
  repo: string;
  sha?: string;
  isLocal?: boolean;
}

interface CaseQueueViewProps {
  repoKey: string;
  repoContext?: RepoLinkContext | null;
  cases: DebugCaseItem[];
  onUpdateStatus: (caseId: string, status: DebugCaseStatus) => void;
  onUpdateNotes: (caseId: string, notes: string) => void;
  onRemoveCase: (caseId: string) => void;
  onOpenPatchReview: (item: DebugCaseItem) => void;
}

const STATUS_OPTIONS: Array<{ value: DebugCaseStatus; label: string }> = [
  { value: "triaged", label: "Triaged" },
  { value: "investigating", label: "Investigating" },
  { value: "patch_ready", label: "Patch Ready" },
  { value: "resolved", label: "Resolved" }
];

export const CaseQueueView: React.FC<CaseQueueViewProps> = ({
  repoKey,
  repoContext,
  cases,
  onUpdateStatus,
  onUpdateNotes,
  onRemoveCase,
  onOpenPatchReview
}) => {
  const [copiedReport, setCopiedReport] = useState(false);
  const [copiedCaseId, setCopiedCaseId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const copyReportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyCaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyReportTimerRef.current) clearTimeout(copyReportTimerRef.current);
      if (copyCaseTimerRef.current) clearTimeout(copyCaseTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const showNotice = (msg: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setActionNotice(msg);
    noticeTimerRef.current = setTimeout(() => setActionNotice(null), 2600);
  };

  const handleCopyExport = async () => {
    const ok = await copyTextToClipboard(exportCasesMarkdown(repoKey, cases));
    if (ok) {
      if (copyReportTimerRef.current) clearTimeout(copyReportTimerRef.current);
      setCopiedReport(true);
      copyReportTimerRef.current = setTimeout(() => setCopiedReport(false), 2000);
    } else {
      showNotice("Clipboard blocked by browser — use Download .md instead.");
    }
  };

  const handleCopyCaseSummary = async (item: DebugCaseItem) => {
    const md = exportCasesMarkdown(repoKey, [item]);
    const ok = await copyTextToClipboard(md);
    if (ok) {
      if (copyCaseTimerRef.current) clearTimeout(copyCaseTimerRef.current);
      setCopiedCaseId(item.id);
      copyCaseTimerRef.current = setTimeout(() => setCopiedCaseId(null), 2000);
    } else {
      showNotice("Clipboard blocked by browser — select text manually.");
    }
  };

  const handleDownloadExport = () => {
    const md = exportCasesMarkdown(repoKey, cases);
    const filename = `repopilot-bug-cases-${repoKey.replace(/[^a-zA-Z0-9_-]/g, "_")}.md`;
    const ok = downloadTextFile(filename, md, "text/markdown;charset=utf-8");
    if (!ok) {
      showNotice("Download failed in this browser environment.");
    }
  };

  const buildExploreHref = (filePath: string, startLine?: number) => {
    const params = new URLSearchParams();
    if (repoContext && !repoContext.isLocal) {
      params.set("owner", repoContext.owner);
      params.set("repo", repoContext.repo);
      if (repoContext.sha) params.set("sha", repoContext.sha);
    }
    params.set("file", filePath);
    if (startLine) params.set("line", String(startLine));
    return `/explore?${params.toString()}`;
  };

  const statusVariant = (status: DebugCaseStatus) =>
    status === "resolved"
      ? "success"
      : status === "patch_ready"
        ? "primary"
        : status === "investigating"
          ? "warning"
          : "neutral";

  if (cases.length === 0) {
    return (
      <Card className="p-8 text-center space-y-2 text-xs font-mono text-theme-text-muted">
        <Layers className="w-8 h-8 mx-auto text-theme-text-subtle" />
        <p className="text-sm font-semibold text-theme-text font-sans">
          No bugs tracked in this session yet
        </p>
        <p>
          Click &ldquo;Track Case&rdquo; from the Issue Triage Board, Stack Trace Investigator, or
          Bug Query Solver to organize all active bugs and export a single resolution report.
        </p>
        <p className="text-[11px] text-theme-text-muted pt-1">
          Note: Tracked cases are stored only in browser <code>sessionStorage</code> and are cleared
          when this tab closes.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-mono text-theme-text-muted">
          Tracking {cases.length} bug case{cases.length === 1 ? "" : "s"} in browser sessionStorage
          (cleared when this tab closes; no server persistence)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {actionNotice && (
            <Badge variant="warning" size="sm">
              {actionNotice}
            </Badge>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleCopyExport()}
            aria-label="Copy all tracked bug cases as Markdown"
            icon={
              copiedReport ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />
            }
          >
            {copiedReport ? "Copied Report" : "Copy Report (.md)"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDownloadExport}
            aria-label="Download all tracked bug cases as Markdown file"
            icon={<Download className="w-3.5 h-3.5" />}
          >
            Download .md
          </Button>
        </div>
      </div>

      <div className="space-y-3">
        {cases.map((item) => (
          <Card key={item.id} className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={statusVariant(item.status)} size="sm">
                    {STATUS_OPTIONS.find((s) => s.value === item.status)?.label}
                  </Badge>
                  <Badge
                    variant={
                      item.severity === "critical"
                        ? "danger"
                        : item.severity === "medium"
                          ? "warning"
                          : "neutral"
                    }
                    size="sm"
                  >
                    {item.severity}
                  </Badge>
                  <Badge variant="neutral" size="sm">
                    {item.sourceType}
                    {item.issueNumber ? ` #${item.issueNumber}` : ""}
                  </Badge>
                  {item.errorCategory && (
                    <Badge variant="primary" size="sm">
                      {item.errorCategory}
                    </Badge>
                  )}
                </div>
                <h3 className="text-sm font-semibold text-theme-text">{item.title}</h3>
                {item.culpritFile && (
                  <Link
                    href={buildExploreHref(item.culpritFile, item.startLine)}
                    className="inline-flex items-center gap-1 text-xs font-mono text-theme-blue hover:underline"
                  >
                    <FileCode className="w-3 h-3" />
                    <span>
                      {item.culpritFile}
                      {item.startLine ? `:${item.startLine}` : ""}
                    </span>
                  </Link>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={item.status}
                  onChange={(e) => onUpdateStatus(item.id, e.target.value as DebugCaseStatus)}
                  aria-label={`Status for ${item.title}`}
                  className="px-2.5 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-base sm:text-xs font-mono text-theme-text cursor-pointer"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onRemoveCase(item.id)}
                  aria-label={`Remove ${item.title}`}
                  className="p-1.5 rounded-lg text-theme-text-muted hover:text-theme-danger-text hover:bg-theme-danger-surface transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <p className="text-xs text-theme-text-muted leading-relaxed">{item.summary}</p>

            <div>
              <label
                htmlFor={`case-notes-${item.id}`}
                className="text-[11px] font-mono text-theme-text-muted block mb-1"
              >
                Resolution Notes
              </label>
              <input
                id={`case-notes-${item.id}`}
                type="text"
                value={item.notes || ""}
                onChange={(e) => onUpdateNotes(item.id, e.target.value)}
                placeholder="Record root cause confirmation, test command, or PR link..."
                className="w-full px-3 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleCopyCaseSummary(item)}
                aria-label={`Copy Markdown summary for ${item.title}`}
                icon={
                  copiedCaseId === item.id ? (
                    <Check className="w-3.5 h-3.5 text-theme-green" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )
                }
              >
                {copiedCaseId === item.id ? "Copied" : "Copy Case"}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenPatchReview(item)}
                icon={<GitPullRequest className="w-3.5 h-3.5" />}
              >
                Open in Patch Review
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
