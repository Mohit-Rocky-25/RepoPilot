"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import {
  FolderArchive,
  Search,
  ArrowRight,
  Trash2,
  Bot,
  Bug,
  FileCode,
  Plus,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Copy,
  Check,
  Eye,
  X,
  AlertCircle
} from "lucide-react";
import { useWorkspace } from "@/context/WorkspaceContext";
import { useRepository, type UserIntent } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { GoogleUserNav } from "@/components/auth/GoogleUserNav";
import { useAuth } from "@/context/AuthContext";
import { GitHubLoginButton, GoogleLoginButton } from "@/components/auth/OAuthButtons";
import { exportSnapshotAsMarkdown, type WorkspaceSnapshot } from "@/lib/workspaceStore";
import { copyTextToClipboard } from "@/lib/clipboard";

export default function WorkplacePage() {
  const { currentRepo, files, userIntent, setUserIntent, setIsImportModalOpen } = useRepository();
  const {
    snapshots,
    loading,
    resumeSnapshot,
    deleteSnapshot,
    saveCurrentSession
  } = useWorkspace();

  const { user: googleUser, loading: userLoading, signInWithGoogle, signInWithGitHub } = useAuth();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"all" | "drafts" | "saved">("all");
  const [previewSnapshot, setPreviewSnapshot] = useState<WorkspaceSnapshot | null>(null);

  // New draft modal state
  const [isDraftModalOpen, setIsDraftModalOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [draftTags, setDraftTags] = useState("");
  const [draftType, setDraftType] = useState<"investigation" | "assistant" | "patch" | "general">("general");
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Escape key & scroll lock for modals
  useEffect(() => {
    if (!previewSnapshot && !isDraftModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewSnapshot(null);
        setIsDraftModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [previewSnapshot, isDraftModalOpen]);

  // Filter items
  const filteredItems = useMemo(() => {
    return snapshots.filter((item) => {
      if (activeTab === "drafts" && !item.isDraft) return false;
      if (activeTab === "saved" && item.isDraft) return false;

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.repoFullName.toLowerCase().includes(q) ||
        item.notes?.toLowerCase().includes(q) ||
        item.tags?.some((t) => t.toLowerCase().includes(q));

      const matchesTag = !selectedTag || item.tags?.includes(selectedTag);

      return matchesSearch && matchesTag;
    });
  }, [snapshots, activeTab, searchQuery, selectedTag]);

  const draftCount = useMemo(() => snapshots.filter((s) => s.isDraft).length, [snapshots]);
  const savedCount = useMemo(() => snapshots.filter((s) => !s.isDraft).length, [snapshots]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    snapshots.forEach((s) => s.tags?.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [snapshots]);

  const hasActiveFilters = Boolean(searchQuery.trim() || selectedTag || activeTab !== "all");

  const handleClearFilters = () => {
    setSearchQuery("");
    setSelectedTag(null);
    setActiveTab("all");
  };

  // Handle Quick Save Draft using object-param Wave 2A contract
  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setDraftError(null);

    if (!currentRepo) {
      setDraftError("Connect a GitHub repository or open a local folder first before saving a draft.");
      return;
    }

    const title = draftTitle.trim() || `${currentRepo.fullName} Draft`;
    const tags = draftTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSavingDraft(true);
    try {
      const created = await saveCurrentSession({
        title,
        tags: ["draft", ...tags],
        notes: draftNotes.trim(),
        isDraft: true,
        draftType,
        userEmail: googleUser?.email
      });

      if (!created) {
        setDraftError("Could not save draft. Ensure a repository is active and try again.");
        return;
      }

      setIsDraftModalOpen(false);
      setDraftTitle("");
      setDraftNotes("");
      setDraftTags("");
      setDraftType("general");
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : "Failed to save draft.");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleResume = async (id: string) => {
    setActionError(null);
    try {
      await resumeSnapshot(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to resume draft.");
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setActionError(null);
    setDeletingId(id);
    try {
      await deleteSnapshot(id);
      if (previewSnapshot?.id === id) setPreviewSnapshot(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to delete item.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyMarkdown = (snapshot: WorkspaceSnapshot) => {
    const md = exportSnapshotAsMarkdown(snapshot);
    void copyTextToClipboard(md).then((ok) => {
      if (ok) {
        setCopiedId(snapshot.id);
        setTimeout(() => setCopiedId(null), 2000);
      }
    });
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Top Banner: User Identity & Workplace Greeting */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-theme-surface to-theme-surface-alt border border-theme-border shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs uppercase font-mono tracking-wider font-semibold text-theme-blue-text">
                My Workplace
              </span>
              <span className="text-theme-border">&bull;</span>
              {googleUser ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-theme-green-text bg-theme-green-surface px-2 py-0.5 rounded border border-theme-green/30">
                  <CheckCircle2 className="w-3 h-3" />
                  Signed in as {googleUser.email} · Stored locally in this browser
                </span>
              ) : (
                <span className="text-xs font-mono text-theme-text-muted">
                  Stored locally in this browser
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-theme-text">
              {googleUser ? `${googleUser.name}'s Workspace & Drafts` : "Saved Workspaces & Drafts"}
            </h1>
            <p className="text-xs text-theme-text-muted max-w-2xl leading-relaxed">
              Resume your earlier explorations, bug fixes, candidate patches, and grounded AI assistant sessions stored locally in this browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                setDraftError(null);
                if (currentRepo) {
                  setDraftTitle(`${currentRepo.fullName} Draft`);
                } else {
                  setDraftTitle("");
                }
                setIsDraftModalOpen(true);
              }}
            >
              Save New Draft
            </Button>

            <GoogleUserNav size="sm" />
          </div>
        </div>

        {/* Guest Banner if not signed in */}
        {!googleUser && !userLoading && (
          <div className="mt-4 pt-4 border-t border-theme-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-theme-text-muted">
              <Sparkles className="w-4 h-4 text-theme-blue shrink-0" />
              <span>
                Drafts and snapshots are stored locally in this browser. Sign in with GitHub to unlock your personal 5,000 req/hr API quota.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GitHubLoginButton
                size="sm"
                quotaLabel="5,000 req/hr"
                onClick={() => void signInWithGitHub("/workplace")}
              />
              <GoogleLoginButton
                size="sm"
                onClick={() => void signInWithGoogle("/workplace")}
              />
            </div>
          </div>
        )}
      </div>

      {actionError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-theme-danger-surface border border-theme-red/30 text-xs font-mono text-theme-danger-text flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Intent-First Guided Onboarding Card */}
      <Card className="p-5 sm:p-6 border-theme-border bg-theme-surface">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div>
            <div className="text-xs font-sans uppercase tracking-wider text-theme-purple font-bold">
              Intent-First Guided Onboarding
            </div>
            <h2 className="text-lg font-bold text-theme-text mt-0.5">
              Choose your workflow focus{currentRepo ? ` for ${currentRepo.fullName}` : ""}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "contributor", label: "First-Time Contributor" },
                { id: "bug_hunter", label: "Bug Hunter" },
                { id: "architecture", label: "Architecture Review" }
              ] as { id: UserIntent; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={userIntent === opt.id}
                onClick={() => setUserIntent(opt.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-sans border transition-colors cursor-pointer ${
                  userIntent === opt.id
                    ? "bg-theme-purple/15 text-theme-purple border-theme-purple/40 font-semibold"
                    : "bg-theme-surface-alt text-theme-text-muted font-medium border-theme-border hover:text-theme-text"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {userIntent === "contributor" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-[13px]">
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border">
              <div className="font-sans font-bold text-theme-text mb-1">1. Project Guides</div>
              <p className="text-theme-text-muted leading-relaxed">
                {files.some((f) => f.path.toLowerCase().includes("contributing"))
                  ? "Detected CONTRIBUTING.md in repository. Read setup & PR conventions before coding."
                  : "Check README.md and docs in Explorer to understand repository setup."}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border">
              <div className="font-sans font-bold text-theme-text mb-1">2. Local Test Runner</div>
              <p className="text-theme-text-muted leading-relaxed">
                Run <code className="text-theme-blue-text font-mono text-xs">pytest</code> or <code className="text-theme-blue-text font-mono text-xs">npm test</code> locally to verify any proposed changes safely.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border flex flex-col justify-between gap-2">
              <div>
                <div className="font-sans font-bold text-theme-text mb-1">3. Claimable Issues</div>
                <p className="text-theme-text-muted">Start with Beginner &amp; Unclaimed issues.</p>
              </div>
              <Link href="/debugging" className="text-theme-blue-text font-sans font-semibold hover:underline inline-flex items-center gap-1">
                Open Beginner Triage <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}

        {userIntent === "bug_hunter" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-[13px]">
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border">
              <div className="font-sans font-bold text-theme-text mb-1">1. Critical &amp; Traceback Filter</div>
              <p className="text-theme-text-muted leading-relaxed">
                Debug &amp; Patch automatically prioritizes Critical bugs and issues containing embedded Python/Node stack traces.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border">
              <div className="font-sans font-bold text-theme-text mb-1">2. Deterministic Frame Mapping</div>
              <p className="text-theme-text-muted leading-relaxed">
                Select any issue to map traceback frames directly to exact enclosing functions via deterministic AST frame mapping.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border flex flex-col justify-between gap-2">
              <div>
                <div className="font-sans font-bold text-theme-text mb-1">3. Jump to Bug Triage</div>
                <p className="text-theme-text-muted">Inspect linked PRs and maintainer review feedback.</p>
              </div>
              <Link href="/debugging" className="text-theme-blue-text font-sans font-semibold hover:underline inline-flex items-center gap-1">
                Launch Bug Hunter View <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}

        {userIntent === "architecture" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-[13px]">
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border">
              <div className="font-sans font-bold text-theme-text mb-1">1. Manifest &amp; Entry Points</div>
              <p className="text-theme-text-muted leading-relaxed">
                {files.length > 0
                  ? `Indexed ${files.length} files. Inspect package.json, pyproject.toml, and core entry modules.`
                  : "Load a repository to inspect manifests, entry points, and module boundaries."}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border">
              <div className="font-sans font-bold text-theme-text mb-1">2. Dependency &amp; Call Graph</div>
              <p className="text-theme-text-muted leading-relaxed">
                Trace top call-graph hubs and cross-file imports across TypeScript, Python, Go, and Rust.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border flex flex-col justify-between gap-2">
              <div>
                <div className="font-sans font-bold text-theme-text mb-1">3. Interactive Topology</div>
                <p className="text-theme-text-muted">Explore module roles and dependency edges.</p>
              </div>
              <Link href="/architecture" className="text-theme-blue-text font-sans font-semibold hover:underline inline-flex items-center gap-1">
                Open Architecture Map <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}
      </Card>

      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter workplace items"
          className="flex items-center p-1 rounded-lg bg-theme-surface-alt border border-theme-border shrink-0 overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "all"}
            onClick={() => setActiveTab("all")}
            className={`px-3 py-1.5 text-xs font-mono rounded-md transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "all"
                ? "bg-theme-surface text-theme-text font-semibold shadow-xs"
                : "text-theme-text-muted hover:text-theme-text"
            }`}
          >
            All Items ({snapshots.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "drafts"}
            onClick={() => setActiveTab("drafts")}
            className={`px-3 py-1.5 text-xs font-mono rounded-md transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "drafts"
                ? "bg-theme-surface text-theme-text font-semibold shadow-xs"
                : "text-theme-text-muted hover:text-theme-text"
            }`}
          >
            Drafts ({draftCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "saved"}
            onClick={() => setActiveTab("saved")}
            className={`px-3 py-1.5 text-xs font-mono rounded-md transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "saved"
                ? "bg-theme-surface text-theme-text font-semibold shadow-xs"
                : "text-theme-text-muted hover:text-theme-text"
            }`}
          >
            Saved Snapshots ({savedCount})
          </button>
        </div>

        <div className="relative flex-1 sm:max-w-xs">
          <Search className="w-3.5 h-3.5 text-theme-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search drafts and workspaces"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search drafts & workspaces..."
            className="w-full pl-8 pr-3 py-1.5 bg-theme-surface border border-theme-border rounded-lg text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-subtle focus:outline-none focus:border-theme-blue focus:ring-1 focus:ring-theme-blue"
          />
        </div>
      </div>

      {/* Tag Pills */}
      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs">
          <span className="text-theme-text-muted text-[11px] font-mono mr-1">Tags:</span>
          {allTags.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={selectedTag === t}
              onClick={() => setSelectedTag(selectedTag === t ? null : t)}
              className={`px-2 py-0.5 rounded-full font-mono text-[11px] transition-colors cursor-pointer ${
                selectedTag === t
                  ? "bg-theme-blue text-white"
                  : "bg-theme-surface border border-theme-border text-theme-text-muted hover:text-theme-text"
              }`}
            >
              #{t}
            </button>
          ))}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-[11px] text-theme-blue-text hover:underline font-mono ml-1 cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Items Grid */}
      {loading ? (
        <div className="py-12 text-center text-xs text-theme-text-muted font-mono">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-theme-blue" />
          Loading workplace drafts...
        </div>
      ) : filteredItems.length === 0 ? (
        <Card className="p-8 text-center space-y-3 bg-theme-surface border border-theme-border rounded-xl">
          <div className="w-12 h-12 rounded-2xl bg-theme-surface-alt border border-theme-border flex items-center justify-center mx-auto text-theme-text-muted">
            <FolderArchive className="w-6 h-6" />
          </div>
          <h3 className="font-semibold text-sm text-theme-text">No Drafts or Workspaces Found</h3>
          <p className="text-xs text-theme-text-muted max-w-md mx-auto">
            {hasActiveFilters
              ? "No items matched your active tab, search query, or tag filter."
              : "Save your active repository, prompt notes, or investigation as a draft to resume it later."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {hasActiveFilters && (
              <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                Clear filters
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDraftError(null);
                setIsDraftModalOpen(true);
              }}
              className="text-xs"
            >
              Create New Draft
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const isConfirming = confirmDeleteId === item.id;
            const isDeleting = deletingId === item.id;
            return (
              <Card
                key={item.id}
                className="p-4 bg-theme-surface border border-theme-border rounded-xl flex flex-col justify-between hover:border-theme-blue/40 transition-all shadow-xs group"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs text-theme-text-muted font-mono mb-1">
                        <span className="truncate max-w-[200px]">{item.repoFullName}</span>
                        <span className="text-theme-border">&bull;</span>
                        <span className="text-[10px] bg-theme-surface-alt px-1.5 py-0.5 rounded border border-theme-border">
                          {item.commitSha.slice(0, 7)}
                        </span>
                      </div>
                      <h3 className="font-semibold text-sm text-theme-text group-hover:text-theme-blue-text transition-colors truncate">
                        {item.title}
                      </h3>
                    </div>

                    {item.isDraft ? (
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-theme-warning-surface text-theme-warning-text border border-theme-yellow/30 font-semibold shrink-0">
                        Draft
                      </span>
                    ) : (
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-theme-green-surface text-theme-green-text border border-theme-green/30 font-semibold shrink-0">
                        Saved
                      </span>
                    )}
                  </div>

                  {item.notes && (
                    <p className="text-xs text-theme-text-muted line-clamp-2 leading-relaxed">
                      {item.notes}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-theme-text-muted">
                    {item.assistantMessages?.length > 0 && (
                      <span className="inline-flex items-center gap-1 bg-theme-surface-alt px-2 py-0.5 rounded border border-theme-border">
                        <Bot className="w-3 h-3 text-theme-blue" />
                        {item.assistantMessages.length} Q&amp;As
                      </span>
                    )}
                    {item.debuggingState && (
                      <span className="inline-flex items-center gap-1 bg-theme-surface-alt px-2 py-0.5 rounded border border-theme-border">
                        <Bug className="w-3 h-3 text-theme-danger-text" />
                        Bug Trace
                      </span>
                    )}
                    {item.pinnedFiles?.length > 0 && (
                      <span className="inline-flex items-center gap-1 bg-theme-surface-alt px-2 py-0.5 rounded border border-theme-border">
                        <FileCode className="w-3 h-3 text-theme-text-subtle" />
                        {item.pinnedFiles.length} Files
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 mt-3 border-t border-theme-border flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] font-mono text-theme-text-subtle">
                    {new Date(item.updatedAt || item.createdAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric"
                    })}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewSnapshot(item)}
                      aria-label={`Preview ${item.title}`}
                      className="p-1.5 rounded hover:bg-theme-surface-alt text-theme-text-muted hover:text-theme-text transition-colors cursor-pointer"
                      title="Quick Preview"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyMarkdown(item)}
                      aria-label={`Copy ${item.title} as Markdown`}
                      className="p-1.5 rounded hover:bg-theme-surface-alt text-theme-text-muted hover:text-theme-text transition-colors cursor-pointer"
                      title="Copy Markdown"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-theme-green" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(item.id)}
                          className="px-2 py-1 rounded bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text text-[11px] font-mono font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isDeleting ? "..." : "Confirm"}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded border border-theme-border text-theme-text-muted text-[11px] font-mono cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 rounded hover:bg-theme-danger-surface text-theme-text-muted hover:text-theme-danger-text transition-colors cursor-pointer"
                        title="Delete Draft"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleResume(item.id)}
                      className="text-xs ml-1"
                    >
                      Resume &rarr;
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* PREVIEW MODAL / DRAWER */}
      {previewSnapshot && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wp-preview-title"
          onClick={() => setPreviewSnapshot(null)}
        >
          <div
            className="w-full max-w-2xl bg-theme-surface border border-theme-border rounded-2xl shadow-card overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-theme-border flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 id="wp-preview-title" className="font-bold text-sm text-theme-text truncate">
                    {previewSnapshot.title}
                  </h3>
                  {previewSnapshot.isDraft ? (
                    <Badge variant="warning" size="sm">Draft</Badge>
                  ) : (
                    <Badge variant="success" size="sm">Saved</Badge>
                  )}
                </div>
                <span className="text-xs font-mono text-theme-text-muted">{previewSnapshot.repoFullName}</span>
              </div>
              <button
                type="button"
                aria-label="Close preview modal"
                onClick={() => setPreviewSnapshot(null)}
                className="p-1.5 rounded-lg text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 text-xs font-mono">
              {previewSnapshot.notes && (
                <div className="space-y-1">
                  <span className="text-theme-text-muted uppercase text-[10px] font-semibold">Notes &amp; Hypotheses</span>
                  <pre className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border font-sans text-xs text-theme-text whitespace-pre-wrap">
                    {previewSnapshot.notes}
                  </pre>
                </div>
              )}

              {previewSnapshot.assistantMessages?.length > 0 && (
                <div className="space-y-2">
                  <span className="text-theme-text-muted uppercase text-[10px] font-semibold">
                    Saved Assistant Q&amp;As ({previewSnapshot.assistantMessages.length})
                  </span>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {previewSnapshot.assistantMessages.map((msg, idx) => (
                      <div key={idx} className="p-2.5 rounded bg-theme-surface-alt border border-theme-border">
                        <span className="font-semibold text-theme-blue-text block mb-1">
                          {msg.role === "user" ? "Q:" : "A:"}
                        </span>
                        <p className="font-sans text-theme-text leading-relaxed">{msg.content}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {previewSnapshot.debuggingState?.candidateDiff && (
                <div className="space-y-1">
                  <span className="text-theme-text-muted uppercase text-[10px] font-semibold">Candidate Diff</span>
                  <pre className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] text-theme-text overflow-x-auto">
                    {previewSnapshot.debuggingState.candidateDiff}
                  </pre>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-theme-border flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-theme-text-muted font-mono">
                Revision: {previewSnapshot.commitSha.slice(0, 7)}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => handleCopyMarkdown(previewSnapshot)}>
                  {copiedId === previewSnapshot.id ? "Copied!" : "Copy Markdown"}
                </Button>
                <Button variant="primary" size="sm" onClick={() => void handleResume(previewSnapshot.id)}>
                  Resume Draft &rarr;
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE NEW DRAFT MODAL */}
      {isDraftModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wp-draft-modal-title"
          onClick={() => setIsDraftModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-theme-surface border border-theme-border rounded-2xl shadow-card overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={(e) => void handleCreateDraft(e)}>
              <div className="p-4 border-b border-theme-border flex items-center justify-between">
                <h3 id="wp-draft-modal-title" className="font-bold text-sm text-theme-text">
                  Save Workplace Draft
                </h3>
                <button
                  type="button"
                  aria-label="Close save draft modal"
                  onClick={() => setIsDraftModalOpen(false)}
                  className="p-1 rounded text-theme-text-muted hover:text-theme-text cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3 text-xs">
                {!currentRepo && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-theme-warning-surface border border-theme-yellow/30 text-theme-warning-text space-y-2"
                  >
                    <p className="font-medium">
                      No active repository is loaded. Connect a GitHub repository or local folder first to link and save this draft.
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setIsDraftModalOpen(false);
                        setIsImportModalOpen(true);
                      }}
                    >
                      Connect Repository
                    </Button>
                  </div>
                )}

                {draftError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text"
                  >
                    {draftError}
                  </div>
                )}

                <div>
                  <label htmlFor="wp-draft-title" className="block font-medium text-theme-text mb-1">
                    Draft Title
                  </label>
                  <input
                    id="wp-draft-title"
                    type="text"
                    required
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="e.g. Auth Token Leak Investigation"
                    className="w-full px-3 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text font-mono text-base sm:text-xs focus:outline-none focus:border-theme-blue"
                  />
                </div>

                <div>
                  <label htmlFor="wp-draft-type" className="block font-medium text-theme-text mb-1">
                    Draft Type
                  </label>
                  <select
                    id="wp-draft-type"
                    value={draftType}
                    onChange={(e) =>
                      setDraftType(e.target.value as "investigation" | "assistant" | "patch" | "general")
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text font-mono text-xs focus:outline-none focus:border-theme-blue"
                  >
                    <option value="general">General Notes</option>
                    <option value="investigation">Bug Investigation</option>
                    <option value="assistant">Assistant Q&amp;A</option>
                    <option value="patch">Patch Draft</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="wp-draft-notes" className="block font-medium text-theme-text mb-1">
                    Notes &amp; Observations
                  </label>
                  <textarea
                    id="wp-draft-notes"
                    rows={4}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="Document your current bug findings, ideas, or to-dos..."
                    className="w-full px-3 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text font-mono text-base sm:text-xs focus:outline-none focus:border-theme-blue"
                  />
                </div>

                <div>
                  <label htmlFor="wp-draft-tags" className="block font-medium text-theme-text mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    id="wp-draft-tags"
                    type="text"
                    value={draftTags}
                    onChange={(e) => setDraftTags(e.target.value)}
                    placeholder="auth, bugfix, security"
                    className="w-full px-3 py-1.5 rounded-lg bg-theme-surface-alt border border-theme-border text-theme-text font-mono text-base sm:text-xs focus:outline-none focus:border-theme-blue"
                  />
                </div>

                {currentRepo && (
                  <p className="text-[11px] text-theme-text-muted">
                    Linking with active repository: <strong>{currentRepo.fullName}</strong>
                  </p>
                )}
              </div>

              <div className="p-4 border-t border-theme-border flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsDraftModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={savingDraft || !currentRepo}>
                  {savingDraft ? "Saving..." : "Save Draft"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
