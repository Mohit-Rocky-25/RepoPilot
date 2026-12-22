"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bookmark, Bug, Layers, Search, Terminal } from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { copyTextToClipboard } from "@/lib/clipboard";
import { SaveSnapshotModal } from "@/components/modals/SaveSnapshotModal";
import { clientFetch } from "@/lib/api";
import type { RepositoryFile, RepositoryReference } from "@repopilot/core";
import {
  extractTracebackFromMarkdown,
  getLastPythonEngineError,
  GitHubTriageRateLimitError,
  investigateIssue,
  parseGitHubOwnerRepo,
  probePythonEngineHealth,
  traceWithPythonEngine,
  triageIssues,
  type IssueInvestigationReport,
  type IssueTriageItem,
  type LinkedPRSummary,
  type PythonEngineMappedFrame,
  type ReviewCommentInsight
} from "@/lib/engineClient";
import {
  buildQueryCaseId,
  buildSampleTraces,
  loadDebugCases,
  mapFramesAgainstInMemoryFiles,
  removeDebugCase,
  saveDebugCase,
  type BugQueryHit,
  type DebugCaseItem,
  type DebugCaseStatus
} from "@/lib/debugWorkbench";
import {
  IssueTriageView,
  type IssueStateFilter,
  type TriageFilter
} from "@/components/debugging/IssueTriageView";
import {
  TraceInvestigatorView,
  type DebugAnalysisPayload
} from "@/components/debugging/TraceInvestigatorView";
import { BugQuerySolverView } from "@/components/debugging/BugQuerySolverView";
import { CaseQueueView } from "@/components/debugging/CaseQueueView";

type DebuggingTab = "triage" | "manual" | "query" | "cases";

const MAX_ANALYZE_REQUEST_BYTES = 195_000;
const MAX_SNIPPET_FILES = 6;
const FULL_FILE_INLINE_THRESHOLD = 28_000;
const MAX_SINGLE_SNIPPET_CHARS = 96_000;
const MAX_CANDIDATE_PATHS = 300;

const SAMPLE_SWR_REPO: RepositoryReference = {
  owner: "vercel",
  repo: "swr",
  fullName: "vercel/swr",
  url: "https://github.com/vercel/swr",
  defaultBranch: "main",
  selectedRevision: "main",
  visibility: "public",
  isLocal: false
};

const CRITICAL_KEYWORDS = [
  "crash",
  "security",
  "regression",
  "memory leak",
  "deadlock",
  "exception",
  "traceback",
  "p0",
  "p1",
  "high priority"
];
const MEDIUM_KEYWORDS = ["bug", "defect", "broken", "error", "fix"];
const BEGINNER_LABELS = new Set([
  "good first issue",
  "good-first-issue",
  "beginner",
  "easy",
  "first-timers-only",
  "documentation",
  "typo",
  "tests"
]);
const ADVANCED_KEYWORDS = [
  "architecture",
  "concurrency",
  "performance",
  "compiler",
  "breaking change",
  "rfc"
];

const TEST_CONFIG_FILES = [
  "vitest.config.ts",
  "vitest.config.js",
  "jest.config.ts",
  "jest.config.js",
  "pytest.ini",
  "conftest.py",
  "cargo.toml",
  "go.mod",
  "package.json"
];

function isRealLocalOsPath(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^(local|https?|blob|file|data):\/\//i.test(trimmed)) return false;
  return /^[a-zA-Z]:[\\/]/.test(trimmed) || /^\\\\/.test(trimmed) || /^\/(?!\/)/.test(trimmed);
}

function classifyRawIssue(
  labels: string[],
  title: string,
  body: string
): Pick<IssueTriageItem, "severity" | "difficulty" | "has_traceback"> {
  const combined = [...labels, title, body].join(" ").toLowerCase();
  const labelTitle = [...labels, title].join(" ").toLowerCase();

  let severity: IssueTriageItem["severity"] = "low";
  if (CRITICAL_KEYWORDS.some((kw) => combined.includes(kw))) {
    severity = "critical";
  } else if (MEDIUM_KEYWORDS.some((kw) => labelTitle.includes(kw))) {
    severity = "medium";
  }

  let difficulty: IssueTriageItem["difficulty"] = "intermediate";
  const lowerLabels = labels.map((l) => l.trim().toLowerCase());
  const fileRefs = new Set(
    body.match(/\b(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:py|ts|tsx|js|jsx|go|rs|java)\b/g) || []
  );
  if (lowerLabels.some((l) => BEGINNER_LABELS.has(l))) {
    difficulty = "beginner";
  } else if (ADVANCED_KEYWORDS.some((kw) => combined.includes(kw)) || fileRefs.size > 4) {
    difficulty = "advanced";
  }

  return {
    severity,
    difficulty,
    has_traceback: extractTracebackFromMarkdown(body) !== null
  };
}

function mapRawIssueList(rawItems: unknown): IssueTriageItem[] {
  if (!Array.isArray(rawItems)) return [];
  const items: IssueTriageItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object" || "pull_request" in (raw as Record<string, unknown>)) {
      continue;
    }
    const r = raw as Record<string, unknown>;
    const labels: string[] = Array.isArray(r.labels)
      ? r.labels
          .map((l) => (typeof l === "string" ? l : (l as { name?: unknown })?.name))
          .filter((l): l is string => typeof l === "string" && l.length > 0)
      : [];
    const title = String(r.title || "");
    const body = String(r.body || "");
    const meta = classifyRawIssue(labels, title, body);
    items.push({
      number: Number(r.number),
      title,
      html_url: String(r.html_url || ""),
      state: String(r.state || "open"),
      labels,
      created_at: String(r.created_at || ""),
      updated_at: String(r.updated_at || ""),
      comments_count: Number(r.comments || 0),
      ...meta,
      claimability: "unclaimed",
      body_preview: body.replace(/\s+/g, " ").trim().slice(0, 220)
    });
  }
  return items;
}

function isTestFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.includes(".test.") ||
    lower.includes(".spec.") ||
    lower.includes("_test.") ||
    lower.includes("/test_") ||
    lower.startsWith("test_") ||
    lower.includes("/__tests__/")
  );
}

