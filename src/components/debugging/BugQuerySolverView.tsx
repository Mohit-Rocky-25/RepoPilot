"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Bug,
  DownloadCloud,
  FileCode,
  Loader2,
  Search,
  Sparkles
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { clientFetch } from "@/lib/api";
import { createGitHubFileProxyFallback, TieredRepoLoader } from "@/lib/rawCdnFetcher";
import type { RepositoryFile, RepositoryReference } from "@repopilot/core";
import { buildQueryCaseId, resolveBugQuery, type BugQueryHit } from "@/lib/debugWorkbench";

interface BugQuerySolverViewProps {
  currentRepo: RepositoryReference | null;
  files: RepositoryFile[];
  trackedCaseIds?: Set<string>;
  onOpenImport: () => void;
  onTrackHit: (query: string, hit: BugQueryHit) => void;
  onFilesHydrated?: (nextFiles: RepositoryFile[]) => void;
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
  trackedCaseIds,
  onOpenImport,
  onTrackHit,
  onFilesHydrated
}) => {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [hydrating, setHydrating] = useState(false);
  const [hydrateMessage, setHydrateMessage] = useState<string | null>(null);
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const loaderRef = useRef<TieredRepoLoader | null>(null);

  useEffect(() => {
    return () => {
      loaderRef.current?.cancel();
    };
  }, []);

  const isGitHubRepo = Boolean(currentRepo && !currentRepo.isLocal);
  const eligibleFiles = useMemo(() => files.filter((f) => !f.isBinary), [files]);
  const hydratedCount = useMemo(
    () => eligibleFiles.filter((f) => typeof f.content === "string").length,
    [eligibleFiles]
  );
  const isPathOnlyMode = isGitHubRepo && eligibleFiles.length > 0 && hydratedCount === 0;
  const hasUnhydratedFiles = isGitHubRepo && hydratedCount < eligibleFiles.length;

  const hits = useMemo(() => {
    if (!submittedQuery.trim()) return [];
    return resolveBugQuery(submittedQuery, files, 12);
  }, [submittedQuery, files]);

  const handleRunQuery = (q: string) => {
    setQuery(q);
    setSubmittedQuery(q);
  };

  const handleHydrateFiles = async () => {
    if (!currentRepo || currentRepo.isLocal || !onFilesHydrated || hydrating) return;
    setHydrating(true);
    setHydrateError(null);
    setHydrateMessage(null);

    try {
      const sha = currentRepo.selectedRevision || currentRepo.defaultBranch || "HEAD";
      const loader = new TieredRepoLoader({
        maxConcurrency: 6,
        maxTotalBytes: 6 * 1024 * 1024,
        preferProxy: currentRepo.visibility === "private",
        fileProxyFallback: createGitHubFileProxyFallback({ fetchImpl: clientFetch })
      });
      loaderRef.current?.cancel();
      loaderRef.current = loader;

      // Prioritize files matching the active query (if any) ahead of general source tree
      const qTokens = submittedQuery
        .toLowerCase()
        .split(/[^a-z0-9_/-]+/)
        .filter((t) => t.length >= 2);
      const unhydrated = files.filter((f) => !f.isBinary && typeof f.content !== "string");
      const prioritized =
        qTokens.length > 0
          ? [...unhydrated].sort((a, b) => {
              const aMatch = qTokens.some((t) => a.path.toLowerCase().includes(t)) ? 1 : 0;
              const bMatch = qTokens.some((t) => b.path.toLowerCase().includes(t)) ? 1 : 0;
              return bMatch - aMatch;
            })
          : unhydrated;

      const result = await loader.hydrateFiles(currentRepo.owner, currentRepo.repo, sha, prioritized, {
        maxFiles: 60
      });

      const contentMap = new Map(Object.entries(result.contents));
      if (contentMap.size === 0) {
        setHydrateError(
          "Could not hydrate file contents. Check repository visibility, network, or GitHub token in Settings."
        );
        return;
      }

      const merged = files.map((file) => {
        const loaded = contentMap.get(file.path);
        return loaded !== undefined ? { ...file, content: loaded } : file;
      });
      onFilesHydrated(merged);
      setHydrateMessage(
        `Hydrated ${contentMap.size} source file${contentMap.size === 1 ? "" : "s"} for line-level matching.`
      );
    } catch (err: any) {
      setHydrateError(err?.message || "Failed to hydrate source files from GitHub.");
    } finally {
      setHydrating(false);
    }
  };

  const buildExploreHref = (filePath?: string, startLine?: number) => {
    const params = new URLSearchParams();
    if (currentRepo && !currentRepo.isLocal) {
      params.set("owner", currentRepo.owner);
      params.set("repo", currentRepo.repo);
      if (currentRepo.selectedRevision) params.set("sha", currentRepo.selectedRevision);
    }
    if (filePath) params.set("file", filePath);
    if (startLine) params.set("line", String(startLine));
    const qs = params.toString();
    return qs ? `/explore?${qs}` : "/explore";
  };

  const buildAssistantHref = () => {
    const params = new URLSearchParams();
    if (submittedQuery.trim()) {
      params.set("q", submittedQuery.trim());
    }
    if (hits[0]?.filePath) {
      params.set("file", hits[0].filePath);
    }
    const qs = params.toString();
    return qs ? `/assistant?${qs}` : "/assistant";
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
          <label htmlFor="bug-query-input" className="sr-only">
            Describe bug symptom or debugging query
          </label>
          <input
            id="bug-query-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. cache returns stale data on focus, or token refresh fails with 401..."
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

        {/* Honest Hydration Notice for GitHub Path-Only Trees */}
        {(isPathOnlyMode || hasUnhydratedFiles) && (
          <div className="p-3 rounded-lg bg-theme-warning-surface border border-theme-yellow/40 text-theme-warning-text text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {isPathOnlyMode ? (
                  <>
                    <strong>Path-only mode:</strong> File contents are not hydrated yet (0 of{" "}
                    {eligibleFiles.length} source files loaded). Symptom search can only match file
                    paths until source files are hydrated.
                  </>
                ) : (
                  <>
                    <strong>Partial index:</strong> {hydratedCount} of {eligibleFiles.length} source
                    files are hydrated in memory. Hydrate more files for broader line-level matching.
                  </>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onFilesHydrated && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleHydrateFiles()}
                  disabled={hydrating}
                  icon={
                    hydrating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DownloadCloud className="w-3.5 h-3.5" />
                    )
                  }
                >
                  {hydrating ? "Hydrating..." : "Hydrate Top 60 Files"}
                </Button>
              )}
              <Link
                href={buildExploreHref()}
                className="px-2.5 py-1.5 rounded-lg bg-theme-surface border border-theme-border text-theme-blue hover:underline font-mono text-[11px]"
              >
                Search in Explorer →
              </Link>
            </div>
          </div>
        )}

        {hydrateMessage && (
          <div className="p-2.5 rounded-lg bg-theme-green-surface border border-theme-green/30 text-theme-green-text text-xs font-mono">
            {hydrateMessage}
          </div>
        )}
        {hydrateError && (
          <div className="p-2.5 rounded-lg bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text text-xs font-mono">
            {hydrateError}
          </div>
        )}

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
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-theme-text-muted">
            <span>
              {hits.length} grounded match{hits.length === 1 ? "" : "es"} for &ldquo;
              {submittedQuery}&rdquo;
              {isGitHubRepo ? ` (${hydratedCount}/${eligibleFiles.length} hydrated)` : ""}
            </span>
            <Link
              href={buildAssistantHref()}
              className="text-theme-blue hover:underline inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              <span>Synthesize full answer in Assistant →</span>
            </Link>
          </div>

          {hits.length === 0 ? (
            <Card className="p-6 text-center text-xs font-mono text-theme-text-muted space-y-2">
              <p>
                {isPathOnlyMode
                  ? `No file paths matched across ${eligibleFiles.length} unhydrated files. Click "Hydrate Top 60 Files" above or search in Explorer to inspect code lines.`
                  : `No matching lines found across ${hydratedCount} hydrated file${hydratedCount === 1 ? "" : "s"} (${files.length} total entries). Try broader keywords (e.g., error, auth, parse, cache).`}
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {hits.map((hit, idx) => {
                const caseId = buildQueryCaseId(currentRepo.fullName, hit.filePath, hit.startLine);
                const isTracked = Boolean(trackedCaseIds?.has(caseId));
                return (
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
                      {isTracked && (
                        <Badge variant="primary" size="sm">
                          Tracked
                        </Badge>
                      )}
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
                      {isTracked ? "Update Case" : "Track Case"}
                    </Button>
                    <Link
                      href={buildExploreHref(hit.filePath, hit.startLine)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-theme-blue text-white text-xs font-medium hover:bg-theme-blue-hover transition-colors"
                    >
                      <span>Open in Explorer</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
