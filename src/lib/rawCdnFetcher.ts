import type { RepositoryFile } from "@repopilot/core";

export const MAX_INGEST_FILE_BYTES = 500 * 1024;
export const MAX_RAW_CDN_CONCURRENCY = 10;

const IGNORED_DIR_SEGMENTS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  ".venv",
  "__pycache__"
]);

const LOCKFILE_NAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "cargo.lock",
  "poetry.lock",
  "uv.lock",
  "gemfile.lock",
  "composer.lock"
]);

const BINARY_OR_IMAGE_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".svg",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".wasm",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".mp3",
  ".mp4",
  ".mov",
  ".avi"
]);

const TIER1_MANIFEST_FILES = new Set([
  "package.json",
  "pyproject.toml",
  "go.mod",
  "cargo.toml",
  "pom.xml",
  "readme.md"
]);

const TIER1_ENTRY_RE =
  /(^|\/)(index|main|app|server|cli|__init__|page)\.(ts|tsx|js|jsx|py|go|rs|java)$/i;

export function shouldIncludeTreeFile(file: Pick<RepositoryFile, "path" | "size" | "isBinary">): boolean {
  if (file.isBinary) return false;
  if (typeof file.size === "number" && file.size > MAX_INGEST_FILE_BYTES) return false;

  const normalized = file.path.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) return false;

  const segments = normalized.toLowerCase().split("/");
  if (segments.some((seg) => IGNORED_DIR_SEGMENTS.has(seg))) return false;

  const fileName = segments[segments.length - 1];
  if (LOCKFILE_NAMES.has(fileName)) return false;

  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx !== -1) {
    const ext = fileName.slice(dotIdx);
    if (BINARY_OR_IMAGE_EXTS.has(ext)) return false;
  }

  return true;
}

export function filterIngestionTree<T extends Pick<RepositoryFile, "path" | "size" | "isBinary">>(
  tree: T[]
): T[] {
  return tree.filter(shouldIncludeTreeFile);
}

export function isTier1File(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  const baseName = normalized.split("/").pop() || normalized;
  if (TIER1_MANIFEST_FILES.has(baseName)) return true;
  return TIER1_ENTRY_RE.test(normalized);
}

export function buildRawGitHubUrl(owner: string, repo: string, commitSha: string, filePath: string): string {
  const cleanOwner = encodeURIComponent(owner.trim());
  const cleanRepo = encodeURIComponent(repo.trim());
  const cleanSha = encodeURIComponent(commitSha.trim());
  const cleanPath = filePath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `https://raw.githubusercontent.com/${cleanOwner}/${cleanRepo}/${cleanSha}/${cleanPath}`;
}

export const DEFAULT_MAX_HYDRATED_BYTES = 15 * 1024 * 1024;

export type FileProxyFallbackFn = (
  owner: string,
  repo: string,
  commitSha: string,
  filePath: string
) => Promise<string | null>;

export interface RawFetchOptions {
  maxConcurrency?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxTotalBytes?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  fileProxyFallback?: FileProxyFallbackFn;
  preferProxy?: boolean;
  githubToken?: string;
  signal?: AbortSignal;
}