function extractTraceHints(
  stackTrace: string,
  pyFrames?: PythonEngineMappedFrame[] | null
): {
  basenames: Set<string>;
  stems: Set<string>;
  lineHintsByToken: Map<string, number[]>;
  pyPaths: Set<string>;
} {
  const basenames = new Set<string>();
  const stems = new Set<string>();
  const lineHintsByToken = new Map<string, number[]>();
  const pyPaths = new Set<string>();

  const pushHint = (token: string, line?: number) => {
    const clean = token.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    const base = clean.split("/").pop() || "";
    if (base.length >= 3) {
      basenames.add(base);
      const stem = base.replace(/\.[^.]+$/, "");
      if (stem.length >= 3 && stem !== "index") {
        stems.add(stem);
      }
      if (line && line > 0) {
        const existing = lineHintsByToken.get(base) || [];
        if (!existing.includes(line)) existing.push(line);
        lineHintsByToken.set(base, existing);
      }
    }
    if (clean && line && line > 0) {
      const existingFull = lineHintsByToken.get(clean) || [];
      if (!existingFull.includes(line)) existingFull.push(line);
      lineHintsByToken.set(clean, existingFull);
    }
  };

  if (pyFrames) {
    for (const f of pyFrames) {
      const norm = f.file_path.replace(/\\/g, "/").replace(/^\/+/, "");
      if (norm) {
        pyPaths.add(norm.toLowerCase());
        pushHint(norm, f.crash_line);
      }
    }
  }

  const lines = stackTrace.split(/\r?\n/);
  const pathLineRegex =
    /([a-zA-Z0-9_./\\-]+\.(?:[jt]sx?|mjs|cjs|py|go|rs|java|kt|cs|rb|php))(?::(\d+)|\("?(\d+)|\s+line\s+(\d+)|\((\d+),\d+\))?/gi;

  for (const line of lines) {
    let match: RegExpExecArray | null;
    pathLineRegex.lastIndex = 0;
    while ((match = pathLineRegex.exec(line)) !== null) {
      const fileToken = match[1];
      const rawLine = match[2] || match[3] || match[4] || match[5];
      const parsedLine = rawLine ? Number.parseInt(rawLine, 10) : undefined;
      pushHint(fileToken, parsedLine && Number.isFinite(parsedLine) ? parsedLine : undefined);
    }
    const pyLineMatch = /File\s+"([^"]+)",\s+line\s+(\d+)/i.exec(line);
    if (pyLineMatch) {
      const parsedLine = Number.parseInt(pyLineMatch[2], 10);
      pushHint(pyLineMatch[1], Number.isFinite(parsedLine) ? parsedLine : undefined);
    }
  }

  return { basenames, stems, lineHintsByToken, pyPaths };
}

/**
 * Builds a focused ±80-line window while preserving exact 1-based line numbers
 * via empty leading/gap lines so HypothesisEngine and DiffValidator line indices never drift.
 */
function buildLineAlignedWindow(
  content: string,
  targetLines: number[],
  radius = 80
): string | null {
  if (!content) return null;
  if (content.length <= FULL_FILE_INLINE_THRESHOLD) {
    return content;
  }
  const allLines = content.split(/\r?\n/);
  const validTargets = targetLines.filter((n) => Number.isFinite(n) && n > 0);
  const ranges: Array<[number, number]> =
    validTargets.length > 0
      ? validTargets
          .slice(0, 4)
          .map((n) => {
            const clamped = Math.max(1, Math.min(n, allLines.length));
            return [Math.max(1, clamped - radius), Math.min(allLines.length, clamped + radius)] as [
              number,
              number
            ];
          })
      : [[1, Math.min(allLines.length, radius * 2)]];

  const maxEnd = Math.max(...ranges.map((r) => r[1]));
  const keepLine = (lineNum: number) =>
    ranges.some(([start, end]) => lineNum >= start && lineNum <= end);

  const outLines: string[] = [];
  for (let i = 0; i < maxEnd; i++) {
    outLines.push(keepLine(i + 1) ? allLines[i] : "");
  }
  const joined = outLines.join("\n");
  return joined.length <= MAX_SINGLE_SNIPPET_CHARS ? joined : null;
}

function byteLengthUtf8(value: string): number {
  return new TextEncoder().encode(value).length;
}

