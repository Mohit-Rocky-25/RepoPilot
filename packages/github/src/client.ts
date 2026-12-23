import { MAX_REPO_FILES, MAX_TEXT_FILE_BYTES, selectWithinCap } from "./fileSelection";
import { createHash } from "node:crypto";
import type {
  RepositoryReference,
  RepositoryRevision,
  RepositoryFile,
  RateLimitStatus
} from "@repopilot/core";
import { gitHubCache } from "./cache";
import {
  extractTarballSafely,
  type ExtractedRepository,
  type SkippedFilesReport
} from "./tarballExtractor";
import { globalRepoCache } from "./repoCache";
import { safeGitHubFetch } from "./safeFetch";

const GITHUB_API_BASE = "https://api.github.com";

// Allowed hostnames for tarball downloads and redirects
const ALLOWED_TARBALL_HOSTS = new Set(["api.github.com", "codeload.github.com"]);

const IGNORED_TREE_PREFIXES = [
  "node_modules/", ".git/", "dist/", "build/", ".next/", "vendor/", "target/", "venv/", ".venv/", "__pycache__/"
];

const BINARY_TREE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "svg", "ico",
  "exe", "dll", "so", "dylib", "bin", "o", "a",
  "zip", "tar", "gz", "7z", "rar",
  "pdf", "doc", "docx", "mp3", "mp4", "wav"
]);

export class GitHubApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly resetAt?: string;

  constructor(message: string, status: number, code?: string, resetAt?: string) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
    this.resetAt = resetAt;
  }
}

export function hashPrincipalScope(secret: string): string {
  const normalized = secret.trim().replace(/^(?:Bearer|token)\s+/i, "");
  return `tok_${createHash("sha256").update(normalized).digest("hex").slice(0, 16)}`;
}

export interface GitHubClientOptions {
  token?: string;
  authHeader?: string;
  timeoutMs?: number;
}

export class GitHubClient {
  private token?: string;
  private authHeader?: string;
  private defaultTimeoutMs: number;
  private apiCallCount = 0;

  public lastRateLimit: RateLimitStatus = {
    limit: 60,
    remaining: 60,
    resetAt: new Date(Date.now() + 3600000).toISOString()
  };

  public lastTreeTruncated: boolean = false;
  public lastSkippedReport?: SkippedFilesReport;

  constructor(options?: GitHubClientOptions) {
    const rawAuthHeader = options?.authHeader ? options.authHeader.trim() : undefined;
    const rawToken = options?.token || (!rawAuthHeader ? process.env.GITHUB_TOKEN : undefined);
    this.token = rawToken ? rawToken.trim().replace(/^["']|["']$/g, "") : undefined;
    this.authHeader = rawAuthHeader;
    this.defaultTimeoutMs = options?.timeoutMs || 20000;
  }

  /**
   * Non-reversible cache isolation scope derived from the requesting credential.
   * App OAuth Basic Auth and unauthenticated requests share "public" because neither
   * can access private repositories.
   */
  public getAuthScope(): string {
    if (this.authHeader) {
      if (this.authHeader.startsWith("Basic ")) {
        return "public";
      }
      return hashPrincipalScope(this.authHeader);
    }
    if (this.token) {
      return hashPrincipalScope(this.token);
    }
    return "public";
  }

  private getRateLimitCacheKey(): string {
    if (this.authHeader?.startsWith("Basic ")) {
      const hash = createHash("sha256").update(this.authHeader).digest("hex").slice(0, 16);
      return `ratelimit:app_${hash}`;
    }
    return `ratelimit:${this.getAuthScope()}`;
  }

  private hasUserCredential(): boolean {
    return Boolean(this.token || (this.authHeader && !this.authHeader.startsWith("Basic ")));
  }

  public getApiCallCount(): number {
    return this.apiCallCount;
  }

  public resetApiCallCount(): void {
    this.apiCallCount = 0;
  }

  private getHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "RepoPilot-OSS-Client/1.0",
      ...extraHeaders
    };
    if (this.authHeader) {
      headers["Authorization"] = this.authHeader;
    } else if (this.token) {
      headers["Authorization"] = this.token.startsWith("ghp_") || this.token.startsWith("github_pat_")
        ? `Bearer ${this.token}`
        : `token ${this.token}`;
    }
    return headers;
  }

