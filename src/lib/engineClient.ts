import { getTriageFromIndexedDB, saveTriageToIndexedDB } from "@/lib/browserIndexCache";

/**
 * Client for the optional RepoPilot Python AST / Tree-sitter / SQLite FTS5 / LibCST backend.
 * Probes NEXT_PUBLIC_PYTHON_ENGINE_URL (default http://127.0.0.1:8000) with a 1000ms timeout
 * and gracefully returns null when offline (e.g., Vercel Free Tier) so callers fall back cleanly.
 */

export interface PythonEngineSymbol {
  name: string;
  qualified_name: string;
  kind: "function" | "async_function" | "class" | "method" | "interface";
  language: string;
  file_path: string;
  start_line: number;
  end_line: number;
  signature: string;
  calls: string[];
}

export interface PythonEngineSearchHit {
  file_path: string;
  symbol_name: string;
  line_number: number;
  snippet: string;
  score: number;
}

export interface PythonEngineMappedFrame {
  file_path: string;
  crash_line: number;
  function_name: string;
  enclosing_symbol: PythonEngineSymbol | null;
  source_snippet: string;
}

export interface PythonEnginePatchResult {
  file_path: string;
  unified_diff: string;
  syntax_valid: boolean;
  error: string | null;
}

export interface PythonEngineIndexSummary {
  repo_path: string;
  file_count: number;
  symbol_count: number;
  languages: Record<string, number>;
  symbols: PythonEngineSymbol[];
}

export function getPythonEngineBaseUrl(): string {
  const configured =
    typeof process !== "undefined" ? process.env.NEXT_PUBLIC_PYTHON_ENGINE_URL : undefined;
  return (configured && configured.trim() ? configured.trim() : "http://127.0.0.1:8000").replace(
    /\/+$/,
    ""
  );
}

function shouldSkipLoopbackProbe(baseUrl: string): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location?.hostname || "";
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const targetsLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(baseUrl);
  return !isLocalHost && targetsLoopback;
}

export async function probePythonEngineHealth(timeoutMs = 1000): Promise<boolean> {
  if (typeof fetch === "undefined") return false;
  const baseUrl = getPythonEngineBaseUrl();
  if (shouldSkipLoopbackProbe(baseUrl)) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: "GET",
      signal: controller.signal
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return Boolean(data && data.status === "ok");
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export class PythonEngineHttpError extends Error {
  public readonly status: number;
  public readonly endpoint: string;
  public readonly detail: string;

  constructor(endpoint: string, status: number, detail: string) {
    super(`Python engine ${endpoint} failed (HTTP ${status}): ${detail}`);
    this.name = "PythonEngineHttpError";
    this.status = status;
    this.endpoint = endpoint;
    this.detail = detail;
  }
}

export interface PythonEngineResponse<T> {
  data: T | null;
  status?: number;
  error?: string;
  networkError?: boolean;
}

let lastPythonEngineError: string | null = null;

export function getLastPythonEngineError(): string | null {
  return lastPythonEngineError;
}

async function readErrorDetail(res: Response, fallback: string): Promise<string> {
  try {
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const json = await res.json();
      if (json && typeof json === "object") {
        const msg = (json as any).detail || (json as any).error || (json as any).message;
        if (typeof msg === "string" && msg.trim()) return msg.trim();
      }
    } else {
      const text = (await res.text()).trim();
      if (text) return text.slice(0, 300);
    }
  } catch {
    // Fall back to default message
  }
  return fallback;
}

export async function postPythonEngineDetailed<T>(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs = 5000
): Promise<PythonEngineResponse<T>> {
  if (typeof fetch === "undefined") {
    return { data: null, error: "Fetch API unavailable.", networkError: true };
  }
  const baseUrl = getPythonEngineBaseUrl();
  if (shouldSkipLoopbackProbe(baseUrl)) {
    return { data: null, error: "Loopback Python engine skipped on remote host.", networkError: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      const detail = await readErrorDetail(res, `HTTP ${res.status}`);
      lastPythonEngineError = `${endpoint} returned HTTP ${res.status}: ${detail}`;
      return { data: null, status: res.status, error: detail, networkError: false };
    }
    lastPythonEngineError = null;
    return { data: (await res.json()) as T, status: res.status };
  } catch (err: any) {
    const msg = err?.name === "AbortError" ? `Request timed out after ${timeoutMs}ms` : err?.message || "Network error";
    lastPythonEngineError = msg;
    return { data: null, error: msg, networkError: true };
  } finally {
    clearTimeout(timer);
  }
}

