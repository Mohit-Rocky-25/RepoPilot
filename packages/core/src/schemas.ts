import { z } from "zod";

const GITHUB_SEGMENT_RE = /^[a-zA-Z0-9_.-]{1,100}$/;

export interface ParsedGitHubRepoTarget {
  owner: string;
  repo: string;
  normalizedUrl: string;
  ref?: string;
  subpath?: string;
}

function safeDecodeSegment(seg: string): string | null {
  try {
    const decoded = decodeURIComponent(seg);
    if (!decoded || decoded.includes("\0") || decoded.includes("\\")) return null;
    if (decoded === "." || decoded === ".." || decoded.includes("..")) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Parses any valid GitHub link format into structured target coordinates
 * (`owner`, `repo`, `normalizedUrl`, plus optional `ref` and `subpath` from
 * `/tree/<ref>/<subpath>` or `/blob/<ref>/<subpath>` URLs) while enforcing
 * strict SSRF host validation (github.com over HTTPS only).
 */
export function parseGitHubRepoTarget(raw: string): ParsedGitHubRepoTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject dangerous schemes or non-GitHub protocols immediately
  if (
    /^(?:http|file|javascript|data|ftp|ws|wss):/i.test(trimmed) &&
    !/^https:\/\//i.test(trimmed)
  ) {
    return null;
  }

  let owner: string | undefined;
  let repo: string | undefined;
  let ref: string | undefined;
  let subpath: string | undefined;

  // 1. SSH format: git@github.com:owner/repo(.git)
  const sshMatch = trimmed.match(/^git@github\.com:([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?\/?$/i);
  if (sshMatch) {
    owner = sshMatch[1];
    repo = sshMatch[2];
  } else if (/^https:\/\//i.test(trimmed) || /^github\.com\//i.test(trimmed)) {
    // 2. HTTPS or host-prefixed GitHub URL (with optional /tree/..., /blob/..., ?query, #hash)
    const candidate = /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
        return null;
      }
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length < 2) return null;
      owner = parts[0];
      repo = parts[1].replace(/\.git$/i, "");

      if ((parts[2] === "tree" || parts[2] === "blob") && parts.length >= 4) {
        const decodedRef = safeDecodeSegment(parts[3]);
        if (decodedRef && /^[a-zA-Z0-9_.-]{1,128}$/.test(decodedRef)) {
          ref = decodedRef;
          if (parts.length >= 5) {
            const decodedSubParts: string[] = [];
            let validSub = true;
            for (const rawSeg of parts.slice(4)) {
              const decodedSeg = safeDecodeSegment(rawSeg);
              if (!decodedSeg || decodedSeg.includes("/")) {
                validSub = false;
                break;
              }
              decodedSubParts.push(decodedSeg);
            }
            if (validSub && decodedSubParts.length > 0) {
              subpath = decodedSubParts.join("/");
            }
          }
        }
      }
    } catch {
      return null;
    }
  } else if (!trimmed.includes("://") && !trimmed.includes(":")) {
    // 3. Shorthand owner/repo (no scheme/host)
    const clean = trimmed.split(/[?#]/)[0].replace(/^\/+|\/+$/g, "");
    const parts = clean.split("/");
    if (parts.length === 2) {
      owner = parts[0];
      repo = parts[1].replace(/\.git$/i, "");
    }
  }

  if (!owner || !repo) return null;
  if (owner === "." || owner === ".." || repo === "." || repo === "..") return null;
  if (owner.includes("..") || repo.includes("..")) return null;
  if (!GITHUB_SEGMENT_RE.test(owner) || !GITHUB_SEGMENT_RE.test(repo)) return null;

  const target: ParsedGitHubRepoTarget = {
    owner,
    repo,
    normalizedUrl: `https://github.com/${owner}/${repo}`
  };
  if (ref) target.ref = ref;
  if (subpath) target.subpath = subpath;
  return target;
}

/**
 * Normalizes any valid GitHub link format into https://github.com/owner/repo
 * while enforcing strict SSRF host validation (github.com only).
 * Supported inputs:
 * - https://github.com/owner/repo(.git)
 * - https://github.com/owner/repo/tree/branch/subpath
 * - https://github.com/owner/repo/blob/branch/file
 * - https://github.com/owner/repo?tab=...#readme
 * - github.com/owner/repo
 * - git@github.com:owner/repo.git
 * - owner/repo
 */
export function normalizeGitHubRepoInput(raw: string): string | null {
  return parseGitHubRepoTarget(raw)?.normalizedUrl ?? null;
}

/**
 * Strict GitHub URL schema accepting HTTPS, SSH, tree/blob, and owner/repo shorthand links.
 */
export const GitHubUrlSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const normalized = normalizeGitHubRepoInput(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Must be a valid GitHub repository link (e.g., https://github.com/owner/repo, git@github.com:owner/repo.git, or owner/repo)"
      });
      return z.NEVER;
    }
    return normalized;
  });

export const RepoUrlSchema = z.union([
  GitHubUrlSchema,
  z
    .string()
    .trim()
    .regex(
      /^local:\/\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/,
      "Must be a valid local workspace identifier (e.g. local://workspace/project)"
    )
]);

export const RepositoryOwnershipSchema = z.object({
  isOwner: z.boolean(),
  accessLevel: z.enum(["admin", "write", "read", "public"]),
  authenticatedUser: z.string().optional(),
  isPrivate: z.boolean()
});

