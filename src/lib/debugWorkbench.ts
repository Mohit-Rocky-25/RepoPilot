import type { BugHypothesis, PatchProposal, RepositoryFile } from "@repopilot/core";
import { StackTraceParser, type ParsedTrace } from "../../packages/debugging/src/stackTraceParser";
import type { PythonEngineMappedFrame } from "@/lib/engineClient";

export type DebugCaseStatus = "triaged" | "investigating" | "patch_ready" | "resolved";

export interface DebugCaseItem {
  id: string;
  repoKey: string;
  commitSha: string;
  title: string;
  sourceType: "issue" | "trace" | "query";
  issueNumber?: number;
  issueUrl?: string;
  severity: "critical" | "medium" | "low";
  status: DebugCaseStatus;
  culpritFile?: string;
  startLine?: number;
  summary: string;
  notes?: string;
  stackTrace?: string;
  errorCategory?: string;
  fixGuidance?: string[];
  relatedTestFiles?: string[];
  parsedTrace?: ParsedTrace;
  hypotheses?: BugHypothesis[];
  candidatePatch?: PatchProposal;
  suggestedTests?: string[];
  reproducibleReport?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CodeWindowLine {
  number: number;
  text: string;
  isTarget: boolean;
}

export interface CodeWindow {
  startLine: number;
  endLine: number;
  lines: CodeWindowLine[];
}

export interface BugQueryHit {
  filePath: string;
  startLine: number;
  endLine: number;
  score: number;
  snippet: string;
  matchedTerms: string[];
  tags: string[];
  reason: string;
}

export interface SampleTracePreset {
  id: string;
  label: string;
  title: string;
  description: string;
  stackTrace: string;
}

const DEBUG_CASES_STORAGE_KEY = "REPOPILOT_DEBUG_CASES_V1";
const MAX_CASES_PER_REPO = 40;

/**
 * Generates a repo-scoped query case ID so cases never collide across repositories.
 */
export function buildQueryCaseId(repoKey: string, filePath: string, startLine: number): string {
  return `query-${repoKey}-${filePath}-${startLine}`;
}

const SYMPTOM_SYNONYMS: Record<string, string[]> = {
  crash: ["throw", "error", "exception", "panic", "unwrap", "fatal"],
  null: ["undefined", "null", "none", "nil", "optional", "missing"],
  undefined: ["undefined", "null", "typeof", "missing", "fallback"],
  auth: ["auth", "token", "oauth", "jwt", "session", "401", "403", "bearer", "cookie"],
  token: ["token", "bearer", "refresh", "oauth", "expired", "401"],
  rate: ["ratelimit", "rate-limit", "429", "quota", "retry", "reset"],
  timeout: ["timeout", "abort", "abortcontroller", "signal", "deadline", "etimedout"],
  race: ["race", "concurrent", "mutex", "lock", "stale", "revalidate", "mutate"],
  stale: ["stale", "cache", "revalidate", "mutate", "invalidate", "etag"],
  parse: ["parse", "serialize", "json", "regex", "decode", "syntax"],
  security: ["ssrf", "xss", "sanitize", "traversal", "validate", "redirect", "csrf"],
  error: ["throw", "catch", "error", "exception", "status", "failed", "fallback"]
};

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "when",
  "where",
  "what",
  "why",
  "how",
  "does",
  "not",
  "are",
  "but",
  "can",
  "into",
  "about",
  "bug",
  "issue",
  "fix",
  "line",
  "file",
  "id",
  "if",
  "in",
  "to",
  "of",
  "on",
  "at",
  "by",
  "is",
  "it",
  "as",
  "or",
  "an",
  "be",
  "do",
  "no",
  "so",
  "up",
  "we",
  "me",
  "my",
  "us"
]);

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTokenMatcher(token: string): (text: string) => boolean {
  if (token.length <= 3) {
    const pattern = new RegExp(`\\b${escapeRegexLiteral(token)}\\b`);
    return (text: string) => pattern.test(text);
  }
  return (text: string) => text.includes(token);
}

export function loadDebugCases(repoKey?: string): DebugCaseItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(DEBUG_CASES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((item): item is DebugCaseItem =>
      Boolean(
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.title === "string"
      )
    );
    return repoKey ? valid.filter((c) => c.repoKey === repoKey) : valid;
  } catch {
    return [];
  }
}