async function postPythonEngine<T>(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs = 5000
): Promise<T | null> {
  const result = await postPythonEngineDetailed<T>(endpoint, payload, timeoutMs);
  return result.data;
}

export async function indexWithPythonEngine(
  repoPath: string
): Promise<PythonEngineIndexSummary | null> {
  return postPythonEngine<PythonEngineIndexSummary>("/index", { repo_path: repoPath });
}

export async function searchWithPythonEngine(
  repoPath: string,
  query: string,
  options?: { language?: string; pathPrefix?: string; limit?: number }
): Promise<PythonEngineSearchHit[] | null> {
  return postPythonEngine<PythonEngineSearchHit[]>("/search", {
    repo_path: repoPath,
    query,
    language: options?.language,
    path_prefix: options?.pathPrefix,
    limit: options?.limit ?? 20
  });
}

export async function traceWithPythonEngine(
  repoPath: string,
  traceback: string
): Promise<PythonEngineMappedFrame[] | null> {
  return postPythonEngine<PythonEngineMappedFrame[]>("/trace", {
    repo_path: repoPath,
    traceback
  });
}

export async function patchWithPythonEngine(params: {
  filePath: string;
  originalSource: string;
  targetFunc: string;
  replacementCode: string;
  mode?: "replace" | "guard";
}): Promise<PythonEnginePatchResult | null> {
  return postPythonEngine<PythonEnginePatchResult>("/patch", {
    file_path: params.filePath,
    original_source: params.originalSource,
    target_func: params.targetFunc,
    replacement_code: params.replacementCode,
    mode: params.mode ?? "replace"
  });
}

// ---------------------------------------------------------------------------
// Open-Source & GSoC Issue Triage + PR Intelligence
// ---------------------------------------------------------------------------

export interface IssueTriageItem {
  number: number;
  title: string;
  html_url: string;
  state: string;
  labels: string[];
  created_at: string;
  updated_at: string;
  comments_count: number;
  severity: "critical" | "medium" | "low";
  difficulty: "beginner" | "intermediate" | "advanced";
  has_traceback: boolean;
  claimability: "unclaimed" | "stale_pr" | "active_pr";
  body_preview: string;
}

export interface ReviewCommentInsight {
  author: string;
  body: string;
  path: string | null;
  created_at: string;
  html_url: string;
}

export interface LinkedPRSummary {
  number: number;
  title: string;
  state: string;
  html_url: string;
  author: string;
  updated_at: string;
  is_stale: boolean;
  review_comments: ReviewCommentInsight[];
}

export interface IssueInvestigationReport {
  issue: IssueTriageItem;
  extracted_traceback: string | null;
  mapped_frames: PythonEngineMappedFrame[];
  linked_prs: LinkedPRSummary[];
  pr_draft_markdown: string;
}

export class GitHubTriageRateLimitError extends Error {
  public resetAt?: string;
  constructor(message: string, resetAt?: string) {
    super(message);
    this.name = "GitHubTriageRateLimitError";
    this.resetAt = resetAt;
  }
}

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

export function parseGitHubOwnerRepo(repoUrl: string): { owner: string; repo: string } | null {
  const cleaned = repoUrl.trim();
  const httpsMatch = cleaned.match(
    /^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i
  );
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }
  const slugMatch = cleaned.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (slugMatch) {
    return { owner: slugMatch[1], repo: slugMatch[2] };
  }
  return null;
}