function buildBudgetedAnalyzePayload(params: {
  targetRepo: RepositoryReference;
  title: string;
  description: string;
  stackTrace: string;
  repoFiles: RepositoryFile[];
  pyFrames?: PythonEngineMappedFrame[] | null;
}): Record<string, unknown> {
  const { targetRepo, title, description, stackTrace, repoFiles, pyFrames } = params;
  const hints = extractTraceHints(stackTrace, pyFrames);
  const lowerTrace = stackTrace.toLowerCase();

  const framePaths: string[] = [];
  const relatedPaths: string[] = [];
  const configPaths: string[] = [];

  for (const file of repoFiles) {
    const norm = file.path.replace(/\\/g, "/");
    const lower = norm.toLowerCase();
    const base = lower.split("/").pop() || "";
    const stem = base.replace(/\.[^.]+$/, "");

    if (hints.pyPaths.has(lower) || hints.basenames.has(base)) {
      framePaths.push(norm);
    } else if (
      isTestFilePath(lower) &&
      Array.from(hints.stems).some((s) => lower.includes(s))
    ) {
      relatedPaths.push(norm);
    } else if (TEST_CONFIG_FILES.includes(base) && configPaths.length < 6) {
      configPaths.push(norm);
    } else if (stem.length >= 4 && lowerTrace.includes(base)) {
      framePaths.push(norm);
    }
  }

  const candidatePathSet = new Set<string>([...framePaths, ...relatedPaths, ...configPaths]);
  const repoFilePaths = Array.from(candidatePathSet).slice(0, MAX_CANDIDATE_PATHS);

  const fileByPath = new Map<string, RepositoryFile>();
  for (const f of repoFiles) {
    fileByPath.set(f.path.replace(/\\/g, "/"), f);
  }

  const snippets: Record<string, string> = {};
  const orderedSnippetCandidates = Array.from(
    new Set([
      ...(pyFrames || []).map((pf) => pf.file_path.replace(/\\/g, "/")),
      ...framePaths
    ])
  );

  for (const candidatePath of orderedSnippetCandidates) {
    if (Object.keys(snippets).length >= MAX_SNIPPET_FILES) break;
    const file = fileByPath.get(candidatePath);
    if (!file || typeof file.content !== "string" || file.content.length === 0) continue;

    const lowerPath = candidatePath.toLowerCase();
    const lowerBase = lowerPath.split("/").pop() || "";
    const lineHints = [
      ...(hints.lineHintsByToken.get(lowerPath) || []),
      ...(hints.lineHintsByToken.get(lowerBase) || [])
    ];
    const windowed = buildLineAlignedWindow(file.content, lineHints, 80);
    if (windowed) {
      snippets[file.path] = windowed;
    }
  }

  let safeTitle = title.slice(0, 256);
  let safeDesc = description.slice(0, 2000);
  let safeStackTrace = stackTrace;
  let mutablePaths = [...repoFilePaths];
  const snippetEntries = Object.entries(snippets);

  const assemble = () => {
    const snippetObj = Object.fromEntries(snippetEntries);
    return {
      owner: targetRepo.isLocal ? "local" : targetRepo.owner,
      repo: targetRepo.isLocal ? targetRepo.repo || "workspace" : targetRepo.repo,
      sha: targetRepo.isLocal ? "LOCAL" : targetRepo.selectedRevision || targetRepo.defaultBranch || "HEAD",
      isLocal: Boolean(targetRepo.isLocal),
      title: safeTitle,
      description: safeDesc,
      stackTrace: safeStackTrace,
      repoFilePaths: mutablePaths.length > 0 ? mutablePaths : undefined,
      inMemorySnippets: snippetEntries.length > 0 ? snippetObj : undefined
    };
  };

  let payload = assemble();
  while (byteLengthUtf8(JSON.stringify(payload)) > MAX_ANALYZE_REQUEST_BYTES && snippetEntries.length > 0) {
    // Drop the largest snippet first to maximize frame coverage within the 200 KB cap
    let largestIdx = 0;
    for (let i = 1; i < snippetEntries.length; i++) {
      if (snippetEntries[i][1].length > snippetEntries[largestIdx][1].length) {
        largestIdx = i;
      }
    }
    snippetEntries.splice(largestIdx, 1);
    payload = assemble();
  }

  while (byteLengthUtf8(JSON.stringify(payload)) > MAX_ANALYZE_REQUEST_BYTES && mutablePaths.length > 0) {
    mutablePaths = mutablePaths.slice(0, Math.floor(mutablePaths.length / 2));
    payload = assemble();
  }

  if (byteLengthUtf8(JSON.stringify(payload)) > MAX_ANALYZE_REQUEST_BYTES) {
    safeDesc = safeDesc.slice(0, 500);
    safeTitle = safeTitle.slice(0, 128);
    if (safeStackTrace.length > 120_000) {
      safeStackTrace = safeStackTrace.slice(0, 120_000);
    }
    payload = assemble();
  }

  return payload;
}

