"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search as SearchIcon,
  FileCode,
  ArrowRight,
  AlertTriangle,
  DownloadCloud,
  CheckCircle2
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import type { SearchResult } from "@repopilot/core";
import { SearchEngine } from "@repopilot/search";
import { clientFetch } from "@/lib/api";
import { looksLikeQuestion } from "@/lib/repoAddress";
import { getRepoSymbols } from "@/lib/repoSymbolIndex";
import { useLinkedRepository } from "@/lib/useLinkedRepository";
import { probePythonEngineHealth, searchWithPythonEngine } from "@/lib/engineClient";

function SearchContent() {
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") || "";
  const router = useRouter();
  useLinkedRepository();

  const { currentRepo, files, hydrateFiles, setIsImportModalOpen } = useRepository();

  const [query, setQuery] = useState(urlQuery);
  const [searchType, setSearchType] = useState<"all" | "symbol" | "path" | "text">("all");
  const [selectedLanguage, setSelectedLanguage] = useState<string>("all");
  const [pathPrefix, setPathPrefix] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [serverSearchFailed, setServerSearchFailed] = useState(false);
  const [isHydrating, setIsHydrating] = useState(false);
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [hydratedNotice, setHydratedNotice] = useState<string | null>(null);

  const languages = useMemo(
    () => Array.from(new Set(files.map((f) => f.language).filter(Boolean) as string[])).sort(),
    [files]
  );

  const hydratedFileCount = useMemo(
    () => files.filter((f) => typeof f.content === "string" && f.content.length > 0).length,
    [files]
  );

  // Kept between searches, so that the symbols are only worked out once
  const localContents = useMemo(
    () => new Map(files.flatMap((f) => (typeof f.content === "string" && f.content ? [[f.path, f.content] as const] : []))),
    [files]
  );

  const isPathOnly = Boolean(serverSearchFailed && currentRepo && !currentRepo.isLocal && files.length > 0 && hydratedFileCount < files.length / 2);

  const buildExploreHref = useCallback(
    (res: SearchResult) => {
      const params = new URLSearchParams();
      if (currentRepo && !currentRepo.isLocal) {
        params.set("owner", currentRepo.owner);
        params.set("repo", currentRepo.repo);
        if (currentRepo.selectedRevision) {
          params.set("sha", currentRepo.selectedRevision);
        }
      }
      params.set("file", res.filePath);
      if (res.lineNumber) params.set("line", String(res.lineNumber));
      return `/explore?${params.toString()}`;
    },
    [currentRepo]
  );

  const runSearch = useCallback(
    async (queryOverride?: string) => {
      const q = (queryOverride ?? query).trim();
      if (!q) {
        setResults([]);
        setHasSearched(false);
        return;
      }

      setIsSearching(true);
      setHasSearched(true);

      try {
        // Only route to Python FTS5 Engine when online & local repo has a real filesystem path (not pseudo local:// URL)
        const hasRealLocalPath = Boolean(
          currentRepo?.isLocal &&
            currentRepo.url &&
            !currentRepo.url.startsWith("local://")
        );

        if (hasRealLocalPath && currentRepo) {
          const pythonOnline = await probePythonEngineHealth(1000);
          if (pythonOnline) {
            const pyHits = await searchWithPythonEngine(currentRepo.url, q, {
              language: selectedLanguage !== "all" ? selectedLanguage : undefined,
              pathPrefix: pathPrefix.trim() || undefined,
              limit: 50
            });
            if (pyHits && pyHits.length > 0) {
              setResults(
                pyHits.map((hit) => ({
                  filePath: hit.file_path,
                  lineNumber: hit.line_number,
                  matchType: "symbol" as const,
                  previewText: hit.snippet || hit.symbol_name,
                  score: hit.score,
                  symbolKind: "function"
                }))
              );
              return;
            }
          }
        }

        // GitHub repos: the server already holds the full archive, so search every file there.
        if (currentRepo && !currentRepo.isLocal) {
          const res = await clientFetch("/api/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              owner: currentRepo.owner,
              repo: currentRepo.repo,
              sha: currentRepo.selectedRevision,
              query: q,
              type: searchType,
              language: selectedLanguage !== "all" ? selectedLanguage : undefined,
              pathPrefix: pathPrefix.trim() || undefined
            })
          }).catch(() => null);
          const data = res?.ok ? await res.json().catch(() => null) : null;
          if (data?.mode === "full" || (data && searchType === "path")) {
            setServerSearchFailed(false);
            setResults(data.results);
            return;
          }
          setServerSearchFailed(true);
        }


        const engine = new SearchEngine({
          files,
          symbols: await getRepoSymbols(files, localContents),
          fileContents: localContents
        });

        const matches = engine.search({
          query: q,
          type: searchType,
          language: selectedLanguage !== "all" ? selectedLanguage : undefined,
          pathPrefix: pathPrefix.trim() || undefined,
          limit: 50
        });

        setResults(matches);
      } finally {
        setIsSearching(false);
      }
    },
    [query, currentRepo, files, localContents, searchType, selectedLanguage, pathPrefix]
  );

  // Keep input synced with URL query param changes
  useEffect(() => {
    if (urlQuery) {
      setQuery(urlQuery);
    }
  }, [urlQuery]);

  // Re-run search whenever searchParams, files, searchType, or selectedLanguage change
  const runSearchRef = useRef(runSearch);
  runSearchRef.current = runSearch;

  useEffect(() => {
    const activeQ = urlQuery || query.trim();
    if (activeQ && (hasSearched || urlQuery)) {
      void runSearchRef.current(activeQ);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, files, searchType, selectedLanguage]);

  const handleIndexKeyFiles = async () => {
    if (!currentRepo || currentRepo.isLocal) return;
    setIsHydrating(true);
    setHydrateError(null);
    setHydratedNotice(null);
    try {
      const count = await hydrateFiles(undefined, 120);
      setHydratedNotice(
        count > 0
          ? `Indexed ${count} key source files into memory for full-text & symbol search.`
          : "No additional source files were hydrated."
      );
    } catch (err) {
      setHydrateError(err instanceof Error ? err.message : "Failed to hydrate repository files.");
    } finally {
      setIsHydrating(false);
    }
  };

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto my-12 space-y-4 bg-theme-surface border-theme-border">
        <div className="w-12 h-12 rounded-xl bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto shadow-xs">
          <SearchIcon className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-theme-text">
            No Repository Loaded
          </h1>
          <p className="text-xs text-theme-text-muted mt-1.5 leading-relaxed max-w-md mx-auto">
            Import a public GitHub repository or open a local folder to perform deterministic code search and symbol navigation.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-theme-text text-sm font-medium transition-colors"
          >
            Go Home
          </Link>
          <Button
            variant="primary"
            size="md"
            onClick={() => setIsImportModalOpen(true)}
          >
            Connect Repository
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* Search Header Bar */}
      <div>
        <h1 className="text-lg font-semibold text-theme-text font-sans flex items-center gap-2">
          <SearchIcon className="w-5 h-5 text-theme-blue" />
          <span>Code &amp; Symbol Search</span>
        </h1>
        <p className="text-xs text-theme-text-muted mt-0.5 font-mono">
          Searches names, symbols and file text across {files.length} files in {currentRepo.owner}/{currentRepo.repo}. A question gets an answer with the lines behind it.
        </p>
      </div>

      {/* Honest Path-Only Indexing Banner for GitHub Repos */}
      {isPathOnly && (
        <div className="p-4 rounded-xl bg-theme-warning-surface border border-theme-yellow/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-theme-warning-text">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-semibold block">Path-Only Search Active</span>
              <p className="leading-relaxed">
                File contents have not been downloaded for this GitHub repository yet. Filename/path search works immediately; index key source files to enable full-text and AST symbol search.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={isHydrating}
            onClick={() => void handleIndexKeyFiles()}
            icon={<DownloadCloud className="w-3.5 h-3.5 text-theme-blue" />}
            className="shrink-0"
          >
            Index Key Files
          </Button>
        </div>
      )}

      {hydratedNotice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-theme-green-surface border border-theme-green/30 text-xs font-mono text-theme-green-text flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{hydratedNotice}</span>
        </div>
      )}

      {hydrateError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-theme-danger-surface border border-theme-red/30 text-xs font-mono text-theme-danger-text flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{hydrateError}</span>
        </div>
      )}

      {/* Query Form Box */}
      <Card className="p-4 space-y-3 bg-theme-surface border-theme-border shadow-xs">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (looksLikeQuestion(query)) router.push(`/assistant?q=${encodeURIComponent(query.trim())}`);
            else void runSearch();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="flex-1">
            <Input
              type="text"
              aria-label="Search code, symbols, or filenames, or ask a question"
              placeholder="A name, some text, or a question"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              icon={<SearchIcon className="w-4 h-4" />}
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="md"
            isLoading={isSearching}
            icon={<SearchIcon className="w-4 h-4" />}
            className="shrink-0"
          >
            {looksLikeQuestion(query) ? "Get an answer" : "Search Code"}
          </Button>
        </form>

        {/* Filter Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-theme-border text-xs font-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-theme-text-muted mr-1">Type:</span>
            {(["all", "symbol", "path", "text"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={searchType === t}
                onClick={() => setSearchType(t)}
                className={`px-2.5 py-1 rounded-full capitalize transition-colors cursor-pointer ${
                  searchType === t
                    ? "bg-theme-blue text-white font-medium"
                    : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="search-path-prefix" className="text-theme-text-muted">
                Path:
              </label>
              <input
                id="search-path-prefix"
                type="text"
                value={pathPrefix}
                onChange={(e) => setPathPrefix(e.target.value)}
                placeholder="e.g. src/app"
                className="w-32 bg-theme-surface-alt border border-theme-border text-theme-text text-base sm:text-xs rounded-lg px-2 py-1 focus:outline-none focus:border-theme-blue"
              />
            </div>

            {languages.length > 0 && (
              <div className="flex items-center gap-1.5">
                <label htmlFor="search-language-select" className="text-theme-text-muted">
                  Language:
                </label>
                <select
                  id="search-language-select"
                  value={selectedLanguage}
                  onChange={(e) => setSelectedLanguage(e.target.value)}
                  className="bg-theme-surface-alt border border-theme-border text-theme-text text-xs rounded-lg px-2.5 py-1 focus:outline-none focus:border-theme-blue cursor-pointer"
                >
                  <option value="all">All Languages</option>
                  {languages.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Results Section */}
      <div className="space-y-3">
        {hasSearched && (
          <div className="flex items-center justify-between text-xs font-mono text-theme-text-muted">
            <span>
              {results.length} {results.length === 1 ? "result" : "results"} found for &ldquo;{query.trim()}&rdquo;
            </span>
          </div>
        )}

        {results.length > 0 ? (
          <div className="space-y-2">
            {results.map((res, idx) => (
              <Link
                key={`${res.filePath}:${res.lineNumber}:${idx}`}
                href={buildExploreHref(res)}
                className="block p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-blue/40 hover:bg-theme-surface-alt transition-all group font-mono text-xs shadow-xs focus:outline-none focus:ring-2 focus:ring-theme-blue"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 truncate min-w-0">
                    <FileCode className="w-4 h-4 text-theme-blue shrink-0" />
                    <span className="text-theme-text font-semibold group-hover:text-theme-blue-text truncate transition-colors">
                      {res.filePath}
                    </span>
                    <span className="text-theme-text-muted shrink-0">
                      :line {res.lineNumber}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Badge
                      variant={res.matchType === "symbol" ? "primary" : "neutral"}
                      size="sm"
                    >
                      {res.matchType}
                    </Badge>
                    <ArrowRight className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue-text group-hover:translate-x-0.5 transition-all" />
                  </div>
                </div>

                <div className="pl-6 text-theme-text-muted text-[11px] truncate bg-theme-surface-alt py-1 px-2 rounded-md border border-theme-border">
                  {res.previewText}
                </div>
              </Link>
            ))}
          </div>
        ) : hasSearched && !isSearching ? (
          <Card className="p-10 text-center space-y-3 bg-theme-surface border-theme-border shadow-xs">
            <SearchIcon className="w-8 h-8 text-theme-text-muted mx-auto opacity-60" />
            <h2 className="text-sm font-mono font-semibold text-theme-text">
              0 results found for &ldquo;{query.trim()}&rdquo;
            </h2>
            <p className="text-xs text-theme-text-muted max-w-md mx-auto">
              {isPathOnly
                ? "Currently searching file paths only. Click \"Index Key Files\" above to search inside source code and symbol definitions."
                : "Try broadening your query, clearing the path/language filter, or switching Type to \"All\"."}
            </p>
            {(pathPrefix || selectedLanguage !== "all" || searchType !== "all") && (
              <div className="pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setPathPrefix("");
                    setSelectedLanguage("all");
                    setSearchType("all");
                  }}
                >
                  Reset Filters
                </Button>
              </div>
            )}
          </Card>
        ) : (
          <Card className="p-12 text-center space-y-3 bg-theme-surface border-theme-border shadow-xs">
            <SearchIcon className="w-8 h-8 text-theme-blue mx-auto opacity-60" />
            <h2 className="text-sm font-mono font-semibold text-theme-text">
              Deterministic Search Console
            </h2>
            <p className="text-xs text-theme-text-muted max-w-sm mx-auto">
              Type a filename, directory, or symbol identifier above to search across {currentRepo.owner}/{currentRepo.repo}.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs font-mono text-theme-text-muted">
          Loading Search Console...
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