  private async fetchWithTimeout(url: string, init?: RequestInit, timeoutMs?: number): Promise<Response> {
    this.apiCallCount += 1;
    if (process.env.NODE_ENV !== "production") {
      console.log(`[GitHub API Call #${this.apiCallCount}] ${init?.method || "GET"} ${url.split("?")[0]}`);
    }

    const ms = timeoutMs || this.defaultTimeoutMs;
    try {
      const response = await safeGitHubFetch(url, init, ms);
      return response;
    } catch (err: any) {
      if (err.name === "AbortError" || err.message?.includes("timed out")) {
        throw new Error(`Request timed out after ${ms}ms while accessing: ${url.replace(/([?&])token=[^&]*/, "")}`);
      }
      throw err;
    }
  }

  private updateRateLimit(res: Response): void {
    const limit = res.headers.get("x-ratelimit-limit");
    const remaining = res.headers.get("x-ratelimit-remaining");
    const reset = res.headers.get("x-ratelimit-reset");

    if (limit && remaining) {
      const parsedLimit = parseInt(limit, 10);
      const parsedRemaining = parseInt(remaining, 10);
      this.lastRateLimit = {
        limit: parsedLimit,
        remaining: parsedRemaining,
        resetAt: reset ? new Date(parseInt(reset, 10) * 1000).toISOString() : new Date().toISOString()
      };
    }
  }

  private handleCommonHttpErrors(res: Response, owner: string, repo: string): void {
    if (res.status === 401) {
      throw new GitHubApiError(
        "GitHub API authentication failed (401 Bad credentials). Please verify your GitHub Token in Settings.",
        401,
        "UNAUTHORIZED"
      );
    }
    if (res.status === 429) {
      throw new GitHubApiError(
        `GitHub API rate limit exceeded (${this.lastRateLimit.remaining}/${this.lastRateLimit.limit}). Reset at ${this.lastRateLimit.resetAt}. Configure a GitHub Token in settings to raise quota to 5,000 req/hr.`,
        429,
        "RATE_LIMIT",
        this.lastRateLimit.resetAt
      );
    }
    if (res.status === 403) {
      const remaining = res.headers.get("x-ratelimit-remaining");
      const isRateLimit = remaining === "0" || this.lastRateLimit.remaining === 0;
      throw new GitHubApiError(
        isRateLimit
          ? `GitHub API rate limit exceeded (${this.lastRateLimit.remaining}/${this.lastRateLimit.limit}). Reset at ${this.lastRateLimit.resetAt}. Configure a GitHub Token in settings to raise quota to 5,000 req/hr.`
          : `Access forbidden to "${owner}/${repo}" (HTTP 403). Verify repository permissions or token scopes.`,
        403,
        isRateLimit ? "RATE_LIMIT" : "FORBIDDEN",
        isRateLimit ? this.lastRateLimit.resetAt : undefined
      );
    }
    if (res.status === 404) {
      throw new GitHubApiError(
        `Repository "${owner}/${repo}" was not found or is private. If it is private, configure a Personal Access Token in Settings.`,
        404,
        "NOT_FOUND"
      );
    }
    if (res.status >= 500) {
      throw new GitHubApiError(
        `GitHub API appears to be temporarily down or unreachable (HTTP ${res.status}). Please check https://www.githubstatus.com.`,
        res.status,
        "UPSTREAM_ERROR"
      );
    }
  }

  private async resolveAuthenticatedLogin(): Promise<string | undefined> {
    if (!this.hasUserCredential()) return undefined;
    const authScope = this.getAuthScope();
    const userCacheKey = `authuser:${authScope}`;
    const cachedLogin = gitHubCache.get<string>(userCacheKey);
    if (cachedLogin) return cachedLogin;

    const userRes = await this.fetchWithTimeout(
      `${GITHUB_API_BASE}/user`,
      { headers: this.getHeaders() },
      8000
    );
    this.updateRateLimit(userRes);

    if (userRes.status === 401) {
      throw new GitHubApiError(
        "GitHub API authentication failed (401 Bad credentials). Please verify your GitHub Token in Settings.",
        401,
        "UNAUTHORIZED"
      );
    }

    if (userRes.ok) {
      const userData = await userRes.json();
      if (typeof userData?.login === "string" && userData.login.trim()) {
        gitHubCache.set(userCacheKey, userData.login, 600);
        return userData.login;
      }
    }
    return undefined;
  }