export function saveDebugCase(nextCase: DebugCaseItem): DebugCaseItem[] {
  if (typeof window === "undefined") return [nextCase];
  const existing = loadDebugCases();
  try {
    const idx = existing.findIndex(
      (c) => c.id === nextCase.id && c.repoKey === nextCase.repoKey
    );
    const merged =
      idx >= 0
        ? existing.map((c, i) => (i === idx ? nextCase : c))
        : [nextCase, ...existing];

    // Cap stored cases per-repo so activity in one repo never evicts another repo's cases.
    let targetRepoCount = 0;
    const updated = merged.filter((item) => {
      if (item.repoKey !== nextCase.repoKey) return true;
      targetRepoCount += 1;
      return targetRepoCount <= MAX_CASES_PER_REPO;
    });

    sessionStorage.setItem(DEBUG_CASES_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return existing;
  }
}

export function removeDebugCase(caseId: string, repoKey?: string): DebugCaseItem[] {
  if (typeof window === "undefined") return [];
  const existing = loadDebugCases();
  try {
    const updated = existing.filter(
      (c) => !(c.id === caseId && (repoKey === undefined || c.repoKey === repoKey))
    );
    sessionStorage.setItem(DEBUG_CASES_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return existing;
  }
}

export function getCodeWindow(content: string, targetLine: number, radius = 6): CodeWindow {
  if (!content) {
    return { startLine: 1, endLine: 1, lines: [] };
  }
  const rawLines = content.split(/\r?\n/);
  const clampedTarget = Math.max(1, Math.min(targetLine || 1, rawLines.length));
  const startLine = Math.max(1, clampedTarget - radius);
  const endLine = Math.min(rawLines.length, clampedTarget + radius);
  const lines: CodeWindowLine[] = [];

  for (let n = startLine; n <= endLine; n++) {
    lines.push({
      number: n,
      text: rawLines[n - 1] ?? "",
      isTarget: n === clampedTarget
    });
  }
  return { startLine, endLine, lines };
}

/**
 * Builds a focused source window around the crash line plus top imports for AI patch prompts.
 * Avoids truncating files past ~line 60.
 */
export function buildFocusedFileContext(content: string, crashLine: number, radius = 45): string {
  const allLines = content.split(/\r?\n/);
  if (allLines.length <= 120) {
    return allLines.map((l, i) => `${i + 1}: ${l}`).join("\n");
  }

  const headerEnd = Math.min(25, allLines.length);
  const target = Math.max(1, Math.min(crashLine || 1, allLines.length));
  const winStart = Math.max(1, target - radius);
  const winEnd = Math.min(allLines.length, target + radius);

  const chunks: string[] = [];
  if (winStart > headerEnd + 1) {
    chunks.push(
      allLines
        .slice(0, headerEnd)
        .map((l, i) => `${i + 1}: ${l}`)
        .join("\n")
    );
    chunks.push(`... (lines ${headerEnd + 1}-${winStart - 1} omitted) ...`);
    chunks.push(
      allLines
        .slice(winStart - 1, winEnd)
        .map((l, i) => `${winStart + i}: ${l}`)
        .join("\n")
    );
  } else {
    chunks.push(
      allLines
        .slice(0, winEnd)
        .map((l, i) => `${i + 1}: ${l}`)
        .join("\n")
    );
  }
  return chunks.join("\n");
}

/**
 * Maps stack trace frames directly against already-loaded browser files[] so GitHub issue
 * triage and local folder workspaces get real symbol/line evidence even without the Python engine.
 */
export function mapFramesAgainstInMemoryFiles(
  rawTrace: string,
  repoFiles: RepositoryFile[]
): PythonEngineMappedFrame[] {
  if (!rawTrace.trim() || repoFiles.length === 0) return [];
  const paths = repoFiles.map((f) => f.path);
  const contentByPath = new Map<string, string>();
  for (const f of repoFiles) {
    if (typeof f.content === "string") {
      contentByPath.set(f.path, f.content);
    }
  }

  const parsed = StackTraceParser.parse(rawTrace, paths);
  const frames = parsed.frames.filter((f) => f.isUserCode).slice(0, 5);
  return frames.map((frame) => {
    const content = contentByPath.get(frame.filePath) || "";
    const win = getCodeWindow(content, frame.lineNumber, 3);
    const snippet = win.lines.map((l) => `${l.number}: ${l.text}`).join("\n");
    // Honestly report null when source content or exact enclosing AST bounds are unavailable
    // rather than fabricating line ± 5 ranges.
    return {
      file_path: frame.filePath,
      crash_line: frame.lineNumber,
      function_name: frame.functionName || "unknown",
      enclosing_symbol: null,
      source_snippet: snippet
    };
  });
}

/**
 * Deterministic natural-language bug/symptom resolver over indexed repository files.
 * Works with zero AI keys and returns exact line spans + diagnostic tags.
 */
export function resolveBugQuery(
  rawQuery: string,
  files: RepositoryFile[],
  limit = 10
): BugQueryHit[] {
  const query = rawQuery.trim();
  if (!query || files.length === 0) return [];

  const tokens = Array.from(
    new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9_/-]+/)
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    )
  );
  if (tokens.length === 0) return [];

  const expanded = new Set<string>(tokens);
  for (const token of tokens) {
    const syns = SYMPTOM_SYNONYMS[token];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  const tokenMatchers = tokens.map((tok) => ({ tok, match: buildTokenMatcher(tok) }));
  const synonymMatchers = Array.from(expanded)
    .filter((syn) => !tokens.includes(syn))
    .map((syn) => ({ syn, match: buildTokenMatcher(syn) }));

  const hits: BugQueryHit[] = [];

  for (const file of files) {
    if (file.isBinary) continue;
    const lowerPath = file.path.toLowerCase();
    const isDocFile = /\.(md|mdx|txt|rst|license)$/i.test(lowerPath);
    const hasContent = Boolean(file.content && typeof file.content === "string");
    const lines = hasContent ? file.content!.split(/\r?\n/) : [];

    let fileScore = 0;
    const matchedTerms = new Set<string>();
    const tags = new Set<string>();
    let bestLineIdx = -1;
    let bestLineScore = 0;

    for (const { tok, match } of tokenMatchers) {
      if (match(lowerPath)) {
        fileScore += isDocFile ? 2 : 8;
        matchedTerms.add(tok);
      }
    }

    if (!hasContent && fileScore > 0 && !isDocFile) {
      hits.push({
        filePath: file.path,
        startLine: 1,
        endLine: 1,
        score: Math.round(fileScore * 10) / 10,
        snippet: `// Path match in indexed tree (${file.path}). Open in Explorer to fetch full source.`,
        matchedTerms: Array.from(matchedTerms).slice(0, 6),
        tags: ["path-match"],
        reason: "filename/path matches query"
      });
      continue;
    }
    if (!hasContent) continue;

    const isTestFile =
      lowerPath.includes(".test.") ||
      lowerPath.includes(".spec.") ||
      lowerPath.includes("_test.") ||
      lowerPath.includes("/__tests__/");
    if (isTestFile) tags.add("test");
    if (isDocFile) tags.add("docs");

    for (let i = 0; i < lines.length; i++) {
      const lowerLine = lines[i].toLowerCase();
      let lineScore = 0;

      for (const { tok, match } of tokenMatchers) {
        if (match(lowerLine)) {
          lineScore += 4;
          matchedTerms.add(tok);
        }
      }

      if (lineScore === 0) {
        for (const { syn, match } of synonymMatchers) {
          if (match(lowerLine)) {
            lineScore += 1.5;
            matchedTerms.add(syn);
          }
        }
      }

      if (lineScore > 0) {
        if (!isDocFile) {
          if (/\b(throw|raise|panic|unwrap|expect\(|status\(\s*[45]\d\d)/i.test(lines[i])) {
            lineScore += 2.5;
            tags.add("error-site");
          }
          if (/\b(catch|except|recover|finally|onError)\b/i.test(lines[i])) {
            lineScore += 2;
            tags.add("catch-handler");
          }
          if (/(\?\.|\?\?|===\s*(null|undefined)|is\s+None|==\s*nil|if\s*\(!)/i.test(lines[i])) {
            lineScore += 1.5;
            tags.add("guard-check");
          }
          if (/\b(export\s+)?(function|class|const|def|func|fn)\b/i.test(lines[i])) {
            lineScore += 1.2;
            tags.add("symbol");
          }
        }

        fileScore += lineScore;
        if (lineScore > bestLineScore) {
          bestLineScore = lineScore;
          bestLineIdx = i;
        }
      }
    }

    if (bestLineIdx === -1 && fileScore > 0) {
      bestLineIdx = 0;
    }

    if (fileScore >= 4 && bestLineIdx >= 0) {
      if (isDocFile) {
        fileScore *= 0.3;
      } else if (isTestFile) {
        fileScore *= 0.85;
      }
      const startLine = Math.max(1, bestLineIdx + 1 - 2);
      const endLine = Math.min(lines.length, bestLineIdx + 1 + 2);
      const snippet = lines
        .slice(startLine - 1, endLine)
        .map((text, offset) => `${startLine + offset}: ${text}`)
        .join("\n");

      const reasonParts: string[] = [];
      if (tags.has("error-site")) reasonParts.push("throws/returns error");
      if (tags.has("catch-handler")) reasonParts.push("handles exceptions");
      if (tags.has("guard-check")) reasonParts.push("has null/edge guard");
      if (tags.has("symbol")) reasonParts.push("matches symbol definition");
      if (tags.has("test")) reasonParts.push("related test coverage");
      if (reasonParts.length === 0) reasonParts.push("keyword match");

      hits.push({
        filePath: file.path,
        startLine,
        endLine,
        score: Math.round(fileScore * 10) / 10,
        snippet,
        matchedTerms: Array.from(matchedTerms).slice(0, 6),
        tags: Array.from(tags).slice(0, 4),
        reason: reasonParts.join(" · ")
      });
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Generates ready-to-run sample stack traces tailored to the currently indexed repository.
 */
export function buildSampleTraces(
  repoFullName: string,
  files: RepositoryFile[]
): SampleTracePreset[] {
  const lower = (repoFullName || "").toLowerCase();
  if (lower.includes("vercel/swr")) {
    return [
      {
        id: "swr-null-key",
        label: "useSWRHandler empty key crash",
        title: "TypeError when serialize() returns empty string",
        description:
          "Passing a throwing key function triggers undefined data read inside useSWRHandler.",
        stackTrace:
          "TypeError: Cannot read properties of undefined (reading 'data')\n" +
          "    at useSWRHandler (src/core/use-swr.ts:127:28)\n" +
          "    at serialize (src/core/serialize.ts:18:11)\n" +
          "    at Object.<anonymous> (node_modules/react-dom/index.js:42:5)"
      },
      {
        id: "swr-mutate-race",
        label: "Concurrent mutate() race",
        title: "Unhandled rejection during overlapping focus revalidation",
        description: "Optimistic mutate interleaved with focus revalidation.",
        stackTrace:
          "AbortError: The user aborted a request\n" +
          "    at initCache (src/core/cache.ts:14:9)\n" +
          "    at useSWRHandler (src/core/use-swr.ts:118:22)"
      }
    ];
  }

  const tsFile = files.find(
    (f) => /\.(ts|tsx|js|jsx)$/.test(f.path) && !f.path.includes("node_modules")
  );
  const pyFile = files.find((f) => f.path.endsWith(".py") && !f.path.includes("test"));
  const goFile = files.find((f) => f.path.endsWith(".go") && !f.path.endsWith("_test.go"));
  const presets: SampleTracePreset[] = [];

  if (tsFile) {
    presets.push({
      id: "repo-ts-trace",
      label: `JS/TS crash in ${tsFile.path.split("/").pop()}`,
      title: `TypeError in ${tsFile.path}`,
      description: "Sample runtime dereference mapped against your active repository.",
      stackTrace:
        `TypeError: Cannot read properties of undefined (reading 'id')\n` +
        `    at handler (${tsFile.path}:12:9)\n` +
        `    at processTicksAndRejections (node:internal/process/task_queues:95:5)`
    });
  }
  if (pyFile) {
    presets.push({
      id: "repo-py-trace",
      label: `Python KeyError in ${pyFile.path.split("/").pop()}`,
      title: `KeyError during request handling in ${pyFile.path}`,
      description: "Sample Python traceback mapped against your active repository.",
      stackTrace:
        `Traceback (most recent call last):\n` +
        `  File "${pyFile.path}", line 15, in handle\n` +
        `    value = payload["missing_key"]\n` +
        `KeyError: 'missing_key'`
    });
  }
  if (goFile) {
    presets.push({
      id: "repo-go-trace",
      label: `Go nil panic in ${goFile.path.split("/").pop()}`,
      title: `Nil pointer dereference in ${goFile.path}`,
      description: "Sample Go panic mapped against your active repository.",
      stackTrace:
        `panic: runtime error: invalid memory address or nil pointer dereference\n` +
        `goroutine 1 [running]:\n` +
        `${goFile.path}:18 +0x1a\n` +
        `/usr/local/go/src/net/http/server.go:2938 +0x240`
    });
  }

  if (presets.length === 0) {
    presets.push({
      id: "generic-node",
      label: "Sample Node.js TypeError",
      title: "Unhandled undefined property access",
      description: "Generic sample traceback to exercise frame parsing.",
      stackTrace:
        "TypeError: Cannot read properties of undefined (reading 'emit')\n" +
        "    at Object.emit (src/index.ts:7:9)\n" +
        "    at run (src/app.ts:12:3)"
    });
  }
  return presets;
}

export function buildAiFixPrompt(params: {
  repoKey: string;
  commitSha: string;
  title: string;
  stackTrace: string;
  culpritFile: string;
  crashLine: number;
  fileContent: string;
  errorCategory?: string;
}): string {
  const focused = params.fileContent
    ? buildFocusedFileContext(params.fileContent, params.crashLine, 40)
    : "(source file content unavailable in memory)";

  return [
    `Fix the following bug in ${params.repoKey} (pinned commit: ${params.commitSha}).`,
    "",
    `Bug Title: ${params.title || "Runtime failure"}`,
    params.errorCategory ? `Detected Category: ${params.errorCategory}` : "",
    "",
    "Stack Trace:",
    "```",
    params.stackTrace.trim().slice(0, 1800),
    "```",
    "",
    `Focused Source (${params.culpritFile}, around line ${params.crashLine}):`,
    "```",
    focused,
    "```",
    "",
    "Instructions:",
    `1. Explain the root cause in 2 sentences citing exact lines in ${params.culpritFile}.`,
    `2. Output a minimal unified diff starting with \`--- a/${params.culpritFile}\` and \`+++ b/${params.culpritFile}\`.`,
    "3. Include one targeted regression test covering the failing input."
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function exportCasesMarkdown(repoKey: string, cases: DebugCaseItem[]): string {
  const header = `# Bug Resolution Report — ${repoKey}\n\nTotal Cases: ${cases.length}\n`;
  if (cases.length === 0) return header + "\nNo cases recorded yet.\n";

  const statusLabels: Record<DebugCaseStatus, string> = {
    triaged: "Triaged",
    investigating: "Investigating",
    patch_ready: "Patch Ready",
    resolved: "Resolved"
  };

  const rows = cases.map(
    (c, i) =>
      `## ${i + 1}. ${c.title}\n` +
      `- **Status:** ${statusLabels[c.status]}\n` +
      `- **Severity:** ${c.severity}\n` +
      `- **Source:** ${c.sourceType}${c.issueNumber ? ` (#${c.issueNumber})` : ""}\n` +
      (c.culpritFile
        ? `- **Culprit:** \`${c.culpritFile}${c.startLine ? `:${c.startLine}` : ""}\`\n`
        : "") +
      (c.errorCategory ? `- **Category:** ${c.errorCategory}\n` : "") +
      `\n${c.summary}\n` +
      (c.notes ? `\n**Notes:** ${c.notes}\n` : "") +
      (c.candidatePatch?.diff ? `\n\`\`\`diff\n${c.candidatePatch.diff}\n\`\`\`\n` : "")
  );

  return `${header}\n${rows.join("\n---\n\n")}`;
}
