"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, FileCode, GitPullRequest, Layers, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { copyToClipboard } from "@/lib/clipboard";
import {
  exportCasesMarkdown,
  type DebugCaseItem,
  type DebugCaseStatus
} from "@/lib/debugWorkbench";

interface CaseQueueViewProps {
  repoKey: string;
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
  cases,
  onUpdateStatus,
  onUpdateNotes,
  onRemoveCase,
  onOpenPatchReview
}) => {
  const [copiedReport, setCopiedReport] = useState(false);

  const handleCopyExport = async () => {
    await copyToClipboard(exportCasesMarkdown(repoKey, cases));
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2000);
  };

  const handleDownloadExport = () => {
    const md = exportCasesMarkdown(repoKey, cases);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `repopilot-bug-cases-${repoKey.replace(/[^a-zA-Z0-9_-]/g, "_")}.md`;
    a.click();
    URL.revokeObjectURL(url);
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
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-mono text-theme-text-muted">
          Tracking {cases.length} bug case{cases.length === 1 ? "" : "s"} in browser sessionStorage
          (no server persistence)
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleCopyExport}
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
                    href={`/explore?file=${encodeURIComponent(item.culpritFile)}${item.startLine ? `&line=${item.startLine}` : ""}`}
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
              <label className="text-[11px] font-mono text-theme-text-muted block mb-1">
                Resolution Notes
              </label>
              <input
                type="text"
                value={item.notes || ""}
                onChange={(e) => onUpdateNotes(item.id, e.target.value)}
                placeholder="Record root cause confirmation, test command, or PR link..."
                className="w-full px-3 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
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