  /**
   * Probes GitHub's /rate_limit endpoint directly.
   * Does NOT consume rate limit quota.
   */
  async checkRateLimit(): Promise<{
    rateLimit: RateLimitStatus;
    authenticated: boolean;
    user?: string;
  }> {
    const cacheKey = this.getRateLimitCacheKey();
    const cached = gitHubCache.get<{ rateLimit: RateLimitStatus; authenticated: boolean; user?: string }>(cacheKey);
    if (cached) return cached;

    const hasUserToken = this.hasUserCredential();

    const url = `${GITHUB_API_BASE}/rate_limit`;
    try {
      const res = await this.fetchWithTimeout(url, { headers: this.getHeaders() }, 8000);
      this.updateRateLimit(res);

      if (res.status === 401) {
        throw new GitHubApiError(
          "GitHub API authentication failed (401 Bad credentials). Please verify your GitHub Token in Settings.",
          401,
          "UNAUTHORIZED"
        );
      }

      if (res.ok) {
        const data = await res.json();
        const core = data?.resources?.core || data?.rate || {};
        const limit = core.limit ?? 60;
        const remaining = core.remaining ?? 60;
        const resetAt = core.reset ? new Date(core.reset * 1000).toISOString() : new Date().toISOString();

        let user: string | undefined;
        if (hasUserToken) {
          user = await this.resolveAuthenticatedLogin();
        }

        const statusResult = {
          rateLimit: { limit, remaining, resetAt },
          authenticated: Boolean(user || (hasUserToken && limit > 60)),
          user
        };

        gitHubCache.set(cacheKey, statusResult, 60); // 1 min cache
        return statusResult;
      }
    } catch (err) {
      if (err instanceof GitHubApiError && err.status === 401) {
        throw err;
      }
      // Fall through to returning last known rate limit for transient network failures
    }

    return {
      rateLimit: this.lastRateLimit,
      authenticated: Boolean(hasUserToken && this.lastRateLimit.limit > 60)
    };
  }

  /**
   * Resolves repository reference metadata (API call #1)
   */
  async getRepository(owner: string, repo: string): Promise<RepositoryReference> {
    return this.fetchRepository(owner, repo);
  }

  async fetchRepository(owner: string, repo: string): Promise<RepositoryReference> {
    const authScope = this.getAuthScope();
    const cacheKey = `repo:${authScope}:${owner.toLowerCase()}/${repo.toLowerCase()}`;
    const cached = gitHubCache.get<RepositoryReference>(cacheKey);
    if (cached) return cached;

    const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const res = await this.fetchWithTimeout(url, { headers: this.getHeaders() });
    this.updateRateLimit(res);

    this.handleCommonHttpErrors(res, owner, repo);

    if (!res.ok) {
      throw new GitHubApiError(`GitHub API error (${res.status}): ${res.statusText}`, res.status);
    }

    const data = await res.json();

    const isPrivate = Boolean(data.private);
    const repoOwnerLogin: string = data.owner?.login || owner;
    const perms = data.permissions as
      | { admin?: boolean; maintain?: boolean; push?: boolean; triage?: boolean; pull?: boolean }
      | undefined;

    let authenticatedUser: string | undefined;
    if (this.hasUserCredential()) {
      try {
        authenticatedUser = await this.resolveAuthenticatedLogin();
      } catch (err) {
        if (err instanceof GitHubApiError && err.status === 401) {
          throw err;
        }
        // Optional user lookup; permissions from /repos still work
      }
    }

    const sameUser =
      Boolean(authenticatedUser) &&
      authenticatedUser!.toLowerCase() === repoOwnerLogin.toLowerCase();

    let accessLevel: "admin" | "write" | "read" | "public" = isPrivate ? "read" : "public";
    if (perms?.admin || sameUser) {
      accessLevel = "admin";
    } else if (perms?.push || perms?.maintain) {
      accessLevel = "write";
    } else if (perms?.pull || isPrivate) {
      accessLevel = "read";
    }

    const result: RepositoryReference = {
      owner: repoOwnerLogin,
      repo: data.name || repo,
      url: data.html_url || `https://github.com/${owner}/${repo}`,
      fullName: data.full_name || `${owner}/${repo}`,
      defaultBranch: data.default_branch || "main",
      stars: data.stargazers_count ?? 0,
      forks: data.forks_count ?? 0,
      description: data.description || "",
      primaryLanguage: data.language || null,
      openIssuesCount: data.open_issues_count ?? 0,
      license: data.license?.spdx_id || data.license?.name || null,
      visibility: isPrivate ? "private" : "public",
      ownerType: data.owner?.type,
      ownership: {
        isOwner: Boolean(perms?.admin || sameUser),
        accessLevel,
        authenticatedUser,
        isPrivate
      }
    };

    gitHubCache.set(cacheKey, result, 600);
    return result;
  }