export function extractTracebackFromMarkdown(body: string): string | null {
  if (!body || !body.trim()) return null;
  const lines = body.split(/\r?\n/);
  const extracted: string[] = [];
  let inPyTrace = false;
  let inGoPanic = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      if ((inPyTrace || inGoPanic) && extracted.length > 0) break;
      continue;
    }
    if (
      line.includes("Traceback (most recent call last):") ||
      line.includes("During handling of the above exception") ||
      line.includes("The above exception was the direct cause")
    ) {
      inPyTrace = true;
      extracted.push(line);
      continue;
    }
    if (/File\s+"[^"]+",\s+line\s+\d+/.test(line)) {
      inPyTrace = true;
      extracted.push(line);
      continue;
    }
    if (inPyTrace) {
      if (
        trimmed &&
        (line.startsWith(" ") ||
          line.startsWith("\t") ||
          /^[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception):/.test(trimmed))
      ) {
        extracted.push(line);
        if (/^[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception):/.test(trimmed)) {
          inPyTrace = false;
        }
        continue;
      }
      inPyTrace = false;
    }
    // Go panic header + stack lines
    if (trimmed.startsWith("panic:") || trimmed.startsWith("goroutine ")) {
      inGoPanic = true;
      extracted.push(line);
      continue;
    }
    if (inGoPanic && (/\.go:\d+/.test(line) || /\([^)]*\)$/.test(trimmed))) {
      extracted.push(line);
      continue;
    }
    if (inGoPanic && !trimmed) {
      inGoPanic = false;
    }
    // Rust panic lines
    if (trimmed.startsWith("thread '") && trimmed.includes("panicked at")) {
      extracted.push(line);
      continue;
    }
    if (/\.rs:\d+(?::\d+)?/.test(line) && (trimmed.startsWith("at ") || /^\d+:/.test(trimmed))) {
      extracted.push(line);
      continue;
    }
    // JS/TS/Java error headers + frames + TS compiler errors
    if (
      /^(?:Uncaught\s+)?(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|Error|AssertionError|AggregateError|RuntimeException|NullPointerException):/.test(
        trimmed
      )
    ) {
      extracted.push(line);
      continue;
    }
    if (/\bat\s+(?:[^\s(]+\s+\()?[^:()\s]+:\d+(?::\d+)?\)?/.test(line)) {
      extracted.push(line);
      continue;
    }
    if (/^[a-zA-Z0-9_./\\-]+\.tsx?\(\d+,\d+\):\s*error\s+TS\d+:/i.test(trimmed)) {
      extracted.push(line);
      continue;
    }
  }

  return extracted.length > 0 ? extracted.join("\n").trim() : null;
}