export type RepositoryOwnership = z.infer<typeof RepositoryOwnershipSchema>;

export const RepositoryReferenceSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  url: RepoUrlSchema,
  fullName: z.string().min(1),
  defaultBranch: z.string().default("main"),
  selectedRevision: z.string().optional(),
  stars: z.number().nonnegative().optional(),
  forks: z.number().nonnegative().optional(),
  description: z.string().nullable().optional(),
  primaryLanguage: z.string().nullable().optional(),
  openIssuesCount: z.number().nonnegative().optional(),
  license: z.string().nullable().optional(),
  isLocal: z.boolean().optional(),
  visibility: z.enum(["public", "private"]).optional(),
  ownerType: z.string().optional(),
  ownership: RepositoryOwnershipSchema.optional()
});

export const RepositoryRevisionSchema = z.object({
  commitSha: z.string().min(7),
  treeSha: z.string().min(7),
  author: z.string(),
  date: z.string(),
  message: z.string()
});

export const RepositoryFileSchema = z.object({
  path: z.string().min(1),
  size: z.number().nonnegative(),
  type: z.enum(["blob", "tree"]),
  sha: z.string().min(7),
  language: z.string().optional(),
  extension: z.string().optional(),
  isBinary: z.boolean().default(false),
  lineCount: z.number().nonnegative().optional(),
  content: z.string().optional()
});

export const IndexedSymbolSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  kind: z.enum([
    "function",
    "method",
    "class",
    "interface",
    "type",
    "variable",
    "constant",
    "import",
    "export"
  ]),
  filePath: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  signature: z.string().optional(),
  docstring: z.string().optional(),
  confidence: z.enum(["ast", "heuristic"]).optional()
});

export const SourceReferenceSchema = z.object({
  repoKey: z.string(),
  commitSha: z.string().min(7),
  filePath: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  codeSnippet: z.string(),
  url: z.string().url().optional()
});

export const SearchQuerySchema = z.object({
  query: z.string().min(1),
  type: z.enum(["text", "symbol", "path", "all"]).default("all"),
  pathPrefix: z.string().optional(),
  language: z.string().optional(),
  caseSensitive: z.boolean().default(false),
  limit: z.number().int().positive().max(100).default(30)
});

export const SearchResultSchema = z.object({
  filePath: z.string(),
  lineNumber: z.number().int().positive(),
  matchType: z.enum(["exact", "symbol", "path", "fuzzy"]),
  previewText: z.string(),
  symbolKind: z.string().optional(),
  score: z.number()
});

export const AnalysisStatusSchema = z.enum([
  "idle",
  "queued",
  "fetching_metadata",
  "fetching_tree",
  "indexing_symbols",
  "analyzing_architecture",
  "completed",
  "failed"
]);

export const AnalysisJobSchema = z.object({
  id: z.string(),
  repoKey: z.string(),
  commitSha: z.string(),
  status: AnalysisStatusSchema,
  progressPercent: z.number().min(0).max(100),
  totalFiles: z.number().int().nonnegative().default(0),
  indexedFiles: z.number().int().nonnegative().default(0),
  symbolsCount: z.number().int().nonnegative().default(0),
  errorMessage: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const CodeQuestionSchema = z.object({
  repoKey: z.string(),
  commitSha: z.string(),
  question: z.string().min(3),
  targetFilePath: z.string().optional()
});

export const EvidenceSchema = z.object({
  sourceReference: SourceReferenceSchema,
  relevanceScore: z.number().min(0).max(1),
  rationale: z.string()
});

export const BugReportSchema = z.object({
  repoKey: z.string(),
  commitSha: z.string(),
  title: z.string().min(3),
  description: z.string().min(5),
  stackTrace: z.string().optional(),
  logs: z.string().optional(),
  reproductionSteps: z.array(z.string()).optional()
});

export const BugHypothesisSchema = z.object({
  id: z.string(),
  rank: z.number().int().positive(),
  culpritFile: z.string(),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  confidence: z.enum(["high", "medium", "low"]),
  explanation: z.string(),
  evidenceCitations: z.array(SourceReferenceSchema)
});

export const PatchProposalSchema = z.object({
  id: z.string(),
  bugId: z.string(),
  filePath: z.string(),
  diff: z.string(),
  rationale: z.string(),
  suggestedTests: z.array(z.string()),
  verificationStatus: z.enum(["unverified", "verified_manual", "failed"]).default("unverified"),
  confidence: z.enum(["high", "medium", "low"]).optional(),
  confidenceReason: z.string().optional(),
  typeCheckStatus: z.enum(["passed", "failed", "not_run"]).optional(),
  typeCheckReason: z.string().optional(),
  matchedStackFrame: z
    .object({
      filePath: z.string(),
      lineNumber: z.number(),
      functionName: z.string().optional()
    })
    .optional(),
  changedLines: z
    .object({
      startLine: z.number(),
      endLine: z.number(),
      linesAdded: z.number(),
      linesRemoved: z.number()
    })
    .optional()
});

export const AIProviderConfigurationSchema = z.object({
  provider: z.enum(["ollama", "none"]).default("ollama"),
  baseUrl: z.string().default("http://localhost:11434"),
  modelName: z.string().default("qwen2.5-coder:1.5b"),
  isAvailable: z.boolean().default(false),
  lastPing: z.string().optional(),
  error: z.string().optional()
});