  /**
   * Resolves the immutable commit revision SHA for a ref (API call #2)
   */
  async resolveRevision(owner: string, repo: string, ref?: string): Promise<RepositoryRevision> {
    const targetRef = ref || "HEAD";
    const authScope = this.getAuthScope();
    const cacheKey = `rev:${authScope}:${owner.toLowerCase()}/${repo.toLowerCase()}:${targetRef}`;
    const cached = gitHubCache.get<RepositoryRevision>(cacheKey);
    if (cached) return cached;

    const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(targetRef)}`;
    const res = await this.fetchWithTimeout(url, { headers: this.getHeaders() });
    this.updateRateLimit(res);

    this.handleCommonHttpErrors(res, owner, repo);

    if (!res.ok) {
      throw new GitHubApiError(
        `Could not resolve commit revision for "${targetRef}" in ${owner}/${repo}`,
        res.status
      );
    }

    const data = await res.json();

    const revision: RepositoryRevision = {
      commitSha: data.sha,
      treeSha: data.commit?.tree?.sha || data.sha,
      author: data.commit?.author?.name || data.author?.login || "Unknown",
      date: data.commit?.author?.date || new Date().toISOString(),
      message: data.commit?.message?.split("\n")[0] || ""
    };

    gitHubCache.set(cacheKey, revision, 600);
    return revision;
  }

  /**
   * Builds a principal-scoped cache key for globalRepoCache.
   */
  public buildRepoCacheKey(owner: string, repo: string, commitSha: string): string {
    return `${this.getAuthScope()}:${owner.toLowerCase()}/${repo.toLowerCase()}@${commitSha}`;
  }

  /** Text of every indexed file, when this revision's archive is already unpacked in memory. */
  public getCachedContents(owner: string, repo: string, commitSha: string): Map<string, string> | null {
    return globalRepoCache.get(this.buildRepoCacheKey(owner, repo, commitSha))?.contents ?? null;
  }

  /**
   * Downloads and safely extracts repository tarball in a single stream (API call #3).
   * Resulting files and text contents are cached immutably under "<authScope>:owner/repo@sha".
   */
  async downloadAndExtractTarball(
    owner: string,
    repo: string,
    commitSha: string
  ): Promise<ExtractedRepository> {
    const repoCacheKey = this.buildRepoCacheKey(owner, repo, commitSha);
    const cached = globalRepoCache.get(repoCacheKey);
    if (cached) {
      this.lastTreeTruncated = Boolean(cached.truncated);
      this.lastSkippedReport = cached.skippedReport;
      return cached;
    }

    const tarballEndpoint = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tarball/${encodeURIComponent(commitSha)}`;

    // Follow redirect manually to strictly validate destination hostname against codeload.github.com
    const initialRes = await this.fetchWithTimeout(
      tarballEndpoint,
      {
        headers: this.getHeaders(),
        redirect: "manual"
      },
      15000
    );
    this.updateRateLimit(initialRes);

    this.handleCommonHttpErrors(initialRes, owner, repo);

