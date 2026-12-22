"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { X, Info } from "lucide-react";
import {
  WorkspaceSnapshot,
  AssistantMessageSnapshot,
  DebuggingStateSnapshot,
  getAllSnapshots,
  saveSnapshot as persistSnapshot,
  deleteSnapshot as removeSnapshot,
  exportSnapshotAsMarkdown
} from "@/lib/workspaceStore";
import {
  loadAssistantHistory,
  saveAssistantHistory,
  type StoredAssistantMessage
} from "@/lib/assistantHistory";
import { downloadTextFile } from "@/lib/download";
import { useRepository } from "./RepositoryContext";

export interface SaveCurrentSessionParams {
  title: string;
  tags?: string[];
  notes?: string;
  activeFile?: string;
  activeLine?: number;
  pinnedFiles?: string[];
  isDraft?: boolean;
  draftType?: WorkspaceSnapshot["draftType"] | "analysis" | "patch" | "architecture" | "note";
  userEmail?: string;
}

type PersistedDebuggingState = DebuggingStateSnapshot & {
  hypotheses?: unknown[];
  suggestedTests?: string[];
  reproducibleReport?: string;
  candidateFilePath?: string;
  candidateRationale?: string;
  parsedTraceMeta?: {
    errorType?: string;
    errorMessage?: string;
    chainedExceptions?: unknown[];
  };
};

interface WorkspaceContextType {
  snapshots: WorkspaceSnapshot[];
  loading: boolean;
  resumeNotice: string | null;
  clearResumeNotice: () => void;
  refreshSnapshots: () => Promise<void>;
  saveCurrentSession: (params: SaveCurrentSessionParams) => Promise<WorkspaceSnapshot | null>;
  resumeSnapshot: (id: string) => Promise<string>;
  deleteSnapshot: (id: string) => Promise<void>;
  downloadSnapshotMarkdown: (id: string) => void;
  downloadSnapshotJson: (id: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

function normalizeDraftType(
  raw?: SaveCurrentSessionParams["draftType"]
): WorkspaceSnapshot["draftType"] {
  switch (raw) {
    case "analysis":
      return "investigation";
    case "patch":
      return "patch";
    case "architecture":
    case "note":
      return "general";
    case "investigation":
    case "assistant":
    case "general":
      return raw;
    default:
      return undefined;
  }
}

function toSnapshotMessages(messages: StoredAssistantMessage[]): AssistantMessageSnapshot[] {
  return messages.map((msg) => ({
    ...msg,
    id: msg.id,
    role: msg.role,
    content: msg.content,
    timestamp: new Date(msg.timestamp || Date.now()).toISOString(),
    citations: msg.citations?.map((c) => ({
      file: c.filePath,
      startLine: c.startLine,
      endLine: c.endLine
    }))
  }));
}

function toStoredMessages(messages: AssistantMessageSnapshot[]): StoredAssistantMessage[] {
  return messages.map((msg) => {
    const rawTs = msg.timestamp as unknown;
    const numericTs =
      typeof rawTs === "number" && Number.isFinite(rawTs)
        ? rawTs
        : Date.parse(String(rawTs)) || Date.now();
    return {
      ...msg,
      id: msg.id,
      role: msg.role,
      content: msg.content,
      timestamp: numericTs,
      citations: msg.citations?.map((c) => ({
        filePath: c.file || (c as unknown as { filePath?: string }).filePath || "",
        startLine: c.startLine,
        endLine: c.endLine
      }))
    };
  });
}

function sanitizeFilenameSegment(segment: string): string {
  return (segment || "workspace").replace(/[^a-zA-Z0-9._-]/g, "_");
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const router = useRouter();
  const { currentRepo, saveRecentRepo, activeInvestigation, setActiveInvestigation } = useRepository();
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const clearResumeNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setResumeNotice(null);
  }, []);

