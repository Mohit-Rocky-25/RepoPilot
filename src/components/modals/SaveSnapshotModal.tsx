"use client";

import React, { useState, useEffect, useRef, useId, useCallback } from "react";
import {
  Bookmark,
  X,
  Check,
  Tag,
  FileText,
  GitCommit,
  GitBranch,
  Bot,
  Bug,
  AlertCircle
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { useWorkspace } from "@/context/WorkspaceContext";
import { useAuth } from "@/context/AuthContext";
import { loadAssistantHistory } from "@/lib/assistantHistory";
import { Button } from "@/components/ui/Button";

interface SaveSnapshotModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeFile?: string;
  activeLine?: number;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const SaveSnapshotModal: React.FC<SaveSnapshotModalProps> = ({
  isOpen,
  onClose,
  activeFile,
  activeLine
}) => {
  const { currentRepo, activeInvestigation } = useRepository();
  const { saveCurrentSession } = useWorkspace();
  const { user } = useAuth();

  const modalTitleId = useId();
  const titleInputId = useId();
  const tagsInputId = useId();
  const notesInputId = useId();
  const draftCheckboxId = useId();

  const [title, setTitle] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [notes, setNotes] = useState("");
  const [isDraft, setIsDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [assistantMessageCount, setAssistantMessageCount] = useState(0);

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const savingRef = useRef(saving);
  savingRef.current = saving;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    if (savingRef.current) return;
    clearCloseTimer();
    onClose();
  }, [clearCloseTimer, onClose]);

  const commitSha =
    currentRepo?.selectedRevision ||
    (currentRepo as { commitSha?: string } | null)?.commitSha ||
    "HEAD";

  useEffect(() => {
    clearCloseTimer();
    if (isOpen && currentRepo) {
      setTitle(
        activeFile
          ? `Analysis of ${activeFile.split("/").pop()} in ${currentRepo.repo}`
          : `${currentRepo.fullName} Investigation`
      );
      setTagsInput("");
      setNotes("");
      setIsDraft(false);
      setSavedSuccess(false);
      setSaveError(null);

      const revisionForHistory = commitSha !== "HEAD" ? commitSha : undefined;
      const history = loadAssistantHistory(currentRepo.fullName, revisionForHistory);
      setAssistantMessageCount(history.length);
    }
    return () => {
      clearCloseTimer();
    };
  }, [isOpen, currentRepo, activeFile, commitSha, clearCloseTimer]);

  // Escape key guard, focus trap, focus restoration, and body scroll lock
  useEffect(() => {
    if (!isOpen) {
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
      titleInputRef.current?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!savingRef.current) {
          e.preventDefault();
          handleClose();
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
  }, [isOpen, handleClose]);

  if (!isOpen || !currentRepo) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;

    setSaveError(null);
    setSaving(true);
    try {
      const tags = tagsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const saved = await saveCurrentSession({
        title: title.trim(),
        tags,
        notes: notes.trim(),
        activeFile,
        activeLine,
        isDraft,
        draftType: activeInvestigation ? "analysis" : "note",
        userEmail: user?.email || undefined
      });

      if (!saved) {
        throw new Error("Unable to save snapshot because no active repository is loaded.");
      }

      setSavedSuccess(true);
      clearCloseTimer();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setSavedSuccess(false);
        onClose();
      }, 1000);
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error && err.message
          ? err.message
          : "Failed to save workspace snapshot to browser storage. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby={modalTitleId}
    >
      <div
        className="fixed inset-0"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        ref={dialogRef}
        className="relative w-full sm:max-w-lg bg-theme-surface border border-theme-border rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden z-10 flex flex-col max-h-[90dvh] pb-safe sm:pb-0"
      >
        {/* Mobile Drag Handle */}
        <div className="sm:hidden flex items-center justify-center pt-3 pb-1" aria-hidden="true">
          <div className="w-12 h-1.5 rounded-full bg-theme-border-subtle" />
        </div>

        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-theme-border flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue shrink-0">
              <Bookmark className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={modalTitleId} className="text-sm font-semibold text-theme-text font-mono">
                Save Workspace Snapshot
              </h2>
              <p className="text-[11px] text-theme-text-muted">
                Persist your investigation notes and context locally in this browser.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            className="w-8 h-8 rounded-lg hover:bg-theme-surface-alt text-theme-text-muted hover:text-theme-text flex items-center justify-center transition-colors min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Repository Coordinates Pill */}
          <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono flex items-center justify-between gap-2">
            <div className="truncate flex items-center gap-2 min-w-0">
              <span className="font-semibold text-theme-text truncate">{currentRepo.fullName}</span>
              <span className="text-theme-text-subtle">&middot;</span>
              <span className="text-theme-blue flex items-center gap-1 shrink-0">
                <GitBranch className="w-3 h-3" aria-hidden="true" />
                {currentRepo.defaultBranch || "main"}
              </span>
            </div>
            <span className="text-theme-text-muted flex items-center gap-1 shrink-0 text-[11px]">
              <GitCommit className="w-3 h-3 text-theme-text-subtle" aria-hidden="true" />
              {commitSha.slice(0, 7)}
            </span>
          </div>

          {saveError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs font-mono"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="leading-relaxed">{saveError}</div>
            </div>
          )}

          {/* Title Field */}
          <div className="space-y-1.5">
            <label htmlFor={titleInputId} className="text-xs font-mono font-medium text-theme-text block">
              Workspace Title <span className="text-theme-danger-text">*</span>
            </label>
            <input
              ref={titleInputRef}
              id={titleInputId}
              type="text"
              required
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setSaveError(null);
              }}
              placeholder="E.g. Auth Token Expiry Investigation"
              className="w-full px-3 py-2 text-base sm:text-xs font-mono rounded-lg bg-theme-surface border border-theme-border text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-blue min-h-[44px] sm:min-h-0"
            />
          </div>

          {/* Tags Field */}
          <div className="space-y-1.5">
            <label htmlFor={tagsInputId} className="text-xs font-mono font-medium text-theme-text flex items-center gap-1">
              <Tag className="w-3 h-3 text-theme-text-muted" aria-hidden="true" />
              <span>Tags (comma-separated)</span>
            </label>
            <input
              id={tagsInputId}
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="auth, bug-fix, critical, memory"
              className="w-full px-3 py-2 text-base sm:text-xs font-mono rounded-lg bg-theme-surface border border-theme-border text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-blue min-h-[44px] sm:min-h-0"
            />
          </div>

          {/* Developer Notes Scratchpad */}
          <div className="space-y-1.5">
            <label htmlFor={notesInputId} className="text-xs font-mono font-medium text-theme-text flex items-center gap-1">
              <FileText className="w-3 h-3 text-theme-text-muted" aria-hidden="true" />
              <span>Investigation Notes &amp; Hypotheses</span>
            </label>
            <textarea
              id={notesInputId}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Record findings, suspected root cause, or reproduction steps to review when you return..."
              className="w-full px-3 py-2 text-base sm:text-xs font-sans rounded-lg bg-theme-surface border border-theme-border text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-blue resize-none"
            />
          </div>

          {/* Draft Toggle */}
          <label
            htmlFor={draftCheckboxId}
            className="flex items-start gap-2.5 p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border cursor-pointer hover:border-theme-border-hover transition-colors"
          >
            <input
              id={draftCheckboxId}
              type="checkbox"
              checked={isDraft}
              onChange={(e) => setIsDraft(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-theme-border accent-theme-blue shrink-0"
            />
            <span className="text-xs text-theme-text leading-snug">
              <span className="font-semibold block">Save as work-in-progress draft</span>
              <span className="text-[11px] text-theme-text-muted">
                Appears under Drafts in My Workplace for quick follow-up.
              </span>
            </span>
          </label>

          {/* What Context Will Be Saved */}
          <div className="p-3 rounded-xl bg-theme-surface-alt/50 border border-theme-border space-y-1.5 text-[11px] font-mono text-theme-text-muted">
            <span className="font-semibold text-theme-text block uppercase tracking-wider text-[10px]">
              Snapshot Inclusions:
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-theme-green shrink-0" aria-hidden="true" />
                <span>Pinned Commit SHA ({commitSha.slice(0, 7)})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-theme-green shrink-0" aria-hidden="true" />
                <span>{activeFile ? "Active Code File" : "Repository Root"}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {assistantMessageCount > 0 ? (
                  <Check className="w-3.5 h-3.5 text-theme-green shrink-0" aria-hidden="true" />
                ) : (
                  <Bot className="w-3.5 h-3.5 text-theme-text-subtle shrink-0" aria-hidden="true" />
                )}
                <span className={assistantMessageCount > 0 ? "text-theme-text" : "text-theme-text-subtle"}>
                  {assistantMessageCount > 0
                    ? `Assistant Q&A (${assistantMessageCount} ${assistantMessageCount === 1 ? "message" : "messages"})`
                    : "Assistant Q&A (0 messages)"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {activeInvestigation ? (
                  <Check className="w-3.5 h-3.5 text-theme-green shrink-0" aria-hidden="true" />
                ) : (
                  <Bug className="w-3.5 h-3.5 text-theme-text-subtle shrink-0" aria-hidden="true" />
                )}
                <span className={activeInvestigation ? "text-theme-text" : "text-theme-text-subtle"}>
                  {activeInvestigation?.candidatePatch
                    ? "Candidate Diff & Investigation"
                    : activeInvestigation
                      ? "Active Investigation State"
                      : "No Active Investigation"}
                </span>
              </div>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-theme-border">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={handleClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={saving}
              disabled={!title.trim() || savedSuccess}
              icon={
                savedSuccess ? (
                  <Check className="w-4 h-4 text-white" aria-hidden="true" />
                ) : (
                  <Bookmark className="w-4 h-4" aria-hidden="true" />
                )
              }
            >
              {savedSuccess ? "Saved to Workspaces!" : isDraft ? "Save Draft" : "Save Snapshot"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