export default function DebuggingPage() {
  const router = useRouter();
  const { currentRepo, files, setFiles, setIsImportModalOpen, setActiveInvestigation, userIntent } =
    useRepository();

  const [activeMode, setActiveMode] = useState<DebuggingTab>("triage");

  // Automated Issue Triage State
  const [issues, setIssues] = useState<IssueTriageItem[]>([]);
  const [issueState, setIssueState] = useState<IssueStateFilter>("open");
  const [issuePage, setIssuePage] = useState(1);
  const [hasMoreIssues, setHasMoreIssues] = useState(false);
  const [loadingMoreIssues, setLoadingMoreIssues] = useState(false);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [rateLimitHit, setRateLimitHit] = useState(false);
  const [searchRateLimited, setSearchRateLimited] = useState(false);
  const [filter, setFilter] = useState<TriageFilter>("all");
  const [isSampleTriage, setIsSampleTriage] = useState(false);

  // Lazy Issue Investigation Drawer State
  const [selectedIssue, setSelectedIssue] = useState<IssueTriageItem | null>(null);
  const [investigation, setInvestigation] = useState<IssueInvestigationReport | null>(null);
  const [investigating, setInvestigating] = useState(false);
  const [investigationError, setInvestigationError] = useState<string | null>(null);
  const [copiedPrDraft, setCopiedPrDraft] = useState(false);
  const [pythonEngineOnline, setPythonEngineOnline] = useState(false);

  // Stack Trace Investigator State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stackTrace, setStackTrace] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pythonEngineWarning, setPythonEngineWarning] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<DebugAnalysisPayload | null>(null);
  const [analysisTargetRepo, setAnalysisTargetRepo] = useState<RepositoryReference | null>(null);

  // Persisted Bug Case Queue (sessionStorage)
  const [cases, setCases] = useState<DebugCaseItem[]>([]);
  const [caseToast, setCaseToast] = useState<string | null>(null);

  const prevRepoIdentityRef = useRef<string | null>(null);
  const triageReqIdRef = useRef(0);
  const investReqIdRef = useRef(0);
  const analyzeReqIdRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyPrTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyReportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeRepoKey = currentRepo?.fullName || (isSampleTriage ? "vercel/swr" : "workspace");
  const effectiveInvestigatorRepo = analysisTargetRepo || currentRepo;
  const isSampleInvestigatorTarget = Boolean(
    analysisTargetRepo &&
      analysisTargetRepo.fullName === SAMPLE_SWR_REPO.fullName &&
      (!currentRepo || currentRepo.fullName !== SAMPLE_SWR_REPO.fullName)
  );
  const effectiveInvestigatorFiles = useMemo(() => {
    if (!effectiveInvestigatorRepo) return [];
    if (
      currentRepo &&
      effectiveInvestigatorRepo.fullName.toLowerCase() === currentRepo.fullName.toLowerCase()
    ) {
      return files;
    }
    return [];
  }, [currentRepo, effectiveInvestigatorRepo, files]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (copyPrTimerRef.current) clearTimeout(copyPrTimerRef.current);
      if (copyReportTimerRef.current) clearTimeout(copyReportTimerRef.current);
    };
  }, []);

  useEffect(() => {
    probePythonEngineHealth(1000).then(setPythonEngineOnline);
  }, []);

  useEffect(() => {
    setCases(loadDebugCases(currentRepo?.fullName || activeRepoKey));
  }, [currentRepo?.fullName, activeRepoKey]);

  useEffect(() => {
    if (userIntent === "contributor") {
      setFilter("beginner");
    } else if (userIntent === "bug_hunter") {
      setFilter("critical");
    } else {
      setFilter("all");
    }
  }, [userIntent]);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setCaseToast(msg);
    toastTimerRef.current = setTimeout(() => setCaseToast(null), 2400);
  }, []);

  const samplePresets = useMemo(
    () => buildSampleTraces(effectiveInvestigatorRepo?.fullName || "", effectiveInvestigatorFiles),
    [effectiveInvestigatorRepo?.fullName, effectiveInvestigatorFiles]
  );

  const trackedIssueNumbers = useMemo(() => {
    const s = new Set<number>();
    for (const c of cases) {
      if (c.issueNumber) s.add(c.issueNumber);
    }
    return s;
  }, [cases]);

  const trackedQueryCaseIds = useMemo(() => {
    const s = new Set<string>();
    for (const c of cases) {
      if (c.sourceType === "query") s.add(c.id);
    }
    return s;
  }, [cases]);

  const loadTriageBoard = useCallback(
    async (opts?: {
      sample?: boolean;
      forceRefresh?: boolean;
      state?: IssueStateFilter;
      page?: number;
      append?: boolean;
    }) => {
      const useSample = opts?.sample !== undefined ? opts.sample : isSampleTriage;
      const targetState = opts?.state ?? issueState;
      const targetPage = opts?.page ?? 1;
      const append = Boolean(opts?.append);
      const forceRefresh = Boolean(opts?.forceRefresh);

      if (!useSample && (!currentRepo || currentRepo.isLocal)) {
        setIssues([]);
        setHasMoreIssues(false);
        setTriageError(null);
        setRateLimitHit(false);
        setSearchRateLimited(false);
        return;
      }

      const reqId = ++triageReqIdRef.current;
      if (append) {
        setLoadingMoreIssues(true);
      } else {
        setTriageLoading(true);
        setSelectedIssue(null);
        setInvestigation(null);
        setInvestigationError(null);
        setSearchRateLimited(false);
      }
      setTriageError(null);
      setRateLimitHit(false);

      try {
        if (useSample) {
          const items = await triageIssues(SAMPLE_SWR_REPO.url, undefined, {
            sampleMode: true
          });
          if (reqId !== triageReqIdRef.current) return;
          setIssues(items);
          setIssuePage(1);
          setHasMoreIssues(false);
          return;
        }

        const repo = currentRepo!;
        if (targetState === "open" && targetPage === 1 && !append) {
          const items = await triageIssues(repo.url, undefined, {
            forceRefresh
          });
          if (reqId !== triageReqIdRef.current) return;
          setIssues(items);
          setIssuePage(1);
          setHasMoreIssues(items.length >= 30);
          return;
        }

        const parsed = parseGitHubOwnerRepo(repo.url);
        if (!parsed) {
          throw new Error("Invalid GitHub repository URL.");
        }

        const qs = new URLSearchParams({
          owner: parsed.owner,
          repo: parsed.repo,
          state: targetState,
          page: String(targetPage)
        });
        if (forceRefresh) {
          qs.set("refresh", "1");
        }
        const res = await clientFetch(`/api/github/issues?${qs.toString()}`);
        if (reqId !== triageReqIdRef.current) return;

        if (res.status === 403 || res.status === 429) {
          const resetHdr = res.headers.get("x-ratelimit-reset");
          const resetAt = resetHdr
            ? new Date(Number.parseInt(resetHdr, 10) * 1000).toISOString()
            : undefined;
          let detail =
            "GitHub API rate limit exceeded. Add an optional GitHub PAT in Settings to raise your quota to 5,000 req/hr.";
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) detail = errJson.error;
          } catch {
            // Keep default detail
          }
          throw new GitHubTriageRateLimitError(detail, resetAt);
        }

        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) detail = errJson.error;
          } catch {
            // Keep fallback detail
          }
          throw new Error(`Failed to fetch ${targetState} issues (${detail}).`);
        }

        const rawItems = await res.json();
        const items = mapRawIssueList(rawItems);
        const hasMoreHeader = res.headers.get("x-repopilot-has-more");
        const nextHasMore = hasMoreHeader !== null ? hasMoreHeader === "1" : items.length >= 30;

        setIssuePage(targetPage);
        setHasMoreIssues(nextHasMore);
        if (append) {
          setIssues((prev) => {
            const seen = new Set(prev.map((p) => p.number));
            return [...prev, ...items.filter((i) => !seen.has(i.number))];
          });
        } else {
          setIssues(items);
        }
      } catch (err: any) {
        if (reqId !== triageReqIdRef.current) return;
        if (!append) {
          setIssues([]);
          setHasMoreIssues(false);
        }
        if (err instanceof GitHubTriageRateLimitError) {
          setRateLimitHit(true);
          setTriageError(err.message);
        } else {
          setTriageError(err?.message || `Failed to load ${targetState} issues.`);
        }
      } finally {
        if (reqId === triageReqIdRef.current) {
          setTriageLoading(false);
          setLoadingMoreIssues(false);
        }
      }
    },
    [currentRepo, isSampleTriage, issueState]
  );

  // Reset triage & sample state ONLY when currentRepo identity (fullName, revision, or local flag) changes.
  // Never re-run just because isSampleTriage toggled!
  const currentRepoIdentity = currentRepo
    ? `${currentRepo.fullName}@${currentRepo.selectedRevision || ""}:${currentRepo.isLocal ? "local" : "gh"}`
    : "none";

  useEffect(() => {
    if (prevRepoIdentityRef.current === currentRepoIdentity) return;
    prevRepoIdentityRef.current = currentRepoIdentity;

    setIsSampleTriage(false);
    setSelectedIssue(null);
    setInvestigation(null);
    setInvestigationError(null);
    setSearchRateLimited(false);
    setTriageError(null);
    setRateLimitHit(false);
    setIssueState("open");
    setIssuePage(1);
    setHasMoreIssues(false);
    setAnalysisTargetRepo(null);

    if (currentRepo && !currentRepo.isLocal) {
      void loadTriageBoard({ sample: false, state: "open", page: 1 });
    } else {
      triageReqIdRef.current += 1;
      setIssues([]);
    }
  }, [currentRepoIdentity, currentRepo, loadTriageBoard]);

  const handleSelectIssue = async (issue: IssueTriageItem) => {
    const reqId = ++investReqIdRef.current;
    setSelectedIssue(issue);
    setInvestigation(null);
    setInvestigationError(null);
    setSearchRateLimited(false);
    setInvestigating(true);

    try {
      const targetRepo = isSampleTriage ? SAMPLE_SWR_REPO : currentRepo;
      if (!targetRepo) {
        throw new Error("No repository selected for issue investigation.");
      }

      if (!isSampleTriage && !pythonEngineOnline && !targetRepo.isLocal) {
        const parsed = parseGitHubOwnerRepo(targetRepo.url);
        if (!parsed) throw new Error("Invalid GitHub repository URL.");
        const res = await clientFetch(
          `/api/github/issues?owner=${encodeURIComponent(parsed.owner)}&repo=${encodeURIComponent(parsed.repo)}&issue=${issue.number}`
        );
        if (reqId !== investReqIdRef.current) return;

        if (res.status === 403 || res.status === 429) {
          let detail =
            "GitHub API rate limit exceeded while loading issue details. Add an optional GitHub PAT in Settings.";
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) detail = errJson.error;
          } catch {
            // Keep default detail
          }
          throw new GitHubTriageRateLimitError(detail);
        }
        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) detail = errJson.error;
          } catch {
            // Keep fallback detail
          }
          throw new Error(`Failed to fetch issue #${issue.number} (${detail}).`);
        }

        const payload = (await res.json()) as {
          issue?: Record<string, unknown>;
          linkedPrs?: Array<{ pr?: Record<string, unknown>; reviewComments?: unknown[] }>;
          searchRateLimited?: boolean;
        };
        if (reqId !== investReqIdRef.current) return;

        if (payload.searchRateLimited) {
          setSearchRateLimited(true);
        }

        const rawIssue = payload.issue || {};
        const labels: string[] = Array.isArray(rawIssue.labels)
          ? rawIssue.labels
              .map((l) => (typeof l === "string" ? l : (l as { name?: unknown })?.name))
              .filter((l): l is string => typeof l === "string" && l.length > 0)
          : issue.labels;
        const issueTitle = String(rawIssue.title || issue.title || "");
        const body = String(rawIssue.body || "");
        const meta = classifyRawIssue(labels, issueTitle, body);
        const extractedTraceback = extractTracebackFromMarkdown(body);
        const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

        const linkedPrs: LinkedPRSummary[] = (Array.isArray(payload.linkedPrs) ? payload.linkedPrs : [])
          .filter((entry) => entry?.pr && typeof entry.pr === "object")
          .map((entry) => {
            const pr = entry.pr as Record<string, unknown>;
            const prUpdated = String(pr.updated_at || "");
            const updatedMs = Date.parse(prUpdated);
            const isStale =
              pr.state === "open" &&
              !Number.isNaN(updatedMs) &&
              Date.now() - updatedMs > fourteenDaysMs;
            const rawComments = Array.isArray(entry.reviewComments) ? entry.reviewComments : [];
            const reviewComments: ReviewCommentInsight[] = rawComments.map((c: any) => ({
              author: String(c?.user?.login || "reviewer"),
              body: String(c?.body || ""),
              path: c?.path ? String(c.path) : null,
              created_at: String(c?.created_at || ""),
              html_url: String(c?.html_url || "")
            }));
            return {
              number: Number(pr.number),
              title: String(pr.title || ""),
              state: String(pr.state || "open"),
              html_url: String(pr.html_url || ""),
              author: String((pr.user as { login?: unknown } | undefined)?.login || "unknown"),
              updated_at: prUpdated,
              is_stale: isStale,
              review_comments: reviewComments
            };
          });

        const openPrs = linkedPrs.filter((p) => p.state === "open");
        const claimability: IssueTriageItem["claimability"] = payload.searchRateLimited
          ? issue.claimability
          : openPrs.some((p) => !p.is_stale)
            ? "active_pr"
            : openPrs.length > 0
              ? "stale_pr"
              : "unclaimed";

        const issueItem: IssueTriageItem = {
          number: Number(rawIssue.number || issue.number),
          title: issueTitle,
          html_url: String(rawIssue.html_url || issue.html_url || ""),
          state: String(rawIssue.state || issue.state || "open"),
          labels,
          created_at: String(rawIssue.created_at || issue.created_at || ""),
          updated_at: String(rawIssue.updated_at || issue.updated_at || ""),
          comments_count: Number(rawIssue.comments ?? issue.comments_count ?? 0),
          ...meta,
          claimability,
          body_preview: body.replace(/\s+/g, " ").trim().slice(0, 220) || issue.body_preview
        };

        const mappedFrames =
          extractedTraceback && files.length > 0
            ? mapFramesAgainstInMemoryFiles(extractedTraceback, files)
            : [];

        const prDraft =
          `## Summary\nFixes #${issueItem.number}\n\n` +
          `Addresses **${issueItem.title}** (\`severity: ${issueItem.severity}\`, \`difficulty: ${issueItem.difficulty}\`).\n\n` +
          `### Prior PR Context\n` +
          (payload.searchRateLimited
            ? "- Linked PR lookup was rate-limited by GitHub Search API; verify directly on GitHub."
            : linkedPrs.length > 0
              ? linkedPrs
                  .map((p) => `- #${p.number} (${p.state}${p.is_stale ? ", stale >14d" : ""}): ${p.title}`)
                  .join("\n")
              : "- No prior linked PRs detected.") +
          `\n\n### Regression Test Checklist\n- [ ] Add unit test reproducing #${issueItem.number}\n- [ ] Verify lint, typecheck, and test suite pass`;

        const report: IssueInvestigationReport = {
          issue: issueItem,
          extracted_traceback: extractedTraceback,
          mapped_frames: mappedFrames,
          linked_prs: linkedPrs,
          pr_draft_markdown: prDraft
        };

        setInvestigation(report);
        setIssues((prev) =>
          prev.map((item) =>
            item.number === issue.number ? { ...item, claimability: report.issue.claimability } : item
          )
        );
        return;
      }

      const realLocalPath =
        targetRepo.isLocal && isRealLocalOsPath(targetRepo.url) ? targetRepo.url : undefined;
      const report = await investigateIssue(targetRepo.url, issue.number, {
        localRepoPath: realLocalPath,
        sampleMode: isSampleTriage,
        cachedIssue: issue
      });
      if (reqId !== investReqIdRef.current) return;

      if (
        report.extracted_traceback &&
        report.mapped_frames.length === 0 &&
        !isSampleTriage &&
        files.length > 0
      ) {
        report.mapped_frames = mapFramesAgainstInMemoryFiles(report.extracted_traceback, files);
      }

      setInvestigation(report);
      setIssues((prev) =>
        prev.map((item) =>
          item.number === issue.number ? { ...item, claimability: report.issue.claimability } : item
        )
      );
    } catch (err: any) {
      if (reqId !== investReqIdRef.current) return;
      if (err instanceof GitHubTriageRateLimitError) {
        setRateLimitHit(true);
      }
      setInvestigationError(err?.message || "Could not load issue details.");
    } finally {
      if (reqId === investReqIdRef.current) {
        setInvestigating(false);
      }
    }
  };

  const handleCopyPrDraft = async () => {
    if (!investigation?.pr_draft_markdown) return;
    const ok = await copyTextToClipboard(investigation.pr_draft_markdown);
    if (ok) {
      if (copyPrTimerRef.current) clearTimeout(copyPrTimerRef.current);
      setCopiedPrDraft(true);
      copyPrTimerRef.current = setTimeout(() => setCopiedPrDraft(false), 2000);
    } else {
      showToast("Clipboard blocked by browser — copy PR draft manually.");
    }
  };

  const runAnalysis = useCallback(
    async (
      params: { title: string; description: string; stackTrace: string },
      targetOverride?: RepositoryReference
    ) => {
      const targetRepo = targetOverride || analysisTargetRepo || currentRepo;
      if (!targetRepo || !params.stackTrace.trim()) return;

      const reqId = ++analyzeReqIdRef.current;
      setLoading(true);
      setError(null);
      setPythonEngineWarning(null);
      setAnalysisResult(null);

      try {
        let pyFrames: PythonEngineMappedFrame[] | null = null;
        if (targetRepo.isLocal && isRealLocalOsPath(targetRepo.url)) {
          const pythonOnline = await probePythonEngineHealth(1000);
          if (pythonOnline) {
            pyFrames = await traceWithPythonEngine(targetRepo.url, params.stackTrace);
            if (!pyFrames) {
              const pyErr = getLastPythonEngineError();
              if (pyErr) {
                setPythonEngineWarning(
                  `Python AST engine returned no frames (${pyErr}); continuing with in-memory parser.`
                );
              }
            }
          }
        }

        const repoFilesForTarget =
          currentRepo &&
          targetRepo.fullName.toLowerCase() === currentRepo.fullName.toLowerCase()
            ? files
            : [];

        const payload = buildBudgetedAnalyzePayload({
          targetRepo,
          title: params.title,
          description: params.description,
          stackTrace: params.stackTrace,
          repoFiles: repoFilesForTarget,
          pyFrames
        });

        const res = await clientFetch("/api/debugging/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        const data = (await res.json()) as DebugAnalysisPayload & { error?: string };
        if (reqId !== analyzeReqIdRef.current) return;
        if (!res.ok) throw new Error(data.error || "Analysis failed.");

        // Merge any Python engine snippets that the server did not populate
        if (pyFrames && pyFrames.length > 0) {
          const mergedSnippets: Record<string, string> = { ...(data.frameSnippets || {}) };
          for (const pf of pyFrames) {
            if (pf.file_path && pf.source_snippet && !mergedSnippets[pf.file_path]) {
              mergedSnippets[pf.file_path] = pf.source_snippet;
            }
          }
          data.frameSnippets = mergedSnippets;
        }

        setAnalysisResult(data);
      } catch (err: any) {
        if (reqId !== analyzeReqIdRef.current) return;
        setError(err?.message || "Failed to analyze bug report.");
      } finally {
        if (reqId === analyzeReqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [analysisTargetRepo, currentRepo, files]
  );

  const handleAnalyze = async () => {
    await runAnalysis({ title, description, stackTrace });
  };

  const handleInvestigateIssueTraceback = (issue: IssueTriageItem, tb: string) => {
    const nextTitle = `#${issue.number}: ${issue.title}`;
    const nextDesc = issue.body_preview || "";
    const targetRepo = isSampleTriage ? SAMPLE_SWR_REPO : currentRepo;
    if (!targetRepo) return;

    setAnalysisTargetRepo(isSampleTriage ? SAMPLE_SWR_REPO : null);
    setTitle(nextTitle);
    setDescription(nextDesc);
    setStackTrace(tb);
    setActiveMode("manual");
    void runAnalysis({ title: nextTitle, description: nextDesc, stackTrace: tb }, targetRepo);
  };

  const copyReport = async () => {
    if (!analysisResult?.reproducibleReport) return;
    const ok = await copyTextToClipboard(analysisResult.reproducibleReport);
    if (ok) {
      if (copyReportTimerRef.current) clearTimeout(copyReportTimerRef.current);
      setCopied(true);
      copyReportTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } else {
      showToast("Clipboard blocked by browser — copy report manually.");
    }
  };

  const handleTrackIssueCase = (
    issue: IssueTriageItem,
    report: IssueInvestigationReport | null
  ) => {
    const now = new Date().toISOString();
    const firstFrame = report?.mapped_frames?.[0];
    const caseId = `issue-${activeRepoKey}-${issue.number}`;
    const existing = loadDebugCases(activeRepoKey).find((c) => c.id === caseId);
    const nextCase: DebugCaseItem = {
      ...(existing || {}),
      id: caseId,
      repoKey: activeRepoKey,
      commitSha: existing?.commitSha || currentRepo?.selectedRevision || "HEAD",
      title: `#${issue.number}: ${issue.title}`,
      sourceType: "issue",
      issueNumber: issue.number,
      issueUrl: issue.html_url,
      severity: issue.severity,
      status: existing?.status ?? (report?.extracted_traceback ? "investigating" : "triaged"),
      culpritFile: firstFrame?.file_path ?? existing?.culpritFile,
      startLine: firstFrame?.crash_line ?? existing?.startLine,
      summary: issue.body_preview || existing?.summary || `GitHub issue #${issue.number}`,
      notes: existing?.notes,
      stackTrace: report?.extracted_traceback || existing?.stackTrace,
      errorCategory: existing?.errorCategory,
      fixGuidance: existing?.fixGuidance,
      relatedTestFiles: existing?.relatedTestFiles,
      parsedTrace: existing?.parsedTrace,
      hypotheses: existing?.hypotheses,
      candidatePatch: existing?.candidatePatch,
      suggestedTests: existing?.suggestedTests,
      reproducibleReport: report?.pr_draft_markdown ?? existing?.reproducibleReport,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    const updated = saveDebugCase(nextCase);
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
    showToast(existing ? `Updated issue #${issue.number} in Cases` : `Tracked issue #${issue.number} in Cases`);
  };

  const handleTrackTraceCase = () => {
    const targetRepo = effectiveInvestigatorRepo;
    if (!analysisResult || !targetRepo) return;
    const now = new Date().toISOString();
    const primary = analysisResult.hypotheses[0];
    const saveRepoKey = currentRepo?.fullName || targetRepo.fullName;
    const nextCase: DebugCaseItem = {
      id: `trace-${Date.now()}`,
      repoKey: saveRepoKey,
      commitSha: targetRepo.selectedRevision || targetRepo.defaultBranch || "HEAD",
      title: title || `${analysisResult.parsedTrace.errorType || "Runtime"} crash`,
      sourceType: "trace",
      severity: analysisResult.candidatePatch?.confidence === "high" ? "critical" : "medium",
      status: analysisResult.candidatePatch ? "patch_ready" : "investigating",
      culpritFile: primary?.culpritFile !== "Unknown" ? primary?.culpritFile : undefined,
      startLine: primary?.startLine,
      summary: primary?.explanation || "Stack trace investigation",
      stackTrace,
      errorCategory: analysisResult.errorCategory,
      fixGuidance: analysisResult.fixGuidance,
      relatedTestFiles: analysisResult.relatedTestFiles,
      parsedTrace: analysisResult.parsedTrace,
      hypotheses: analysisResult.hypotheses,
      candidatePatch: analysisResult.candidatePatch,
      suggestedTests: analysisResult.suggestedTests,
      reproducibleReport: analysisResult.reproducibleReport,
      createdAt: now,
      updatedAt: now
    };
    const updated = saveDebugCase(nextCase);
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
    showToast("Saved investigation to Cases");
  };

  const handleTrackQueryHit = (q: string, hit: BugQueryHit) => {
    if (!currentRepo) return;
    const now = new Date().toISOString();
    const caseId = buildQueryCaseId(activeRepoKey, hit.filePath, hit.startLine);
    const existing = loadDebugCases(activeRepoKey).find((c) => c.id === caseId);
    const nextCase: DebugCaseItem = {
      ...(existing || {}),
      id: caseId,
      repoKey: activeRepoKey,
      commitSha: existing?.commitSha || currentRepo.selectedRevision || "HEAD",
      title: `Symptom: ${q.slice(0, 64)}`,
      sourceType: "query",
      severity: existing?.severity || (hit.tags.includes("error-site") ? "medium" : "low"),
      status: existing?.status || "triaged",
      culpritFile: hit.filePath,
      startLine: hit.startLine,
      summary: `Matched ${hit.reason} (${hit.matchedTerms.join(", ")})`,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    const updated = saveDebugCase(nextCase);
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
    showToast(existing ? "Updated culprit match in Cases" : "Added culprit match to Cases");
  };

  const handleSendToPatchReview = () => {
    const targetRepo = effectiveInvestigatorRepo;
    if (!analysisResult || !targetRepo) return;
    setActiveInvestigation({
      id: "inv-" + Date.now(),
      repoKey: targetRepo.fullName,
      commitSha: targetRepo.selectedRevision || targetRepo.defaultBranch || "HEAD",
      title: title || "Bug Investigation",
      description,
      stackTrace,
      parsedTrace: analysisResult.parsedTrace,
      hypotheses: analysisResult.hypotheses,
      candidatePatch: analysisResult.candidatePatch,
      suggestedTests: analysisResult.suggestedTests,
      reproducibleReport: analysisResult.reproducibleReport,
      createdAt: new Date().toISOString()
    });
    router.push("/patches");
  };

  const handleOpenCaseInPatchReview = (item: DebugCaseItem) => {
    setActiveInvestigation({
      id: item.id,
      repoKey: item.repoKey,
      commitSha: item.commitSha,
      title: item.title,
      description: item.summary,
      stackTrace: item.stackTrace || "",
      parsedTrace: item.parsedTrace || { frames: [] },
      hypotheses:
        item.hypotheses ||
        (item.culpritFile
          ? [
              {
                id: "case-hypo-1",
                rank: 1,
                culpritFile: item.culpritFile,
                startLine: item.startLine || 1,
                confidence: "medium",
                explanation: item.summary,
                evidenceCitations: []
              }
            ]
          : []),
      candidatePatch: item.candidatePatch,
      suggestedTests: item.suggestedTests || [
        "Add a regression test reproducing this bug before applying changes."
      ],
      reproducibleReport: item.reproducibleReport || item.summary,
      createdAt: item.createdAt
    });
    router.push("/patches");
  };

  const handleUpdateCaseStatus = (caseId: string, status: DebugCaseStatus) => {
    const existing = loadDebugCases(activeRepoKey).find((c) => c.id === caseId);
    if (!existing) return;
    const updated = saveDebugCase({
      ...existing,
      status,
      updatedAt: new Date().toISOString()
    });
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
  };

  const handleUpdateCaseNotes = (caseId: string, notes: string) => {
    const existing = loadDebugCases(activeRepoKey).find((c) => c.id === caseId);
    if (!existing) return;
    const updated = saveDebugCase({
      ...existing,
      notes,
      updatedAt: new Date().toISOString()
    });
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
  };

  const handleRemoveCase = (caseId: string) => {
    const updated = removeDebugCase(caseId, activeRepoKey);
    setCases(updated.filter((c) => c.repoKey === activeRepoKey));
  };

  const handleIssueStateChange = (nextState: IssueStateFilter) => {
    if (nextState === issueState) return;
    setIssueState(nextState);
    setIssuePage(1);
    void loadTriageBoard({ sample: false, state: nextState, page: 1 });
  };

  const handleLoadMoreIssues = () => {
    if (loadingMoreIssues || !hasMoreIssues) return;
    void loadTriageBoard({
      sample: false,
      state: issueState,
      page: issuePage + 1,
      append: true
    });
  };

  const criticalCount = issues.filter((i) => i.severity === "critical").length;
  const tracebackCount = issues.filter((i) => i.has_traceback).length;
  const issueCountLabel =
    issueState === "closed"
      ? "Closed Issues"
      : issueState === "all"
        ? "Loaded Issues"
        : "Open Issues";

  const repoLinkContext = currentRepo
    ? {
        owner: currentRepo.owner,
        repo: currentRepo.repo,
        sha: currentRepo.selectedRevision,
        isLocal: currentRepo.isLocal
      }
    : null;

  return (
    <div className="space-y-5">
      {/* Header & Status Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-theme-text flex items-center gap-2">
              <Bug className="w-5 h-5 text-theme-red" />
              <span>Bug Resolution &amp; Debugging Workbench</span>
            </h1>
            <Badge variant={pythonEngineOnline ? "success" : "neutral"} size="sm">
              {pythonEngineOnline ? "Python AST/LibCST Online" : "In-Memory Engine"}
            </Badge>
          </div>
          <p className="text-xs text-theme-text-muted mt-0.5">
            Triage GitHub issues, trace multi-language crashes to exact source lines, solve symptom
            queries, and track verified patch handoffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {caseToast && (
            <Badge variant="success" size="sm">
              {caseToast}
            </Badge>
          )}
          {analysisResult && activeMode === "manual" && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsSaveModalOpen(true)}
              icon={<Bookmark className="w-3.5 h-3.5 text-theme-yellow" />}
            >
              Save to Workplace
            </Button>
          )}
        </div>
      </div>

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveMode("triage");
            setFilter("all");
          }}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-blue transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">
            {issueCountLabel}
          </div>
          <div className="text-xl font-bold text-theme-text mt-0.5">{issues.length}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveMode("triage");
            setFilter("critical");
          }}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-red transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">
            High Severity
          </div>
          <div className="text-xl font-bold text-theme-danger-text mt-0.5">{criticalCount}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveMode("triage");
            setFilter("traceback");
          }}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-blue transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">
            With Traceback
          </div>
          <div className="text-xl font-bold text-theme-blue mt-0.5">{tracebackCount}</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveMode("cases")}
          className="text-left p-3.5 rounded-xl bg-theme-surface border border-theme-border hover:border-theme-green transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-mono text-theme-text-muted uppercase">Tracked Cases</div>
          <div className="text-xl font-bold text-theme-green-text mt-0.5">{cases.length}</div>
        </button>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-theme-border bg-theme-surface p-1 font-mono text-xs">
        {[
          { id: "triage" as const, label: "Issue Triage Board", icon: Bug },
          { id: "manual" as const, label: "Paste Custom Stack Trace", icon: Terminal },
          { id: "query" as const, label: "Bug Query Solver", icon: Search },
          { id: "cases" as const, label: `Cases (${cases.length})`, icon: Layers }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveMode(tab.id)}
              className={`px-3 py-2 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                active
                  ? "bg-theme-blue text-white font-semibold"
                  : "text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Non-blocking GitHub Rate Limit Notice */}
      {rateLimitHit && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-theme-warning-surface border border-theme-yellow/40 text-theme-warning-text text-xs font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>GitHub Rate Limit Reached:</strong> Add an optional GitHub PAT or sign in with
              GitHub to raise your quota to 5,000 req/hr.
            </span>
          </div>
          <Link
            href="/settings"
            className="px-3 py-1.5 rounded-lg bg-theme-surface border border-theme-border text-theme-blue hover:underline shrink-0 text-center"
          >
            Add Token in Settings →
          </Link>
        </div>
      )}

      {/* Active Workbench Pane */}
      {activeMode === "triage" && (
        <IssueTriageView
          currentRepoIsLocal={Boolean(currentRepo?.isLocal)}
          hasRepoOrSample={Boolean(currentRepo || isSampleTriage)}
          repoContext={repoLinkContext}
          issues={issues}
          issueState={issueState}
          onIssueStateChange={handleIssueStateChange}
          hasMoreIssues={hasMoreIssues}
          loadingMoreIssues={loadingMoreIssues}
          onLoadMore={handleLoadMoreIssues}
          triageLoading={triageLoading}
          triageError={triageError}
          rateLimitHit={rateLimitHit}
          searchRateLimited={searchRateLimited}
          isSampleTriage={isSampleTriage}
          filter={filter}
          setFilter={setFilter}
          selectedIssue={selectedIssue}
          investigation={investigation}
          investigating={investigating}
          investigationError={investigationError}
          copiedPrDraft={copiedPrDraft}
          pythonEngineOnline={pythonEngineOnline}
          onOpenImport={() => setIsImportModalOpen(true)}
          onLoadSample={() => {
            setIsSampleTriage(true);
            setSearchRateLimited(false);
            void loadTriageBoard({ sample: true, state: "open", page: 1 });
          }}
          onRefresh={() =>
            void loadTriageBoard({
              sample: isSampleTriage,
              forceRefresh: true,
              state: issueState,
              page: 1
            })
          }
          onSelectIssue={(issue) => void handleSelectIssue(issue)}
          onCloseDrawer={() => {
            setSelectedIssue(null);
            setInvestigation(null);
            setSearchRateLimited(false);
          }}
          onCopyPrDraft={() => void handleCopyPrDraft()}
          onInvestigateTraceback={handleInvestigateIssueTraceback}
          onTrackCase={handleTrackIssueCase}
          trackedIssueNumbers={trackedIssueNumbers}
        />
      )}

      {activeMode === "manual" && (
        <TraceInvestigatorView
          currentRepo={effectiveInvestigatorRepo}
          files={effectiveInvestigatorFiles}
          samplePresets={samplePresets}
          title={title}
          setTitle={setTitle}
          description={description}
          setDescription={setDescription}
          stackTrace={stackTrace}
          setStackTrace={setStackTrace}
          loading={loading}
          error={error}
          pythonEngineWarning={pythonEngineWarning}
          isSampleTarget={isSampleInvestigatorTarget}
          copied={copied}
          analysisResult={analysisResult}
          onOpenImport={() => setIsImportModalOpen(true)}
          onAnalyze={() => void handleAnalyze()}
          onCopyReport={() => void copyReport()}
          onSendToPatchReview={handleSendToPatchReview}
          onTrackCase={handleTrackTraceCase}
        />
      )}

      {activeMode === "query" && (
        <BugQuerySolverView
          currentRepo={currentRepo}
          files={files}
          trackedCaseIds={trackedQueryCaseIds}
          onOpenImport={() => setIsImportModalOpen(true)}
          onTrackHit={handleTrackQueryHit}
          onFilesHydrated={setFiles}
        />
      )}

      {activeMode === "cases" && (
        <CaseQueueView
          repoKey={activeRepoKey}
          repoContext={repoLinkContext}
          cases={cases}
          onUpdateStatus={handleUpdateCaseStatus}
          onUpdateNotes={handleUpdateCaseNotes}
          onRemoveCase={handleRemoveCase}
          onOpenPatchReview={handleOpenCaseInPatchReview}
        />
      )}

      <SaveSnapshotModal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} />
    </div>
  );
}