  const showResumeNotice = useCallback((message: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setResumeNotice(message);
    if (typeof window !== "undefined") {
      noticeTimerRef.current = window.setTimeout(() => {
        setResumeNotice(null);
        noticeTimerRef.current = null;
      }, 6500);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const refreshSnapshots = useCallback(async () => {
    try {
      const items = await getAllSnapshots();
      setSnapshots(items);
    } catch (err) {
      console.warn("Could not load snapshots:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSnapshots();
  }, [refreshSnapshots]);

  const saveCurrentSession = async ({
    title,
    tags = [],
    notes = "",
    activeFile,
    activeLine,
    pinnedFiles = [],
    isDraft,
    draftType,
    userEmail
  }: SaveCurrentSessionParams): Promise<WorkspaceSnapshot | null> => {
    if (!currentRepo) return null;

    const commitSha =
      currentRepo.selectedRevision ||
      (currentRepo as { commitSha?: string }).commitSha ||
      "HEAD";
    const revisionForHistory = commitSha !== "HEAD" ? commitSha : undefined;

    const storedChat = loadAssistantHistory(currentRepo.fullName, revisionForHistory);
    const assistantMessages = toSnapshotMessages(storedChat);

    let debuggingState: PersistedDebuggingState | undefined;
    if (activeInvestigation) {
      const rawTrace = activeInvestigation.parsedTrace;
      const rawFrames: unknown[] = Array.isArray(rawTrace)
        ? rawTrace
        : Array.isArray(rawTrace?.frames)
          ? rawTrace.frames
          : [];

      const parsedFrames = rawFrames
        .map((frame) => {
          if (!frame || typeof frame !== "object") return null;
          const f = frame as Record<string, unknown>;
          return {
            file: String(f.file || f.filePath || ""),
            line: Number(f.line ?? f.lineNumber ?? 0),
            ...(typeof f.method === "string" || typeof f.functionName === "string"
              ? { method: String(f.method || f.functionName) }
              : {}),
            isVendor: Boolean(f.isVendor ?? f.isUserCode === false)
          };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

      const candidateDiff =
        activeInvestigation.candidatePatch?.diff ||
        (typeof (activeInvestigation.candidatePatch as unknown) === "string"
          ? String(activeInvestigation.candidatePatch)
          : undefined);

      debuggingState = {
        stackTrace: activeInvestigation.stackTrace || "",
        parsedFrames,
        selectedHypothesisId: activeInvestigation.hypotheses?.[0]?.id,
        candidateDiff,
        hypotheses: Array.isArray(activeInvestigation.hypotheses)
          ? activeInvestigation.hypotheses
          : [],
        suggestedTests: Array.isArray(activeInvestigation.suggestedTests)
          ? activeInvestigation.suggestedTests
          : [],
        reproducibleReport: activeInvestigation.reproducibleReport || "",
        candidateFilePath: activeInvestigation.candidatePatch?.filePath || undefined,
        candidateRationale: activeInvestigation.candidatePatch?.rationale || undefined,
        parsedTraceMeta:
          rawTrace && !Array.isArray(rawTrace) && typeof rawTrace === "object"
            ? {
                errorType: rawTrace.errorType,
                errorMessage: rawTrace.errorMessage,
                chainedExceptions: Array.isArray(rawTrace.chainedExceptions)
                  ? rawTrace.chainedExceptions
                  : undefined
              }
            : undefined
      };
    }

    const now = new Date().toISOString();
    const newSnapshot: WorkspaceSnapshot = {
      id: "ws_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7),
      title: title.trim() || `${currentRepo.fullName} Investigation`,
      repoFullName: currentRepo.fullName,
      owner: currentRepo.owner,
      repo: currentRepo.repo,
      commitSha,
      defaultBranch: currentRepo.defaultBranch || "main",
      isLocal: currentRepo.isLocal || false,
      ...(typeof isDraft === "boolean" ? { isDraft } : {}),
      ...(draftType ? { draftType: normalizeDraftType(draftType) } : {}),
      ...(userEmail ? { userEmail } : {}),
      createdAt: now,
      updatedAt: now,
      tags: tags.map((t) => t.trim().replace(/^#/, "")).filter(Boolean),
      notes: notes.trim(),
      pinnedFiles:
        activeFile && !pinnedFiles.includes(activeFile) ? [activeFile, ...pinnedFiles] : pinnedFiles,
      activeFile,
      activeLine,
      assistantMessages,
      debuggingState
    };

    await persistSnapshot(newSnapshot);
    await refreshSnapshots();
    return newSnapshot;
  };

  const resumeSnapshot = async (id: string): Promise<string> => {
    const target = snapshots.find((s) => s.id === id);
    if (!target) throw new Error("Workspace snapshot not found");

    const repoRef = {
      owner: target.owner,
      repo: target.repo,
      fullName: target.repoFullName,
      url: target.isLocal
        ? `local://${target.repoFullName}`
        : `https://github.com/${target.repoFullName}`,
      defaultBranch: target.defaultBranch,
      selectedRevision: target.commitSha,
      isLocal: target.isLocal || false
    };

    // saveRecentRepo clears stale tree and active investigation when repo/SHA changes
    saveRecentRepo(repoRef);

    // Restore assistant history using revision-scoped helper
    if (target.assistantMessages && target.assistantMessages.length > 0) {
      const revisionForHistory =
        target.commitSha && target.commitSha !== "HEAD" ? target.commitSha : undefined;
      saveAssistantHistory(
        target.repoFullName,
        toStoredMessages(target.assistantMessages),
        revisionForHistory
      );
    }

    // Restore full debugging investigation state AFTER saveRecentRepo
    if (target.debuggingState) {
      const dbg = target.debuggingState as PersistedDebuggingState;
      const rawFrames: unknown[] = Array.isArray(dbg.parsedFrames)
        ? dbg.parsedFrames
        : Array.isArray((dbg.parsedFrames as unknown as { frames?: unknown[] })?.frames)
          ? (dbg.parsedFrames as unknown as { frames: unknown[] }).frames
          : [];

      const restoredTrace = {
        frames: rawFrames.map((frame) => {
          const f = (frame || {}) as Record<string, unknown>;
          const filePath = String(f.filePath || f.file || "");
          const lineNumber = Number(f.lineNumber ?? f.line ?? 0);
          return {
            ...f,
            file: filePath,
            filePath,
            line: lineNumber,
            lineNumber,
            isUserCode: typeof f.isUserCode === "boolean" ? f.isUserCode : !Boolean(f.isVendor)
          };
        }),
        ...(dbg.parsedTraceMeta || {})
      };

      const candidateFilePath = dbg.candidateFilePath || target.activeFile || "";

      setActiveInvestigation({
        id: target.id,
        repoKey: target.repoFullName,
        commitSha: target.commitSha,
        title: target.title,
        description: target.notes || "",
        stackTrace: dbg.stackTrace || "",
        parsedTrace: restoredTrace,
        hypotheses: Array.isArray(dbg.hypotheses) ? dbg.hypotheses : [],
        candidatePatch: dbg.candidateDiff
          ? {
              filePath: candidateFilePath,
              diff: dbg.candidateDiff,
              rationale: dbg.candidateRationale || "Restored from workspace snapshot"
            }
          : undefined,
        suggestedTests: Array.isArray(dbg.suggestedTests) ? dbg.suggestedTests : [],
        reproducibleReport: dbg.reproducibleReport || "",
        createdAt: target.createdAt
      });
    }

    // Local snapshots cannot be loaded from GitHub URLs — route cleanly with a helpful notice
    if (target.isLocal) {
      showResumeNotice(
        `Restored local snapshot "${target.title}". If its folder is not cached in this browser, re-open it from Import Repository.`
      );
      router.push("/explore");
      return "/explore";
    }

    const params = new URLSearchParams({
      owner: target.owner,
      repo: target.repo
    });
    if (target.commitSha && target.commitSha !== "HEAD") {
      params.set("sha", target.commitSha);
    }
    if (target.activeFile) {
      params.set("file", target.activeFile);
      if (target.activeLine) {
        params.set("line", String(target.activeLine));
      }
    }

    const url = `/explore?${params.toString()}`;
    router.push(url);
    return url;
  };

  const deleteSnapshot = async (id: string): Promise<void> => {
    await removeSnapshot(id);
    await refreshSnapshots();
  };

  const downloadSnapshotMarkdown = (id: string): void => {
    const target = snapshots.find((s) => s.id === id);
    if (!target) return;
    const md = exportSnapshotAsMarkdown(target);
    const filename = `${sanitizeFilenameSegment(target.repo)}_investigation_${sanitizeFilenameSegment(target.commitSha.slice(0, 7))}.md`;
    downloadTextFile(filename, md, "text/markdown;charset=utf-8");
  };

  const downloadSnapshotJson = (id: string): void => {
    const target = snapshots.find((s) => s.id === id);
    if (!target) return;
    const jsonStr = JSON.stringify(target, null, 2);
    const filename = `${sanitizeFilenameSegment(target.repo)}_snapshot_${sanitizeFilenameSegment(target.commitSha.slice(0, 7))}.json`;
    downloadTextFile(filename, jsonStr, "application/json;charset=utf-8");
  };

  return (
    <WorkspaceContext.Provider
      value={{
        snapshots,
        loading,
        resumeNotice,
        clearResumeNotice,
        refreshSnapshots,
        saveCurrentSession,
        resumeSnapshot,
        deleteSnapshot,
        downloadSnapshotMarkdown,
        downloadSnapshotJson
      }}
    >
      {children}
      {resumeNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-50 flex items-start gap-2.5 p-3.5 rounded-xl bg-theme-surface border border-theme-border shadow-lg text-xs text-theme-text"
        >
          <Info className="w-4 h-4 text-theme-blue shrink-0 mt-0.5" aria-hidden="true" />
          <p className="flex-1 leading-relaxed">{resumeNotice}</p>
          <button
            type="button"
            onClick={clearResumeNotice}
            aria-label="Dismiss notification"
            className="text-theme-text-muted hover:text-theme-text p-1 rounded-md hover:bg-theme-surface-alt transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return context;
};