    let downloadUrl = tarballEndpoint;
    let downloadHeaders = this.getHeaders();

    if ([301, 302, 307, 308].includes(initialRes.status)) {
      const redirectLocation = initialRes.headers.get("location");
      if (!redirectLocation) {
        throw new Error("Tarball download failed: Missing redirect Location header from GitHub.");
      }

      const parsedRedirect = new URL(redirectLocation);
      if (!ALLOWED_TARBALL_HOSTS.has(parsedRedirect.hostname)) {
        throw new Error(`Security Violation: Tarball download redirect target "${parsedRedirect.hostname}" is not allowlisted.`);
      }

      downloadUrl = redirectLocation;
      // Do not send GitHub Authorization headers to codeload signed redirect URLs
      downloadHeaders = { "User-Agent": "RepoPilot-OSS-Client/1.0" };
    }

    const downloadRes = await this.fetchWithTimeout(downloadUrl, { headers: downloadHeaders }, 25000);
    if (!downloadRes.ok) {
      throw new GitHubApiError(
        `Failed to download repository tarball (HTTP ${downloadRes.status}).`,
        downloadRes.status
      );
    }

    const arrayBuffer = await downloadRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const extracted = extractTarballSafely(buffer, {
      maxArchiveSizeBytes: 25 * 1024 * 1024,
      skipSymlinksAndHardlinks: true,
      skipOversizedFiles: true,
      truncateOnFileCap: true
    });

