"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookmarkPlus, Bug, FileCode, Search, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import type { RepositoryFile, RepositoryReference } from "@repopilot/core";
import { resolveBugQuery, type BugQueryHit } from "@/lib/debugWorkbench";

interface BugQuerySolverViewProps {
  currentRepo: RepositoryReference | null;
  files: RepositoryFile[];
  onOpenImport: () => void;
  onTrackHit: (query: string, hit: BugQueryHit) => void;
}

const SYMPTOM_CHIPS = [
  { label: "Error Handling", query: "throw catch error fallback" },
  { label: "Null / Edge Guards", query: "undefined null empty guard" },
  { label: "Auth & 401/403", query: "auth token 401 403 session" },
  { label: "Cache & Stale State", query: "cache stale revalidate mutate" },
  { label: "Rate Limit / Retries", query: "rate limit 429 retry timeout" },
  { label: "Parsing & Validation", query: "parse serialize json validate" }
];

export const BugQuerySolverView: React.FC<BugQuerySolverViewProps> = ({
  currentRepo,
  files,
  onOpenImport,
  onTrackHit
}) => {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");

  const hits = useMemo(() => {
    if (!submittedQuery.trim()) return [];
    return resolveBugQuery(submittedQuery, files, 12);
  }, [submittedQuery, files]);

  const handleRunQuery = (q: string) => {
    setQuery(q);
    setSubmittedQuery(q);
  };

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center space-y-3">
        <Bug className="w-10 h-10 text-theme-text-muted mx-auto" />
        <p className="text-xs font-mono text-theme-text-muted">
          Import a GitHub repository or open a local folder to search bug symptoms without a stack
          trace.
        </p>
        <Button variant="primary" size="md" onClick={onOpenImport}>
          Import Repository
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-theme-text flex items-center gap-2">
            <Search className="w-4 h-4 text-theme-blue" />
            <span>Describe a Bug Symptom or Debugging Query</span>
          </h2>
          <p className="text-xs text-theme-text-muted mt-0.5">
            No stack trace? Describe the failing behavior to deterministically locate error sites,
            exception handlers, guard checks, and matching test files inside {currentRepo.fullName}.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunQuery(query);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. cache returns stale data on focus, or token refresh fails with 401..."
            aria-label="Describe bug symptom or debugging query"
            className="flex-1 px-3.5 py-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:ring-2 focus:ring-theme-blue"
          />
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={!query.trim()}
            icon={<Search className="w-4 h-4" />}
          >
            Locate Culprits
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-mono text-theme-text-muted mr-1">Quick queries:</span>
          {SYMPTOM_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => handleRunQuery(chip.query)}
              className="px-2.5 py-1 rounded-full bg-theme-surface-alt hover:bg-theme-blue-surface border border-theme-border hover:border-theme-blue/40 text-[11px] font-mono text-theme-text transition-colors cursor-pointer"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </Card>

      {submittedQuery && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-mono text-theme-text-muted">
            <span>
              {hits.length} grounded match{hits.length === 1 ? "" : "es"} for &ldquo;
              {submittedQuery}&rdquo;
            </span>
            <Link
              href="/assistant"
              className="text-theme-blue hover:underline inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              <span>Synthesize full answer in Assistant →</span>
            </Link>
          </div>

          {hits.length === 0 ? (
            <Card className="p-6 text-center text-xs font-mono text-theme-text-muted">
              No matching lines found across {files.length} indexed files. Try broader keywords
              (e.g., error, auth, parse, cache).
            </Card>
          ) : (
            <div className="space-y-3">
              {hits.map((hit, idx) => (
                <Card key={`${hit.filePath}:${hit.startLine}:${idx}`} className="p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode className="w-4 h-4 text-theme-blue shrink-0" />
                      <span className="text-xs font-mono font-semibold text-theme-text truncate">
                        {hit.filePath}:{hit.startLine}-{hit.endLine}
                      </span>
                      <Badge variant="neutral" size="sm">
                        Score {hit.score}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {hit.tags.map((tag) => (
                        <Badge
                          key={tag}
                          variant={
                            tag === "error-site"
                              ? "danger"
                              : tag === "catch-handler"
                                ? "warning"
                                : tag === "guard-check"
                                  ? "success"
                                  : tag === "docs"
                                    ? "neutral"
                                    : "primary"
                          }
                          size="sm"
                        >
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <p className="text-[11px] font-mono text-theme-text-muted">
                    Why matched: {hit.reason} · Terms: {hit.matchedTerms.join(", ")}
                  </p>

                  <pre className="p-3 rounded-lg bg-theme-code-bg text-theme-code-text text-[11px] font-mono overflow-x-auto leading-relaxed">
                    {hit.snippet}
                  </pre>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onTrackHit(submittedQuery, hit)}
                      icon={<BookmarkPlus className="w-3.5 h-3.5" />}
                    >
                      Track Case
                    </Button>
                    <Link
                      href={`/explore?file=${encodeURIComponent(hit.filePath)}&line=${hit.startLine}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-theme-blue text-white text-xs font-medium hover:bg-theme-blue-hover transition-colors"
                    >
                      <span>Open in Explorer</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
