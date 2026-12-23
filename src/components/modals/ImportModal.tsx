"use client";

import React, { useState, useRef, useEffect, useId, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Github,
  ArrowRight,
  AlertCircle,
  Clock,
  FolderOpen,
  ShieldCheck,
  UploadCloud,
  Loader2,
  Smartphone
} from "lucide-react";
import { parseGitHubRepoTarget, type RepositoryReference } from "@repopilot/core";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { clientFetch } from "@/lib/api";
import { parseLocalFolder, LocalIngestionProgress } from "@/lib/localRepository";
import { getIndexFromIndexedDB } from "@/lib/browserIndexCache";
import { canUseOptionalStorage } from "@/lib/cookieConsent";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ImportModal: React.FC = () => {
  const router = useRouter();
  const {
    isImportModalOpen,
    setIsImportModalOpen,
    saveRecentRepo,
    setRateLimit,
    recentRepos,
    setFiles,
    setTreeTruncated
  } = useRepository();

  const titleId = useId();
  const urlInputId = useId();
  const githubTabId = useId();
  const localTabId = useId();
  const githubPanelId = useId();
  const localPanelId = useId();

  const [activeTab, setActiveTab] = useState<"github" | "local">("github");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [ingestionProgress, setIngestionProgress] = useState<LocalIngestionProgress | null>(null);
  const [supportsFolderPicker, setSupportsFolderPicker] = useState<boolean>(true);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const githubTabRef = useRef<HTMLButtonElement>(null);
  const localTabRef = useRef<HTMLButtonElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isOpenRef = useRef(isImportModalOpen);
  const loadingRef = useRef(loading);

  isOpenRef.current = isImportModalOpen;
  loadingRef.current = loading;

  const closeModal = useCallback(() => {
    if (loadingRef.current) return;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsImportModalOpen(false);
  }, [setIsImportModalOpen]);

  // Feature detection for mobile folder picker
  useEffect(() => {
    if (typeof window !== "undefined") {
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      const hasWebkit = "webkitdirectory" in document.createElement("input");
      setSupportsFolderPicker(!isMobile && hasWebkit);
    }
  }, []);

  // Abort any in-flight import whenever modal closes or unmounts
  useEffect(() => {
    if (!isImportModalOpen && abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, [isImportModalOpen]);

  // Body scroll lock, focus trap, Escape guard, and focus restoration
  useEffect(() => {
    if (!isImportModalOpen) {
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === "function") {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      if (activeTab === "github") {
        urlInputRef.current?.focus();
      } else {
        dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
      }
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!loadingRef.current) {
          e.preventDefault();
          closeModal();
        }
        return;
      }

      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const current = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!current || current === first || !dialogRef.current.contains(current)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!current || current === last || !dialogRef.current.contains(current)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
    // Intentionally omit activeTab from re-locking focus/scroll unnecessarily
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isImportModalOpen, closeModal]);

  if (!isImportModalOpen) return null;

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      let nextTab: "github" | "local" = activeTab;
      if (e.key === "Home") {
        nextTab = "github";
      } else if (e.key === "End") {
        nextTab = "local";
      } else {
        nextTab = activeTab === "github" ? "local" : "github";
      }
      setActiveTab(nextTab);
      setError(null);
      if (nextTab === "github") {
        githubTabRef.current?.focus();
      } else {
        localTabRef.current?.focus();
      }
    }
  };

  const handleImportGitHub = async (repoUrl: string) => {
    setError(null);
    const target = parseGitHubRepoTarget(repoUrl);
    if (!target) {
      setError(
        "Please enter a valid GitHub repository URL or shorthand (e.g., https://github.com/owner/repo, git@github.com:owner/repo.git, or owner/repo)."
      );
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    try {
      const payload: { url: string; ref?: string; subfolder?: string } = {
        url: target.normalizedUrl
      };
      if (target.ref) payload.ref = target.ref;
      if (target.subpath) payload.subfolder = target.subpath;

      const res = await clientFetch("/api/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const data = await res.json();

      if (controller.signal.aborted || !isOpenRef.current) return;

      if (!res.ok) {
        if (res.status === 429) {
          const wait = Number(data.retryAfter) || Number(res.headers.get("Retry-After")) || 20;
          throw new Error(
            `Rate limit reached for uncached imports. Please wait ${wait}s and click Import again, or sign in for higher limits.`
          );
        }
        throw new Error(data.error || "Failed to import repository from GitHub.");
      }

      if (data.rateLimit) {
        setRateLimit(data.rateLimit);
      }

      saveRecentRepo(data.repository);
      setTreeTruncated(Boolean(data.treeTruncated));
      if (data.tree) {
        setFiles(data.tree);
      }
      setIsImportModalOpen(false);
      setUrl("");
      router.push("/explore");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      if (controller.signal.aborted || !isOpenRef.current) return;
      setError(
        err instanceof Error && err.message
          ? err.message
          : "An unexpected error occurred during import."
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setLoading(false);
    }
  };

  const handleProcessFolderFiles = async (selectedFiles: FileList | File[]) => {
    if (!selectedFiles || selectedFiles.length === 0 || loading) return;
    setError(null);
    setLoading(true);
    setIngestionProgress(null);

    try {
      const result = await parseLocalFolder(selectedFiles, (progress) => {
        if (isOpenRef.current) {
          setIngestionProgress(progress);
        }
      });

      if (!isOpenRef.current) return;

      saveRecentRepo(result.repository);
      setFiles(result.files);
      setIsImportModalOpen(false);
      router.push("/explore");
    } catch (err: unknown) {
      if (!isOpenRef.current) return;
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Failed to parse local directory files."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFolderInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void handleProcessFolderFiles(e.target.files);
    }
    // Reset value so picking the same directory again fires onChange
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (loading) return;
    if (e.dataTransfer.files) {
      void handleProcessFolderFiles(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!loading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDropZoneClick = () => {
    if (loading) return;
    folderInputRef.current?.click();
  };

  const handleDropZoneKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (loading) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      folderInputRef.current?.click();
    }
  };

  const handleRecentRepoClick = async (item: RepositoryReference) => {
    if (loading) return;
    setError(null);

    if (item.isLocal) {
      if (!canUseOptionalStorage()) {
        setActiveTab("local");
        setError(
          `Local folder "${item.fullName}" cannot be restored while browser storage is disabled. Please select the folder again.`
        );
        return;
      }

      const sha = item.selectedRevision || item.defaultBranch || "local";
      const cached = await getIndexFromIndexedDB(item.owner, item.repo, sha);
      if (!isOpenRef.current) return;

      if (!cached || !Array.isArray(cached.tree) || cached.tree.length === 0) {
        setActiveTab("local");
        setError(
          `Local folder contents for "${item.fullName}" are no longer cached in this browser. Please select the folder again.`
        );
        return;
      }

      saveRecentRepo(item);
      setTreeTruncated(Boolean(cached.treeTruncated));
      setFiles(cached.tree);
      setIsImportModalOpen(false);
      router.push("/explore");
      return;
    }

    void handleImportGitHub(item.url);
  };

  const progressPercent = ingestionProgress
    ? Math.min(
        100,
        Math.max(
          0,
          (ingestionProgress.processed / Math.max(1, ingestionProgress.totalDiscovered)) * 100
        )
      )
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 transition-opacity duration-150"
    >
      {/* Backdrop light-dismiss (ignored while loading) */}
      <div
        className="fixed inset-0"
        onClick={closeModal}
        aria-hidden="true"
      />

      <div
        ref={dialogRef}
        className="relative z-10 w-full max-w-xl bg-theme-surface border-t sm:border border-theme-border rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden transition-transform duration-150 max-h-[92dvh] overflow-y-auto pb-safe sm:pb-0"
      >
        {/* Mobile drag indicator handle */}
        <div className="w-12 h-1.5 bg-theme-border rounded-full mx-auto my-2.5 sm:hidden shrink-0" aria-hidden="true" />

        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-theme-border bg-theme-surface-alt/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue shrink-0">
              {activeTab === "github" ? (
                <Github className="w-4 h-4" aria-hidden="true" />
              ) : (
                <FolderOpen className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold text-theme-text tracking-tight">
                {activeTab === "github" ? "Import Repository" : "Open Local Project Folder"}
              </h2>
              <p className="text-xs text-theme-text-muted">
                {activeTab === "github"
                  ? "Public repos work immediately; private repos use your session GitHub token."
                  : "Read in your browser. Nothing is uploaded unless you choose a cloud AI model."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            disabled={loading}
            aria-label="Close modal"
            className="flex items-center justify-center min-h-[44px] min-w-[44px] text-theme-text-muted hover:text-theme-text rounded-md hover:bg-theme-surface-alt transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Accessible Tab Selection */}
        <div
          role="tablist"
          aria-label="Repository import source"
          onKeyDown={handleTabKeyDown}
          className="flex border-b border-theme-border bg-theme-surface-alt/30 px-4 sm:px-6 pt-1"
        >
          <button
            ref={githubTabRef}
            id={githubTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "github"}
            aria-controls={githubPanelId}
            tabIndex={activeTab === "github" ? 0 : -1}
            disabled={loading}
            onClick={() => {
              setActiveTab("github");
              setError(null);
            }}
            className={`flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-mono font-medium border-b-2 transition-colors cursor-pointer disabled:cursor-not-allowed ${
              activeTab === "github"
                ? "border-theme-blue text-theme-text bg-theme-surface"
                : "border-transparent text-theme-text-muted hover:text-theme-text"
            }`}
          >
            <Github className="w-3.5 h-3.5" aria-hidden="true" />
            <span>GitHub Repository</span>
          </button>
          <button
            ref={localTabRef}
            id={localTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "local"}
            aria-controls={localPanelId}
            tabIndex={activeTab === "local" ? 0 : -1}
            disabled={loading}
            onClick={() => {
              setActiveTab("local");
              setError(null);
            }}
            className={`flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-mono font-medium border-b-2 transition-colors cursor-pointer disabled:cursor-not-allowed ${
              activeTab === "local"
                ? "border-theme-blue text-theme-text bg-theme-surface"
                : "border-transparent text-theme-text-muted hover:text-theme-text"
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Local Directory</span>
          </button>
        </div>

        {/* Form Body */}
        <div className="p-4 sm:p-6 space-y-4">
          {activeTab === "github" ? (
            <div role="tabpanel" id={githubPanelId} aria-labelledby={githubTabId}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (url.trim() && !loading) {
                    void handleImportGitHub(url.trim());
                  }
                }}
                className="space-y-3"
              >
                <div>
                  <label
                    htmlFor={urlInputId}
                    className="block text-xs font-mono font-medium text-theme-text mb-1.5"
                  >
                    GitHub Repository URL
                  </label>
                  <Input
                    ref={urlInputRef}
                    id={urlInputId}
                    type="text"
                    placeholder="https://github.com/owner/repo, git@github.com:owner/repo.git, or owner/repo"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setError(null);
                    }}
                    disabled={loading}
                    autoFocus
                  />
                  <p className="mt-1.5 text-[11px] font-mono text-theme-text-muted leading-relaxed">
                    Supports HTTPS, <code>/tree/branch/subpath</code>, <code>git@github.com:owner/repo.git</code>, and <code>owner/repo</code> links. Private or owned repos are verified automatically when your GitHub Token is set in Settings.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="leading-relaxed">{error}</div>
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={closeModal}
                    disabled={loading}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={loading}
                    disabled={!url.trim()}
                    icon={<ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
                    className="w-full sm:w-auto"
                  >
                    {loading ? "Resolving & Indexing..." : "Import Repository"}
                  </Button>
                </div>
              </form>
            </div>
          ) : (
            <div role="tabpanel" id={localPanelId} aria-labelledby={localTabId}>
              {!supportsFolderPicker ? (
                /* Graceful Fallback for Mobile Devices lacking Directory Picker */
                <div className="p-5 rounded-xl bg-theme-surface-alt border border-theme-border text-center space-y-3 font-mono text-xs">
                  <div className="w-10 h-10 rounded-full bg-theme-warning-surface border border-theme-yellow/30 flex items-center justify-center text-theme-warning-text mx-auto">
                    <Smartphone className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-semibold text-theme-text text-sm">
                      Local Folder Picker Unavailable on Mobile
                    </h3>
                    <p className="text-theme-text-muted text-[11px] leading-relaxed max-w-sm mx-auto">
                      Mobile browsers (including iOS Safari and Android Chrome) restrict web applications from picking entire directory trees from local storage.
                    </p>
                  </div>
                  {error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs text-left font-mono"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="leading-relaxed">{error}</div>
                    </div>
                  )}
                  <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2">
                    <Button
                      variant="primary"
                      size="md"
                      className="w-full sm:w-auto"
                      onClick={() => {
                        setActiveTab("github");
                        setError(null);
                      }}
                    >
                      Inspect via GitHub URL Instead
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <input
                    type="file"
                    ref={folderInputRef}
                    onChange={handleFolderInput}
                    className="hidden"
                    disabled={loading}
                    // @ts-expect-error webkitdirectory is non-standard but widely supported on desktop
                    webkitdirectory=""
                    directory=""
                    multiple
                  />

                  <div
                    role="button"
                    tabIndex={loading ? -1 : 0}
                    aria-disabled={loading}
                    aria-label="Select a local project directory to import"
                    onDrop={handleDrop}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onClick={handleDropZoneClick}
                    onKeyDown={handleDropZoneKeyDown}
                    className={`flex flex-col items-center justify-center p-6 sm:p-8 border-2 border-dashed rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue focus-visible:ring-offset-2 focus-visible:ring-offset-theme-surface ${
                      loading
                        ? "opacity-75 cursor-wait border-theme-border bg-theme-surface-alt/40"
                        : isDragging
                          ? "border-theme-blue bg-theme-blue/5 scale-[1.01] cursor-pointer"
                          : "border-theme-border hover:border-theme-blue bg-theme-surface-alt/40 hover:bg-theme-surface-alt cursor-pointer"
                    }`}
                  >
                    <div className="w-12 h-12 rounded-full bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue mb-3 shadow-xs">
                      {loading ? (
                        <Loader2 className="w-6 h-6 animate-spin text-theme-blue" aria-hidden="true" />
                      ) : (
                        <UploadCloud className="w-6 h-6" aria-hidden="true" />
                      )}
                    </div>

                    <div className="text-center space-y-1">
                      <span className="text-xs font-semibold text-theme-text block font-mono">
                        {loading
                          ? "Reading & Parsing Files Locally..."
                          : "Drag & drop a local project directory here"}
                      </span>
                      <span className="text-[11px] text-theme-text-muted block">
                        or click / press Enter to choose a folder via browser file selector
                      </span>
                    </div>

                    {ingestionProgress && (
                      <div className="mt-4 w-full max-w-xs space-y-1.5 text-center">
                        <div className="flex justify-between text-[11px] font-mono text-theme-text-muted">
                          <span className="truncate max-w-[200px] text-left">
                            {ingestionProgress.currentFile}
                          </span>
                          <span>
                            {ingestionProgress.processed} / {ingestionProgress.totalDiscovered}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(progressPercent)}
                          className="w-full bg-theme-surface-alt rounded-full h-1.5 overflow-hidden border border-theme-border"
                        >
                          <div
                            className="bg-theme-blue h-full transition-all duration-150"
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Privacy Guarantee Pill */}
                  <div className="flex items-center gap-2.5 p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted">
                    <ShieldCheck className="w-4 h-4 text-theme-green shrink-0" aria-hidden="true" />
                    <span className="text-[11px] leading-relaxed">
                      <strong className="text-theme-text">Stays on this computer:</strong> search, answers and debugging run in your browser. Cloud AI modes send the files that fit your question. Automatically ignores <code className="text-theme-blue">node_modules</code>, <code className="text-theme-blue">.git</code>, build artifacts, and binary assets.
                    </span>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="leading-relaxed">{error}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Recently Loaded Repositories */}
          {recentRepos && recentRepos.length > 0 ? (
            <div className="pt-3 border-t border-theme-border">
              <span className="text-[11px] font-mono text-theme-text-muted uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Clock className="w-3 h-3 text-theme-blue" aria-hidden="true" />
                <span>Recently Loaded Repositories ({recentRepos.length})</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {recentRepos.slice(0, 4).map((item) => (
                  <button
                    key={item.fullName}
                    type="button"
                    disabled={loading}
                    onClick={() => void handleRecentRepoClick(item)}
                    className="flex items-center justify-between p-2.5 min-h-[44px] rounded-lg bg-theme-surface-alt hover:bg-theme-surface border border-theme-border hover:border-theme-blue/40 text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed group shadow-xs"
                  >
                    <div className="truncate min-w-0">
                      <span className="text-xs font-mono font-medium text-theme-text group-hover:text-theme-blue truncate block">
                        {item.fullName}
                      </span>
                      <span className="text-[10px] text-theme-text-muted font-mono block">
                        {item.isLocal ? "Local Folder" : `@${item.defaultBranch || "main"}`}
                      </span>
                    </div>
                    <ArrowRight
                      className="w-3.5 h-3.5 text-theme-text-subtle group-hover:text-theme-blue shrink-0 group-hover:translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