    this.lastTreeTruncated = Boolean(extracted.truncated);
    this.lastSkippedReport = extracted.skippedReport;
    globalRepoCache.set(repoCacheKey, extracted);
    return extracted;
  }

  /**
   * Fetches repository tree. Prioritizes single tarball stream keyed by commitSha;
   * falls back to Git Trees API keyed by treeSha (or commitSha if omitted).
   */
  async fetchTree(
    owner: string,
    repo: string,
    commitSha: string,
    treeSha?: string
  ): Promise<RepositoryFile[]> {
    const repoCacheKey = this.buildRepoCacheKey(owner, repo, commitSha);
    const cachedRepo = globalRepoCache.get(repoCacheKey);
    if (cachedRepo) {
      this.lastTreeTruncated = Boolean(cachedRepo.truncated);
      this.lastSkippedReport = cachedRepo.skippedReport;
      return cachedRepo.files;
    }

    // Try primary high-efficiency tarball stream first (1 API call for entire repo)
    try {
      const extracted = await this.downloadAndExtractTarball(owner, repo, commitSha);
      this.lastTreeTruncated = Boolean(extracted.truncated);
      this.lastSkippedReport = extracted.skippedReport;
      return extracted.files;
    } catch (tarballErr) {
      // Do not burn a second API call when authentication or rate-limiting failed
      if (
        tarballErr instanceof GitHubApiError &&
        (tarballErr.status === 401 ||
          tarballErr.status === 429 ||
          (tarballErr.status === 403 && tarballErr.code === "RATE_LIMIT"))
      ) {
        throw tarballErr;
      }
      // Fall back to Git Trees API (empty repo, >25MB archive, codeload hiccup, etc.)
    }

    const authScope = this.getAuthScope();
    const targetTreeSha = treeSha || commitSha;
    const cacheKey = `tree:${authScope}:${owner.toLowerCase()}/${repo.toLowerCase()}:${targetTreeSha}`;
    const cached = gitHubCache.get<{
      files: RepositoryFile[];
      truncated: boolean;
      skippedReport: SkippedFilesReport;
    }>(cacheKey);
    if (cached) {
      this.lastTreeTruncated = cached.truncated;
      this.lastSkippedReport = cached.skippedReport;
      return cached.files;
    }

    const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(targetTreeSha)}?recursive=1`;
    const res = await this.fetchWithTimeout(url, { headers: this.getHeaders() });
    this.updateRateLimit(res);

    this.handleCommonHttpErrors(res, owner, repo);

    if (!res.ok) {
      throw new GitHubApiError(
        `Could not retrieve repository tree for sha ${targetTreeSha}`,
        res.status
      );
    }

    const data = await res.json();
    const rawTree = Array.isArray(data.tree) ? data.tree : [];

    // Filter to blob entries before applying the file cap
    const blobItems = rawTree.filter(
      (item: any) => item && item.type === "blob" && typeof item.path === "string" && item.path.length > 0
    );

    const skippedReport: SkippedFilesReport = {
      totalSkipped: 0,
      tooLarge: 0,
      binary: 0,
      ignoredDirectory: 0,
      overFileCap: 0
    };

    const candidates: { path: string; isBinary: boolean; ext?: string; item: any }[] = [];
    for (const item of blobItems) {
      const path: string = item.path;
      if (IGNORED_TREE_PREFIXES.some((p) => path.startsWith(p) || path.includes("/" + p))) {
        skippedReport.ignoredDirectory += 1;
        skippedReport.totalSkipped += 1;
        continue;
      }
      const ext = path.includes(".") ? path.split(".").pop()?.toLowerCase() : undefined;
      candidates.push({ path, ext, isBinary: ext ? BINARY_TREE_EXTENSIONS.has(ext) : false, item });
    }

    const { kept, dropped } = selectWithinCap(candidates, MAX_REPO_FILES);
    skippedReport.overFileCap += dropped;
    skippedReport.totalSkipped += dropped;

    const files: RepositoryFile[] = [];
    for (const { path, ext, isBinary, item } of kept) {
      const size = typeof item.size === "number" ? item.size : 0;
      const language = detectLanguage(ext, path);

      if (isBinary) {
        skippedReport.binary += 1;
        skippedReport.totalSkipped += 1;
      } else if (size > MAX_TEXT_FILE_BYTES) {
        skippedReport.tooLarge += 1;
        skippedReport.totalSkipped += 1;
      }

      files.push({
        path,
        size,
        type: "blob",
        sha: item.sha,
        language,
        extension: ext,
        isBinary
      });
    }

    const truncated = Boolean(data.truncated) || dropped > 0;
    this.lastTreeTruncated = truncated;
    this.lastSkippedReport = skippedReport;

    gitHubCache.set(cacheKey, { files, truncated, skippedReport }, 600);
    return files;
  }

  /**
   * Fetches single file content strictly scoped to (authScope, owner, repo, commitSha).
   * Checks the in-memory extracted tarball cache first (0 API calls if repository was ingested via tarball).
   */
  async fetchFileContent(
    owner: string,
    repo: string,
    commitSha: string,
    path: string,
    blobSha?: string
  ): Promise<string> {
    // 1. Check exact principal+revision-scoped in-memory archive cache (Zero API Calls!)
    const repoCacheKey = this.buildRepoCacheKey(owner, repo, commitSha);
    const cachedRepo = globalRepoCache.get(repoCacheKey);

    if (cachedRepo) {
      // 1a. Direct path match
      const direct = cachedRepo.contents.get(path);
      if (direct !== undefined) {
        return direct;
      }

      // 1b. Normalized path match without leading ./ or /
      const normalizedPath = path.replace(/^\.?\//, "");
      const normalized = cachedRepo.contents.get(normalizedPath);
      if (normalized !== undefined) {
        return normalized;
      }

      // 1c. Case-insensitive path match (e.g. readme.md vs README.md)
      const lower = normalizedPath.toLowerCase();
      for (const [entryPath, entryContent] of cachedRepo.contents.entries()) {
        const cleanEntry = entryPath.replace(/^\.?\//, "").toLowerCase();
        if (cleanEntry === lower) {
          return entryContent;
        }
      }

      // 1d. If searching for README or index, match basename
      const baseName = lower.split("/").pop();
      if (baseName === "readme.md" || baseName === "readme" || baseName === "readme.txt") {
        for (const [entryPath, entryContent] of cachedRepo.contents.entries()) {
          const entryBase = entryPath.split("/").pop()?.toLowerCase();
          if (entryBase === baseName || entryBase === "readme.md" || entryBase === "readme") {
            return entryContent;
          }
        }
      }
    }

    const authScope = this.getAuthScope();
    const cacheKey = `blob:${authScope}:${owner.toLowerCase()}/${repo.toLowerCase()}:${commitSha}:${path}`;
    const cached = gitHubCache.get<string>(cacheKey);
    if (cached !== null) return cached;

    // 2. Official GitHub REST API contents endpoint (strictly allowlisted api.github.com)
    const pathsToTry = [path];
    const normalized = path.replace(/^\.?\//, "");
    if (normalized !== path) pathsToTry.push(normalized);

    const base = normalized.toLowerCase().split("/").pop();
    if (base === "readme.md" || base === "readme") {
      pathsToTry.push("README.md", "readme.md", "README", "README.txt");
    }

    const uniquePaths = Array.from(new Set(pathsToTry));
    let lastStatus = 404;

    for (const testPath of uniquePaths) {
      try {
        const encodedPath = testPath.split("/").map(encodeURIComponent).join("/");
        const apiUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(commitSha)}`;
        const res = await this.fetchWithTimeout(apiUrl, { headers: this.getHeaders() }, 6000);
        this.updateRateLimit(res);

        if (res.status === 401 || res.status === 403 || res.status === 429) {
          this.handleCommonHttpErrors(res, owner, repo);
        }

        if (res.ok) {
          const data = await res.json();
          if (typeof data.content === "string" && data.encoding === "base64") {
            const decoded = Buffer.from(data.content, "base64").toString("utf-8");
            const safeText = decoded.slice(0, 2 * 1024 * 1024);
            gitHubCache.set(cacheKey, safeText, 600);
            return safeText;
          }
          lastStatus = 404;
        } else {
          lastStatus = res.status;
        }
      } catch (err) {
        if (err instanceof GitHubApiError) {
          throw err;
        }
        // Fall through to next path candidate on transient transport errors
      }
    }

    // 3. Fallback: Git Blobs API ONLY when an explicit blob SHA was provided (never pass commitSha!)
    if (blobSha && /^[a-f0-9]{40}$/i.test(blobSha.trim())) {
      const targetBlob = blobSha.trim();
      try {
        const blobUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(targetBlob)}`;
        const res = await this.fetchWithTimeout(blobUrl, { headers: this.getHeaders() }, 6000);
        this.updateRateLimit(res);

        if (res.status === 401 || res.status === 403 || res.status === 429) {
          this.handleCommonHttpErrors(res, owner, repo);
        }

        if (res.ok) {
          const data = await res.json();
          if (typeof data.content === "string" && data.encoding === "base64") {
            const decoded = Buffer.from(data.content, "base64").toString("utf-8");
            const safeText = decoded.slice(0, 2 * 1024 * 1024);
            gitHubCache.set(cacheKey, safeText, 600);
            return safeText;
          }
        } else {
          lastStatus = res.status;
        }
      } catch (err) {
        if (err instanceof GitHubApiError) {
          throw err;
        }
      }
    }

    throw new GitHubApiError(
      `Failed to load file content for "${path}" at revision ${commitSha.slice(0, 7)}`,
      lastStatus,
      lastStatus === 404 ? "NOT_FOUND" : undefined
    );
  }
}

function detectLanguage(ext?: string, path?: string): string | undefined {
  if (!ext && !path) return undefined;
  const filename = path?.split("/").pop()?.toLowerCase();
  if (filename === "dockerfile") return "Dockerfile";
  if (filename === "makefile") return "Makefile";

  switch (ext) {
    case "ts":
    case "tsx":
      return "TypeScript";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "JavaScript";
    case "py":
      return "Python";
    case "rs":
      return "Rust";
    case "go":
      return "Go";
    case "java":
      return "Java";
    case "c":
    case "h":
      return "C";
    case "cpp":
    case "hpp":
    case "cc":
      return "C++";
    case "cs":
      return "C#";
    case "rb":
      return "Ruby";
    case "php":
      return "PHP";
    case "html":
      return "HTML";
    case "css":
    case "scss":
    case "less":
      return "CSS";
    case "json":
      return "JSON";
    case "yaml":
    case "yml":
      return "YAML";
    case "md":
    case "markdown":
      return "Markdown";
    case "sql":
      return "SQL";
    case "sh":
    case "bash":
      return "Shell";
    default:
      return undefined;
  }
}
