"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import type { RepositoryReference, RepositoryFile, AIProviderConfiguration } from "@repopilot/core";
import { clientFetch } from "@/lib/api";
import {
  getIndexFromIndexedDB,
  saveIndexToIndexedDB,
  updateCachedFilesInIndexedDB
} from "@/lib/browserIndexCache";
import { canUseOptionalStorage } from "@/lib/cookieConsent";
import { TieredRepoLoader, createGitHubFileProxyFallback } from "@/lib/rawCdnFetcher";

export interface ActiveInvestigation {
  id: string;
  repoKey: string;
  commitSha: string;
  title: string;
  description: string;
  stackTrace: string;
  parsedTrace: any;
  hypotheses: any[];
  candidatePatch?: {
    filePath: string;
    diff: string;
    rationale: string;
  };
  suggestedTests: string[];
  reproducibleReport: string;
  createdAt: string;
}

export type UserIntent = "contributor" | "bug_hunter" | "architecture";

export interface AuthStatus {
  authenticated: boolean;
  user?: string;
  error?: string;
  checking: boolean;
}

interface RepositoryContextType {
  currentRepo: RepositoryReference | null;
  setCurrentRepo: (repo: RepositoryReference | null) => void;
  files: RepositoryFile[];
  setFiles: React.Dispatch<React.SetStateAction<RepositoryFile[]>>;
  updateFileContent: (path: string, content: string) => void;
  hydrateFiles: (paths?: string[], maxFiles?: number) => Promise<number>;
  treeTruncated: boolean;
  setTreeTruncated: (truncated: boolean) => void;
  recentRepos: RepositoryReference[];
  saveRecentRepo: (repo: RepositoryReference) => void;
  activeInvestigation: ActiveInvestigation | null;
  setActiveInvestigation: (inv: ActiveInvestigation | null) => void;
  isImportModalOpen: boolean;
  setIsImportModalOpen: (open: boolean) => void;
  aiConfig: AIProviderConfiguration;
  setAiConfig: React.Dispatch<React.SetStateAction<AIProviderConfiguration>>;
  rateLimit: { remaining: number; limit: number };
  setRateLimit: React.Dispatch<React.SetStateAction<{ remaining: number; limit: number }>>;
  authStatus: AuthStatus;
  refreshRateLimit: () => Promise<void>;
  userIntent: UserIntent;
  setUserIntent: (intent: UserIntent) => void;
  loadedFromShaCache: boolean;
  setLoadedFromShaCache: (loaded: boolean) => void;
}

const RepositoryContext = createContext<RepositoryContextType | undefined>(undefined);

function getRepoRevisionKey(repo: RepositoryReference | null): string {
  if (!repo) return "";
  return repo.selectedRevision || repo.defaultBranch || "";
}

function normalizeRepoPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

function readSessionGitHubToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const token = sessionStorage.getItem("REPOPILOT_GH_TOKEN")?.trim();
    return token || undefined;
  } catch {
    return undefined;
  }
}

