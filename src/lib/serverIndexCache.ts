import type { RateLimitStatus, RepositoryFile, RepositoryReference } from "@repopilot/core";

export interface CachedRepositoryData {
  repository: RepositoryReference;
  revision: {
    commitSha: string;
    treeSha: string;
    ref?: string;
    author?: string;
    date?: string;
    message?: string;
  };
  tree: RepositoryFile[];
  treeTruncated?: boolean;
  rateLimit?: RateLimitStatus;
  skippedReport?: {
    totalSkipped: number;
    tooLarge: number;
    binary: number;
    ignoredDirectory: number;
    overFileCap: number;
    symlinks?: number;
    oversizedFiles?: number;
  };
  cachedAt: number;
  expiresAt: number;
}

interface CacheEntry {
  data: CachedRepositoryData;
  expiresAt: number;
}

export class ServerIndexCache {
  private static instance: ServerIndexCache;
  private cache = new Map<string, CacheEntry>();
  private defaultTtlMs: number;
  private readonly maxEntries: number;

  private constructor(defaultTtlSeconds = 3600, maxEntries = 100) {
    this.defaultTtlMs = defaultTtlSeconds * 1000;
    this.maxEntries = Math.max(1, maxEntries);
  }

  public static getInstance(defaultTtlSeconds = 3600, maxEntries = 100): ServerIndexCache {
    if (!ServerIndexCache.instance) {
      ServerIndexCache.instance = new ServerIndexCache(defaultTtlSeconds, maxEntries);
    }
    return ServerIndexCache.instance;
  }

  public buildKey(
    owner: string,
    repo: string,
    sha: string,
    subfolder?: string,
    authScope?: string
  ): string {
    const cleanOwner = (owner || "").toLowerCase().trim();
    const cleanRepo = (repo || "").toLowerCase().trim();
    const cleanSha = (sha || "").toLowerCase().trim();
    const cleanSub = subfolder ? `:${subfolder.toLowerCase().trim().replace(/^\/+|\/+$/g, "")}` : "";
    const cleanScope = authScope ? authScope.toLowerCase().trim() : "";
    const baseKey = `${cleanOwner}/${cleanRepo}@${cleanSha}${cleanSub}`;
    return cleanScope ? `${cleanScope}:${baseKey}` : baseKey;
  }

  public get(
    owner: string,
    repo: string,
    sha: string,
    subfolder?: string,
    authScope?: string
  ): CachedRepositoryData | null {
    if (!owner || !repo || !sha) return null;
    const key = this.buildKey(owner, repo, sha, subfolder, authScope);
    const entry = this.cache.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }

    // Refresh LRU order
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.data;
  }

  public set(
    owner: string,
    repo: string,
    sha: string,
    data: Omit<CachedRepositoryData, "cachedAt" | "expiresAt">,
    subfolder?: string,
    ttlSeconds?: number,
    authScope?: string
  ): void {
    if (!owner || !repo || !sha) return;
    const key = this.buildKey(owner, repo, sha, subfolder, authScope);
    const now = Date.now();
    const ttlMs = ttlSeconds ? ttlSeconds * 1000 : this.defaultTtlMs;
    const expiresAt = now + ttlMs;

    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      this.purgeExpired();
      if (this.cache.size >= this.maxEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
    }

    const cachedData: CachedRepositoryData = {
      ...data,
      cachedAt: now,
      expiresAt
    };

    this.cache.set(key, { data: cachedData, expiresAt });
  }

  public has(
    owner: string,
    repo: string,
    sha: string,
    subfolder?: string,
    authScope?: string
  ): boolean {
    return this.get(owner, repo, sha, subfolder, authScope) !== null;
  }

  public delete(
    owner: string,
    repo: string,
    sha: string,
    subfolder?: string,
    authScope?: string
  ): boolean {
    const key = this.buildKey(owner, repo, sha, subfolder, authScope);
    return this.cache.delete(key);
  }

  public clear(): void {
    this.cache.clear();
  }

  public purgeExpired(): number {
    const now = Date.now();
    let purged = 0;
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
        purged++;
      }
    }
    return purged;
  }

  public size(): number {
    this.purgeExpired();
    return this.cache.size;
  }
}

export const serverIndexCache = ServerIndexCache.getInstance(
  process.env.INDEX_CACHE_TTL_SECONDS ? parseInt(process.env.INDEX_CACHE_TTL_SECONDS, 10) : 3600,
  100
);