export function createGitHubFileProxyFallback(options?: {
  fetchImpl?: typeof fetch;
  githubToken?: string;
  baseUrl?: string;
  signal?: AbortSignal;
}): FileProxyFallbackFn {
  const fetcher = options?.fetchImpl ?? fetch;
  const baseUrl = (options?.baseUrl || "").replace(/\/+$/, "");
  return async (owner: string, repo: string, commitSha: string, filePath: string) => {
    const query = new URLSearchParams({
      owner,
      repo,
      sha: commitSha,
      path: filePath
    });
    const headers: Record<string, string> = {};
    if (options?.githubToken?.trim()) {
      headers["x-github-token"] = options.githubToken.trim();
    }
    try {
      const res = await fetcher(`${baseUrl}/api/github/file?${query.toString()}`, {
        headers,
        signal: options?.signal
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { content?: unknown };
      return typeof data.content === "string" ? data.content : null;
    } catch {
      return null;
    }
  };
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class RawCdnFetchQueue {
  private readonly maxConcurrency: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly fileProxyFallback?: FileProxyFallbackFn;
  private readonly preferProxy: boolean;
  private readonly signal?: AbortSignal;
  private activeCount = 0;
  private readonly pending: Array<() => void> = [];

  constructor(options: RawFetchOptions = {}) {
    this.maxConcurrency = Math.max(1, Math.min(options.maxConcurrency ?? MAX_RAW_CDN_CONCURRENCY, MAX_RAW_CDN_CONCURRENCY));
    this.maxRetries = options.maxRetries ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 250;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleepImpl = options.sleepImpl ?? defaultSleep;
    this.fileProxyFallback = options.fileProxyFallback;
    this.preferProxy = Boolean(options.preferProxy);
    this.signal = options.signal;
  }

  private acquire(): Promise<void> {
    if (this.activeCount < this.maxConcurrency) {
      this.activeCount += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.pending.push(() => {
        this.activeCount += 1;
        resolve();
      });
    });
  }

  private release(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.pending.shift();
    if (next) next();
  }

  async fetchRawFile(
    owner: string,
    repo: string,
    commitSha: string,
    filePath: string
  ): Promise<string | null> {
    if (this.signal?.aborted) return null;

    const url = buildRawGitHubUrl(owner, repo, commitSha, filePath);
    await this.acquire();
    try {
      if (this.signal?.aborted) return null;

      if (this.preferProxy && this.fileProxyFallback) {
        const proxied = await this.fileProxyFallback(owner, repo, commitSha, filePath);
        if (proxied !== null && proxied.length <= MAX_INGEST_FILE_BYTES) {
          return proxied;
        }
        return null;
      }

      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        if (this.signal?.aborted) return null;
        const res = await this.fetchImpl(url, this.signal ? { signal: this.signal } : undefined);
        if (res.ok) {
          const text = await res.text();
          return text.length <= MAX_INGEST_FILE_BYTES ? text : null;
        }
        if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
          const delayMs = this.baseBackoffMs * Math.pow(2, attempt);
          await this.sleepImpl(delayMs);
          continue;
        }
        if ((res.status === 404 || res.status === 401 || res.status === 403) && this.fileProxyFallback) {
          const proxied = await this.fileProxyFallback(owner, repo, commitSha, filePath);
          if (proxied !== null && proxied.length <= MAX_INGEST_FILE_BYTES) {
            return proxied;
          }
        }
        return null;
      }
      return null;
    } catch {
      return null;
    } finally {
      this.release();
    }
  }

  async fetchBatch(
    owner: string,
    repo: string,
    commitSha: string,
    filePaths: string[]
  ): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    await Promise.all(
      filePaths.map(async (path) => {
        if (this.signal?.aborted) return;
        const content = await this.fetchRawFile(owner, repo, commitSha, path);
        if (content !== null) {
          out[path] = content;
        }
      })
    );
    return out;
  }
}

export interface HydrateFilesResult {
  files: RepositoryFile[];
  contents: Record<string, string>;
  bytesLoaded: number;
  truncated: boolean;
}

export class TieredRepoLoader {
  private readonly queue: RawCdnFetchQueue;
  private readonly cache = new Map<string, string>();
  private readonly maxTotalBytes: number;
  private totalCachedBytes = 0;
  private cancelled = false;

  constructor(options: RawFetchOptions = {}) {
    this.maxTotalBytes = Math.max(1024, options.maxTotalBytes ?? DEFAULT_MAX_HYDRATED_BYTES);
    this.queue = new RawCdnFetchQueue(options);
  }

  cancel(): void {
    this.cancelled = true;
  }

  reset(): void {
    this.cancelled = false;
    this.cache.clear();
    this.totalCachedBytes = 0;
  }

  clear(): void {
    this.cache.clear();
    this.totalCachedBytes = 0;
  }

  getTotalCachedBytes(): number {
    return this.totalCachedBytes;
  }

  getCachedContent(filePath: string): string | undefined {
    return this.cache.get(filePath);
  }

  getAllCachedContents(): Record<string, string> {
    return Object.fromEntries(this.cache.entries());
  }

  private storeInCache(filePath: string, content: string): boolean {
    if (this.cache.has(filePath)) return true;
    const size = content.length;
    if (this.totalCachedBytes + size > this.maxTotalBytes) {
      return false;
    }
    this.cache.set(filePath, content);
    this.totalCachedBytes += size;
    return true;
  }

  /**
   * Tier 1: Fetch manifests & entry points immediately for <2s Architecture rendering.
   */
  async loadTier1(
    owner: string,
    repo: string,
    commitSha: string,
    tree: RepositoryFile[]
  ): Promise<Record<string, string>> {
    const tier1Paths = filterIngestionTree(tree)
      .map((f) => f.path)
      .filter(isTier1File)
      .slice(0, 30);

    const fetched = await this.queue.fetchBatch(owner, repo, commitSha, tier1Paths);
    const stored: Record<string, string> = {};
    for (const [k, v] of Object.entries(fetched)) {
      if (this.storeInCache(k, v)) {
        stored[k] = v;
      }
    }
    return stored;
  }