function classifyIssue(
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

function getBrowserGitHubToken(explicit?: string): string | undefined {
  if (explicit && explicit.trim()) return explicit.trim();
  if (typeof window !== "undefined") {
    try {
      const tok = sessionStorage.getItem("REPOPILOT_GH_TOKEN");
      if (tok && tok.trim()) return tok.trim();
    } catch {
      // Ignore storage access failures
    }
  }
  return undefined;
}

export const SAMPLE_SWR_TRIAGE: IssueTriageItem[] = [
  {
    number: 2891,
    title: "useSWRHandler throws undefined key error when serialize() returns empty string",
    html_url: "https://github.com/vercel/swr/issues/2891",
    state: "open",
    labels: ["bug", "good first issue"],
    created_at: "2026-11-18T10:00:00Z",
    updated_at: "2026-12-01T14:20:00Z",
    comments_count: 4,
    severity: "critical",
    difficulty: "beginner",
    has_traceback: true,
    claimability: "stale_pr",
    body_preview:
      "When passing a throwing key function to useSWR, serialize() catches and returns '' which triggers an unexpected cache miss."
  },
  {
    number: 2884,
    title: "Add TypeScript return type JSDoc examples for useSWRImmutable",
    html_url: "https://github.com/vercel/swr/issues/2884",
    state: "open",
    labels: ["documentation", "good first issue"],
    created_at: "2026-11-12T08:30:00Z",
    updated_at: "2026-11-29T09:15:00Z",
    comments_count: 1,
    severity: "low",
    difficulty: "beginner",
    has_traceback: false,
    claimability: "unclaimed",
    body_preview: "Clarify immutable revalidation options in JSDoc comments."
  },
  {
    number: 2870,
    title: "Race condition in concurrent mutate() calls during focus revalidation",
    html_url: "https://github.com/vercel/swr/issues/2870",
    state: "open",
    labels: ["bug", "concurrency"],
    created_at: "2026-11-02T11:00:00Z",
    updated_at: "2026-12-03T16:40:00Z",
    comments_count: 7,
    severity: "critical",
    difficulty: "advanced",
    has_traceback: true,
    claimability: "active_pr",
    body_preview:
      "Concurrent optimistic mutate() interleaved with focus revalidation overwrites newer data."
  }
];

export function getSampleInvestigationReport(issueNumber: number): IssueInvestigationReport {
  const issue = SAMPLE_SWR_TRIAGE.find((i) => i.number === issueNumber) || SAMPLE_SWR_TRIAGE[0];
  const tb =
    "TypeError: Cannot read properties of undefined (reading 'data')\n" +
    "    at useSWRHandler (src/core/use-swr.ts:127:28)\n" +
    "    at serialize (src/core/serialize.ts:18:11)";

  const linkedPrs: LinkedPRSummary[] =
    issue.number === 2891
      ? [
          {
            number: 2902,
            title: "fix: guard empty serialized key in useSWRHandler",
            state: "open",
            html_url: "https://github.com/vercel/swr/pull/2902",
            author: "oss-dev-42",
            updated_at: "2026-11-05T12:00:00Z",
            is_stale: true,
            review_comments: [
              {
                author: "shuding",
                body: "Good catch, but please also add a regression test in test/use-swr-key.test.tsx verifying throwing key functions don't hit cache.get('').",
                path: "src/core/use-swr.ts",
                created_at: "2026-11-06T09:10:00Z",
                html_url: "https://github.com/vercel/swr/pull/2902#discussion_r101"
              }
            ]
          }
        ]
      : [];

  return {
    issue,
    extracted_traceback: issue.has_traceback ? tb : null,
    mapped_frames: issue.has_traceback
      ? [
          {
            file_path: "src/core/use-swr.ts",
            crash_line: 127,
            function_name: "useSWRHandler",
            enclosing_symbol: {
              name: "useSWRHandler",
              qualified_name: "useSWRHandler",
              kind: "function",
              language: "typescript",
              file_path: "src/core/use-swr.ts",
              start_line: 118,
              end_line: 136,
              signature:
                "export const useSWRHandler = <Data = any, Error = any>(_key: Key, fetcher, config)",
              calls: ["serialize", "cache.get"]
            },
            source_snippet:
              "125:   const [key, fnArg] = serialize(_key)\n" +
              "126:   const [{ data, error, isValidating }, setState] = useStateWithDeps(\n" +
              "127:     useCallback(() => {\n" +
              "128:       const cached = cache.get(key)\n" +
              "129:       return { data: cached?.data ?? fallbackData, error: cached?.error }"
          }
        ]
      : [],
    linked_prs: linkedPrs,
    pr_draft_markdown:
      `## Summary\nFixes #${issue.number}\n\n` +
      `Addresses **${issue.title}**.\n\n` +
      `### Root Cause\n- \`src/core/use-swr.ts:127\` inside \`useSWRHandler\`\n\n` +
      `### Regression Test Checklist\n- [ ] Add unit test reproducing #${issue.number}\n- [ ] Verify existing test suite passes`
  };
}

export async function triageIssues(
  repoUrl: string,
  githubToken?: string,
  options?: { sampleMode?: boolean; forceRefresh?: boolean }
): Promise<IssueTriageItem[]> {
  if (options?.sampleMode) {
    return SAMPLE_SWR_TRIAGE;
  }

  const token = getBrowserGitHubToken(githubToken);
  const engineOnline = await probePythonEngineHealth(1000);
  if (engineOnline) {
    const pyRes = await postPythonEngineDetailed<IssueTriageItem[]>(
      "/issues/triage",
      {
        repo_url: repoUrl,
        github_token: token ?? null,
        force_refresh: Boolean(options?.forceRefresh)
      },
      12000
    );
    if (pyRes.data) return pyRes.data;
    if (!pyRes.networkError && pyRes.status) {
      if (pyRes.status === 429) {
        throw new GitHubTriageRateLimitError(
          pyRes.error ||
            "GitHub API rate limit exceeded. Add an optional GitHub PAT in Settings to raise your quota."
        );
      }
      throw new PythonEngineHttpError(
        "/issues/triage",
        pyRes.status,
        pyRes.error || `HTTP ${pyRes.status}`
      );
    }
  }

  const parsed = parseGitHubOwnerRepo(repoUrl);
  if (!parsed) {
    throw new Error("Invalid GitHub repository URL.");
  }

  if (!options?.forceRefresh) {
    const cached = await getTriageFromIndexedDB<IssueTriageItem>(parsed.owner, parsed.repo);
    if (cached) {
      return cached;
    }
  }

  const useProxy = typeof window !== "undefined";
  const headers: Record<string, string> = useProxy ? {} : { Accept: "application/vnd.github+json" };
  if (token) {
    if (useProxy) {
      headers["x-github-token"] = token;
    } else {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const targetUrl = useProxy
    ? `/api/github/issues?owner=${encodeURIComponent(parsed.owner)}&repo=${encodeURIComponent(parsed.repo)}${options?.forceRefresh ? "&refresh=1" : ""}`
    : `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/issues?state=open&per_page=30&sort=updated`;

  const res = await fetch(targetUrl, { headers });

  if (res.status === 403 || res.status === 429) {
    const resetHdr = res.headers.get("x-ratelimit-reset");
    const resetAt = resetHdr ? new Date(parseInt(resetHdr, 10) * 1000).toISOString() : undefined;
    const detail = await readErrorDetail(
      res,
      "GitHub API rate limit exceeded (60 req/hr unauthenticated). Add an optional GitHub PAT in Settings to raise your quota to 5,000 req/hr."
    );
    throw new GitHubTriageRateLimitError(detail, resetAt);
  }

  if (!res.ok) {
    const detail = await readErrorDetail(res, `HTTP ${res.status}`);
    throw new Error(`Failed to fetch issues from GitHub (HTTP ${res.status}): ${detail}`);
  }

  const rawItems = await res.json();
  if (!Array.isArray(rawItems)) return [];

  const items: IssueTriageItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object" || "pull_request" in raw) continue;
    const labels: string[] = Array.isArray(raw.labels)
      ? raw.labels.map((l: any) => (typeof l === "string" ? l : l?.name)).filter(Boolean)
      : [];
    const title = String(raw.title || "");
    const body = String(raw.body || "");
    const meta = classifyIssue(labels, title, body);
    items.push({
      number: Number(raw.number),
      title,
      html_url: String(raw.html_url || ""),
      state: String(raw.state || "open"),
      labels,
      created_at: String(raw.created_at || ""),
      updated_at: String(raw.updated_at || ""),
      comments_count: Number(raw.comments || 0),
      ...meta,
      claimability: "unclaimed",
      body_preview: body.replace(/\s+/g, " ").trim().slice(0, 220)
    });
  }

  await saveTriageToIndexedDB(parsed.owner, parsed.repo, items);
  return items;
}

export async function investigateIssue(
  repoUrl: string,
  issueNumber: number,
  options?: {
    localRepoPath?: string;
    githubToken?: string;
    sampleMode?: boolean;
    cachedIssue?: IssueTriageItem;
  }
): Promise<IssueInvestigationReport> {
  if (options?.sampleMode) {
    return getSampleInvestigationReport(issueNumber);
  }

  const token = getBrowserGitHubToken(options?.githubToken);
  const engineOnline = await probePythonEngineHealth(1000);
  if (engineOnline) {
    const pyRes = await postPythonEngineDetailed<IssueInvestigationReport>(
      `/issues/${issueNumber}/investigate`,
      {
        repo_url: repoUrl,
        local_repo_path: options?.localRepoPath ?? null,
        github_token: token ?? null
      },
      15000
    );
    if (pyRes.data) return pyRes.data;
    if (!pyRes.networkError && pyRes.status) {
      if (pyRes.status === 429) {
        throw new GitHubTriageRateLimitError(
          pyRes.error ||
            "GitHub API rate limit exceeded while loading issue details. Add an optional GitHub PAT in Settings."
        );
      }
      throw new PythonEngineHttpError(
        `/issues/${issueNumber}/investigate`,
        pyRes.status,
        pyRes.error || `HTTP ${pyRes.status}`
      );
    }
  }

  const parsed = parseGitHubOwnerRepo(repoUrl);
  if (!parsed) {
    throw new Error("Invalid GitHub repository URL.");
  }

  const useProxy = typeof window !== "undefined";
  const headers: Record<string, string> = useProxy ? {} : { Accept: "application/vnd.github+json" };
  if (token) {
    if (useProxy) {
      headers["x-github-token"] = token;
    } else {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let rawIssue: any;
  let proxyLinkedPrs: Array<{ pr: any; reviewComments: any[] }> | null = null;

  if (useProxy) {
    const proxyRes = await fetch(
      `/api/github/issues?owner=${encodeURIComponent(parsed.owner)}&repo=${encodeURIComponent(parsed.repo)}&issue=${issueNumber}`,
      { headers }
    );
    if (proxyRes.status === 403 || proxyRes.status === 429) {
      const detail = await readErrorDetail(
        proxyRes,
        "GitHub API rate limit exceeded while loading issue details. Add an optional GitHub PAT in Settings."
      );
      throw new GitHubTriageRateLimitError(detail);
    }
    if (!proxyRes.ok) {
      const detail = await readErrorDetail(proxyRes, `HTTP ${proxyRes.status}`);
      throw new Error(`Failed to fetch issue #${issueNumber} (HTTP ${proxyRes.status}): ${detail}`);
    }
    const payload = await proxyRes.json();
    rawIssue = payload?.issue ?? payload;
    proxyLinkedPrs = Array.isArray(payload?.linkedPrs) ? payload.linkedPrs : [];
  } else {
    const issueRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/issues/${issueNumber}`,
      { headers }
    );
    if (issueRes.status === 403 || issueRes.status === 429) {
      const detail = await readErrorDetail(
        issueRes,
        "GitHub API rate limit exceeded while loading issue details. Add an optional GitHub PAT in Settings."
      );
      throw new GitHubTriageRateLimitError(detail);
    }
    if (!issueRes.ok) {
      const detail = await readErrorDetail(issueRes, `HTTP ${issueRes.status}`);
      throw new Error(`Failed to fetch issue #${issueNumber} (HTTP ${issueRes.status}): ${detail}`);
    }
    rawIssue = await issueRes.json();
  }
  const labels: string[] = Array.isArray(rawIssue.labels)
    ? rawIssue.labels.map((l: any) => (typeof l === "string" ? l : l?.name)).filter(Boolean)
    : [];
  const title = String(rawIssue.title || options?.cachedIssue?.title || "");
  const body = String(rawIssue.body || "");
  const meta = classifyIssue(labels, title, body);
  const extractedTraceback = extractTracebackFromMarkdown(body);

  const issueItem: IssueTriageItem = {
    number: Number(rawIssue.number || issueNumber),
    title,
    html_url: String(rawIssue.html_url || ""),
    state: String(rawIssue.state || "open"),
    labels,
    created_at: String(rawIssue.created_at || ""),
    updated_at: String(rawIssue.updated_at || ""),
    comments_count: Number(rawIssue.comments || 0),
    ...meta,
    claimability: "unclaimed",
    body_preview: body.replace(/\s+/g, " ").trim().slice(0, 220)
  };

  // Lazy linked PRs + review comments fetch
  const linkedPrs: LinkedPRSummary[] = [];
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

  const mapReviewComments = (rawComments: unknown): ReviewCommentInsight[] => {
    if (!Array.isArray(rawComments)) return [];
    return rawComments.map((c: any) => ({
      author: String(c?.user?.login || "reviewer"),
      body: String(c?.body || ""),
      path: c?.path ? String(c.path) : null,
      created_at: String(c?.created_at || ""),
      html_url: String(c?.html_url || "")
    }));
  };

  if (proxyLinkedPrs) {
    for (const entry of proxyLinkedPrs) {
      const pr = entry?.pr;
      if (!pr || typeof pr !== "object") continue;
      const prUpdated = String(pr.updated_at || "");
      const updatedMs = Date.parse(prUpdated);
      const isStale =
        pr.state === "open" && !Number.isNaN(updatedMs) && Date.now() - updatedMs > fourteenDaysMs;
      linkedPrs.push({
        number: Number(pr.number),
        title: String(pr.title || ""),
        state: String(pr.state || "open"),
        html_url: String(pr.html_url || ""),
        author: String(pr?.user?.login || "unknown"),
        updated_at: prUpdated,
        is_stale: isStale,
        review_comments: mapReviewComments(entry.reviewComments)
      });
    }
  } else {
    try {
      const searchRes = await fetch(
        `https://api.github.com/search/issues?q=repo:${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}+type:pr+${issueNumber}&per_page=5`,
        { headers }
      );
      if (searchRes.ok) {
        const searchData = await searchRes.json();
        const prItems = Array.isArray(searchData?.items) ? searchData.items : [];

        for (let i = 0; i < Math.min(prItems.length, 5); i++) {
          const pr = prItems[i];
          if (!pr || typeof pr !== "object") continue;
          const prUpdated = String(pr.updated_at || "");
          const updatedMs = Date.parse(prUpdated);
          const isStale =
            pr.state === "open" &&
            !Number.isNaN(updatedMs) &&
            Date.now() - updatedMs > fourteenDaysMs;

          let reviewComments: ReviewCommentInsight[] = [];
          if (i < 2) {
            try {
              const cRes = await fetch(
                `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/pulls/${pr.number}/comments?per_page=10`,
                { headers }
              );
              if (cRes.ok) {
                reviewComments = mapReviewComments(await cRes.json());
              }
            } catch {
              // Optional review comment fetch
            }
          }

          linkedPrs.push({
            number: Number(pr.number),
            title: String(pr.title || ""),
            state: String(pr.state || "open"),
            html_url: String(pr.html_url || ""),
            author: String(pr?.user?.login || "unknown"),
            updated_at: prUpdated,
            is_stale: isStale,
            review_comments: reviewComments
          });
        }
      }
    } catch {
      // Non-fatal if PR search fails
    }
  }

  const openPrs = linkedPrs.filter((p) => p.state === "open");
  if (openPrs.some((p) => !p.is_stale)) {
    issueItem.claimability = "active_pr";
  } else if (openPrs.length > 0) {
    issueItem.claimability = "stale_pr";
  }

  const prDraft =
    `## Summary\nFixes #${issueItem.number}\n\n` +
    `Addresses **${issueItem.title}** (\`severity: ${issueItem.severity}\`, \`difficulty: ${issueItem.difficulty}\`).\n\n` +
    `### Prior PR Context\n` +
    (linkedPrs.length > 0
      ? linkedPrs
          .map((p) => `- #${p.number} (${p.state}${p.is_stale ? ", stale >14d" : ""}): ${p.title}`)
          .join("\n")
      : "- No prior linked PRs detected.") +
    `\n\n### Regression Test Checklist\n- [ ] Add unit test reproducing #${issueItem.number}\n- [ ] Verify lint, typecheck, and test suite pass`;

  return {
    issue: issueItem,
    extracted_traceback: extractedTraceback,
    mapped_frames: [],
    linked_prs: linkedPrs,
    pr_draft_markdown: prDraft
  };
}