export const RepositoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentRepo, setCurrentRepo] = useState<RepositoryReference | null>(null);
  const [files, setFiles] = useState<RepositoryFile[]>([]);
  const [treeTruncated, setTreeTruncated] = useState<boolean>(false);
  const [recentRepos, setRecentRepos] = useState<RepositoryReference[]>([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [rateLimit, setRateLimit] = useState<{ remaining: number; limit: number }>({
    remaining: 5000,
    limit: 5000
  });
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    checking: true
  });
  const [aiConfig, setAiConfig] = useState<AIProviderConfiguration>({
    provider: "ollama",
    baseUrl: "http://localhost:11434",
    modelName: "qwen2.5-coder:1.5b",
    isAvailable: false
  });

  const [activeInvestigation, setActiveInvestigationState] = useState<ActiveInvestigation | null>(null);
  const [userIntent, setUserIntentState] = useState<UserIntent>("contributor");
  const [loadedFromShaCache, setLoadedFromShaCache] = useState(false);

  const currentRepoRef = useRef(currentRepo);
  currentRepoRef.current = currentRepo;

  const filesRef = useRef(files);
  filesRef.current = files;

  const activeHydrationAbortRef = useRef<AbortController | null>(null);
  const activeLoadersRef = useRef<Set<TieredRepoLoader>>(new Set());

  const cancelActiveHydration = useCallback(() => {
    if (activeHydrationAbortRef.current) {
      activeHydrationAbortRef.current.abort();
      activeHydrationAbortRef.current = null;
    }
    for (const loader of activeLoadersRef.current) {
      loader.cancel();
    }
    activeLoadersRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      cancelActiveHydration();
    };
  }, [cancelActiveHydration]);

  const refreshRateLimit = useCallback(async () => {
    setAuthStatus((prev) => ({ ...prev, checking: true, error: undefined }));
    try {
      const res = await clientFetch("/api/github/rate-limit");
      const data = await res.json();
      if (res.ok && data.success) {
        const limit = data.rateLimit?.limit ?? 5000;
        const remaining = data.rateLimit?.remaining ?? limit;
        setRateLimit({ remaining, limit });
        setAuthStatus({
          authenticated: Boolean(data.authenticated),
          user: data.user,
          checking: false
        });
      } else {
        setAuthStatus({
          authenticated: false,
          error: data.error || "Failed to verify credentials",
          checking: false
        });
      }
    } catch {
      setAuthStatus({
        authenticated: false,
        error: "Network error checking rate limit",
        checking: false
      });
    }
  }, []);

  // Load persisted active repo & history on mount, and refresh rate limit quota
  useEffect(() => {
    try {
      if (canUseOptionalStorage()) {
        const storedRecent = localStorage.getItem("REPOPILOT_RECENT_REPOS");
        if (storedRecent) {
          const parsed = JSON.parse(storedRecent);
          if (Array.isArray(parsed)) {
            setRecentRepos(parsed);
            if (!currentRepoRef.current && parsed.length > 0) {
              setCurrentRepo(parsed[0]);
            }
          }
        }
      }

      const storedInvestigation = localStorage.getItem("REPOPILOT_ACTIVE_INVESTIGATION");
      if (storedInvestigation) {
        setActiveInvestigationState(JSON.parse(storedInvestigation));
      }

      const storedAi = localStorage.getItem("REPOPILOT_AI_CONFIG");
      if (storedAi) {
        setAiConfig(JSON.parse(storedAi));
      }

      const storedIntent = localStorage.getItem("REPOPILOT_USER_INTENT") as UserIntent | null;
      if (storedIntent === "contributor" || storedIntent === "bug_hunter" || storedIntent === "architecture") {
        setUserIntentState(storedIntent);
      }
    } catch (e) {
      console.warn("Could not load from localStorage:", e);
    }

    void refreshRateLimit();
  }, [refreshRateLimit]);

  // Hydrate file tree from IndexedDB whenever currentRepo is active and files are empty
  useEffect(() => {
    if (!currentRepo || files.length > 0 || !canUseOptionalStorage()) return;
    const sha = getRepoRevisionKey(currentRepo);
    if (!sha) return;

    let cancelled = false;
    getIndexFromIndexedDB(currentRepo.owner, currentRepo.repo, sha).then((cached) => {
      if (!cancelled && cached && Array.isArray(cached.tree) && cached.tree.length > 0) {
        const mergedTree = cached.fileContents
          ? cached.tree.map((file) => {
              const cachedContent = cached.fileContents?.[file.path];
              if (file.content === undefined && typeof cachedContent === "string") {
                return {
                  ...file,
                  content: cachedContent,
                  lineCount: cachedContent.split("\n").length
                };
              }
              return file;
            })
          : cached.tree;
        setFiles(mergedTree);
        setTreeTruncated(Boolean(cached.treeTruncated));
        setLoadedFromShaCache(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentRepo, files.length]);

  // Persist active file tree and pinned commit SHA to IndexedDB while preserving cached symbols/contents
  useEffect(() => {
    if (!currentRepo || files.length === 0 || !canUseOptionalStorage()) return;
    const sha = getRepoRevisionKey(currentRepo);
    if (!sha) return;

    let cancelled = false;
    const persist = async () => {
      const existing = await getIndexFromIndexedDB(currentRepo.owner, currentRepo.repo, sha);
      if (cancelled) return;

      const inlineContents: Record<string, string> = {};
      for (const f of files) {
        if (typeof f.content === "string") {
          inlineContents[f.path] = f.content;
        }
      }

      const mergedContents =
        existing?.fileContents || Object.keys(inlineContents).length > 0
          ? { ...(existing?.fileContents || {}), ...inlineContents }
          : undefined;

      await saveIndexToIndexedDB(currentRepo.owner, currentRepo.repo, sha, {
        repository: currentRepo,
        tree: files,
        fileContents: mergedContents,
        symbols: existing?.symbols,
        treeTruncated,
        skippedReport: existing?.skippedReport
      });
    };

    void persist();
    return () => {
      cancelled = true;
    };
  }, [currentRepo, files, treeTruncated]);

  const setUserIntent = useCallback((intent: UserIntent) => {
    setUserIntentState(intent);
    try {
      localStorage.setItem("REPOPILOT_USER_INTENT", intent);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const setActiveInvestigation = useCallback((inv: ActiveInvestigation | null) => {
    setActiveInvestigationState(inv);
    try {
      if (inv) {
        localStorage.setItem("REPOPILOT_ACTIVE_INVESTIGATION", JSON.stringify(inv));
      } else {
        localStorage.removeItem("REPOPILOT_ACTIVE_INVESTIGATION");
      }
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const updateFileContent = useCallback((path: string, content: string) => {
    const normalizedTarget = normalizeRepoPath(path);
    const lineCount = content.split("\n").length;

    let matchedPath = path;
    setFiles((prev) =>
      prev.map((file) => {
        if (file.path === path || normalizeRepoPath(file.path) === normalizedTarget) {
          matchedPath = file.path;
          return {
            ...file,
            content,
            lineCount
          };
        }
        return file;
      })
    );

    const repo = currentRepoRef.current;
    const sha = getRepoRevisionKey(repo);
    if (repo && sha && canUseOptionalStorage()) {
      void updateCachedFilesInIndexedDB(repo.owner, repo.repo, sha, {
        [matchedPath]: content
      });
    }
  }, []);

  const applyHydratedBatch = useCallback(
    (repoFullName: string, commitSha: string, batch: Record<string, string>) => {
      const entries = Object.entries(batch);
      if (entries.length === 0) return;

      const active = currentRepoRef.current;
      if (
        !active ||
        active.fullName !== repoFullName ||
        getRepoRevisionKey(active) !== commitSha
      ) {
        return;
      }

      setFiles((prev) => {
        let changed = false;
        const next = prev.map((file) => {
          const updatedContent = batch[file.path];
          if (typeof updatedContent === "string" && file.content !== updatedContent) {
            changed = true;
            return {
              ...file,
              content: updatedContent,
              lineCount: updatedContent.split("\n").length
            };
          }
          return file;
        });
        return changed ? next : prev;
      });

      if (canUseOptionalStorage()) {
        void updateCachedFilesInIndexedDB(active.owner, active.repo, commitSha, batch);
      }
    },
    []
  );

  const hydrateFiles = useCallback(
    async (paths?: string[], maxFiles?: number): Promise<number> => {
      const repo = currentRepoRef.current;
      // Never fetch remote files for local in-browser repositories
      if (!repo || repo.isLocal) return 0;

      const commitSha = getRepoRevisionKey(repo);
      if (!commitSha) return 0;

      const currentTree = filesRef.current;
      const alreadyLoaded = new Set(
        currentTree.filter((f) => typeof f.content === "string").map((f) => f.path)
      );

      if (!activeHydrationAbortRef.current || activeHydrationAbortRef.current.signal.aborted) {
        activeHydrationAbortRef.current = new AbortController();
      }
      const signal = activeHydrationAbortRef.current.signal;
      const githubToken = readSessionGitHubToken();

      const loader = new TieredRepoLoader({
        signal,
        githubToken,
        preferProxy: repo.visibility === "private",
        fileProxyFallback: createGitHubFileProxyFallback({
          githubToken,
          signal
        })
      });
      activeLoadersRef.current.add(loader);

      try {
        if (Array.isArray(paths) && paths.length > 0) {
          const requestedLimit = typeof maxFiles === "number" && maxFiles > 0 ? maxFiles : paths.length;
          const missingPaths = Array.from(new Set(paths))
            .filter((p) => !alreadyLoaded.has(p))
            .slice(0, requestedLimit);

          if (missingPaths.length === 0) return 0;

          const fetched = await loader.prioritizePaths(repo.owner, repo.repo, commitSha, missingPaths);
          applyHydratedBatch(repo.fullName, commitSha, fetched);
          return Object.keys(fetched).length;
        }

        const missingTreeEntries = currentTree.filter((f) => typeof f.content !== "string");
        if (missingTreeEntries.length === 0) return 0;

        let hydratedCount = 0;
        const result = await loader.hydrateFiles(
          repo.owner,
          repo.repo,
          commitSha,
          missingTreeEntries,
          {
            maxFiles,
            onBatch: (batch) => {
              hydratedCount += Object.keys(batch).length;
              applyHydratedBatch(repo.fullName, commitSha, batch);
            }
          }
        );

        if (hydratedCount === 0) {
          const remainingCount = Object.keys(result.contents).length;
          if (remainingCount > 0) {
            applyHydratedBatch(repo.fullName, commitSha, result.contents);
            return remainingCount;
          }
        }
        return hydratedCount;
      } catch {
        return 0;
      } finally {
        loader.cancel();
        activeLoadersRef.current.delete(loader);
      }
    },
    [applyHydratedBatch]
  );

  const saveRecentRepo = useCallback(
    (repo: RepositoryReference) => {
      const prevRepo = currentRepoRef.current;
      const prevSha = getRepoRevisionKey(prevRepo);
      const nextSha = getRepoRevisionKey(repo);

      // Clear stale tree & investigation when switching repo OR switching commit SHA/revision
      if (!prevRepo || prevRepo.fullName !== repo.fullName || prevSha !== nextSha) {
        cancelActiveHydration();
        setFiles([]);
        setTreeTruncated(false);
        setActiveInvestigation(null);
        setLoadedFromShaCache(false);
      }

      setCurrentRepo(repo);
      setRecentRepos((prev) => {
        const filtered = prev.filter((r) => r.fullName !== repo.fullName);
        const updated = [repo, ...filtered].slice(0, 8);
        try {
          if (canUseOptionalStorage()) {
            localStorage.setItem("REPOPILOT_RECENT_REPOS", JSON.stringify(updated));
          }
        } catch {
          // Ignore storage write errors
        }
        return updated;
      });
    },
    [cancelActiveHydration, setActiveInvestigation]
  );

  // Keyboard shortcut: Redirect to dedicated /search page on Ctrl+K or Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        window.location.href = "/search";
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <RepositoryContext.Provider
      value={{
        currentRepo,
        setCurrentRepo,
        files,
        setFiles,
        updateFileContent,
        hydrateFiles,
        treeTruncated,
        setTreeTruncated,
        recentRepos,
        saveRecentRepo,
        activeInvestigation,
        setActiveInvestigation,
        isImportModalOpen,
        setIsImportModalOpen,
        aiConfig,
        setAiConfig,
        rateLimit,
        setRateLimit,
        authStatus,
        refreshRateLimit,
        userIntent,
        setUserIntent,
        loadedFromShaCache,
        setLoadedFromShaCache
      }}
    >
      {children}
    </RepositoryContext.Provider>
  );
};

export const useRepository = () => {
  const context = useContext(RepositoryContext);
  if (!context) {
    throw new Error("useRepository must be used within a RepositoryProvider");
  }
  return context;
};