  /**
   * Tier 2: Immediately prioritize specific clicked or stack-trace file paths.
   */
  async prioritizePaths(
    owner: string,
    repo: string,
    commitSha: string,
    paths: string[]
  ): Promise<Record<string, string>> {
    const missing = paths.filter((p) => !this.cache.has(p));
    if (missing.length === 0) {
      const existing: Record<string, string> = {};
      for (const p of paths) {
        const v = this.cache.get(p);
        if (v !== undefined) existing[p] = v;
      }
      return existing;
    }

    const fetched = await this.queue.fetchBatch(owner, repo, commitSha, missing);
    const stored: Record<string, string> = {};
    for (const [k, v] of Object.entries(fetched)) {
      if (this.storeInCache(k, v)) {
        stored[k] = v;
      }
    }
    return stored;
  }

  /**
   * Hydrates `file.content` across eligible tree entries up to `maxFiles` and `maxTotalBytes`.
   * Intended for Wave 2 client indexing & search hydration on GitHub repos.
   */
  async hydrateFiles(
    owner: string,
    repo: string,
    commitSha: string,
    tree: RepositoryFile[],
    options?: { maxFiles?: number; onBatch?: (batch: Record<string, string>) => void }
  ): Promise<HydrateFilesResult> {
    const maxFiles = Math.max(1, options?.maxFiles ?? 250);
    const eligible = filterIngestionTree(tree)
      .map((f) => f.path)
      .slice(0, maxFiles);

    const tier1 = eligible.filter(isTier1File);
    const rest = eligible.filter((p) => !isTier1File(p));
    const ordered = [...tier1, ...rest];

    let truncated = false;
    const chunkSize = MAX_RAW_CDN_CONCURRENCY;

    for (let cursor = 0; cursor < ordered.length; cursor += chunkSize) {
      if (this.cancelled || this.totalCachedBytes >= this.maxTotalBytes) {
        truncated = true;
        break;
      }
      const slice = ordered.slice(cursor, cursor + chunkSize).filter((p) => !this.cache.has(p));
      if (slice.length === 0) continue;

      const batch = await this.queue.fetchBatch(owner, repo, commitSha, slice);
      const storedBatch: Record<string, string> = {};
      for (const [k, v] of Object.entries(batch)) {
        if (this.storeInCache(k, v)) {
          storedBatch[k] = v;
        } else {
          truncated = true;
        }
      }
      if (options?.onBatch && Object.keys(storedBatch).length > 0) {
        options.onBatch(storedBatch);
      }
    }

    const files = tree.map((file) => {
      const content = this.cache.get(file.path);
      return content !== undefined ? { ...file, content } : file;
    });

    return {
      files,
      contents: this.getAllCachedContents(),
      bytesLoaded: this.totalCachedBytes,
      truncated
    };
  }

  /**
   * Tier 3: Trickle-fetch remaining source files in the background using requestIdleCallback.
   */
  trickleRemaining(
    owner: string,
    repo: string,
    commitSha: string,
    tree: RepositoryFile[],
    onBatch?: (batch: Record<string, string>) => void
  ): Promise<void> {
    const remaining = filterIngestionTree(tree)
      .map((f) => f.path)
      .filter((p) => !this.cache.has(p));

    if (remaining.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      let cursor = 0;
      const chunkSize = 10;

      const scheduleNext = () => {
        if (this.cancelled || cursor >= remaining.length || this.totalCachedBytes >= this.maxTotalBytes) {
          resolve();
          return;
        }

        const runChunk = async () => {
          if (this.cancelled || this.totalCachedBytes >= this.maxTotalBytes) {
            resolve();
            return;
          }
          const slice = remaining.slice(cursor, cursor + chunkSize);
          cursor += chunkSize;
          const batch = await this.queue.fetchBatch(owner, repo, commitSha, slice);
          const storedBatch: Record<string, string> = {};
          for (const [k, v] of Object.entries(batch)) {
            if (this.storeInCache(k, v)) {
              storedBatch[k] = v;
            }
          }
          if (onBatch && Object.keys(storedBatch).length > 0) {
            onBatch(storedBatch);
          }
          scheduleNext();
        };

        if (typeof window !== "undefined" && typeof (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback === "function") {
          (window as unknown as { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(() => {
            void runChunk();
          });
        } else {
          setTimeout(() => {
            void runChunk();
          }, 0);
        }
      };

      scheduleNext();
    });
  }
}
