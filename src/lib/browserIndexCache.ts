import type { RepositoryFile, RepositoryReference } from "@repopilot/core";

export interface BrowserCachedIndex {
  key: string;
  owner: string;
  repo: string;
  commitSha: string;
  repository: RepositoryReference;
  tree: RepositoryFile[];
  fileContents?: Record<string, string>;
  symbols?: Record<string, unknown[]>;
  treeTruncated?: boolean;
  skippedReport?: any;
  timestamp: number;
}

const DB_NAME = "repopilot_cache";
const STORE_NAME = "parsed_indices";
const DB_VERSION = 1;

function isIndexedDBAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openDB(): Promise<IDBDatabase | null> {
  if (!isIndexedDBAvailable()) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event: any) => {
        const db = event.target.result as IDBDatabase;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        console.warn("Failed to open IndexedDB:", request.error);
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
}

export function buildCacheKey(owner: string, repo: string, commitSha: string): string {
  return `${(owner || "").toLowerCase().trim()}/${(repo || "").toLowerCase().trim()}@${(commitSha || "").toLowerCase().trim()}`;
}

export async function saveIndexToIndexedDB(
  owner: string,
  repo: string,
  commitSha: string,
  data: {
    repository: RepositoryReference;
    tree: RepositoryFile[];
    fileContents?: Record<string, string>;
    symbols?: Record<string, unknown[]>;
    treeTruncated?: boolean;
    skippedReport?: any;
  }
): Promise<boolean> {
  if (!isIndexedDBAvailable() || !owner || !repo || !commitSha) return false;

  const db = await openDB();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const key = buildCacheKey(owner, repo, commitSha);

      const entry: BrowserCachedIndex = {
        key,
        owner: owner.toLowerCase().trim(),
        repo: repo.toLowerCase().trim(),
        commitSha: commitSha.toLowerCase().trim(),
        repository: data.repository,
        tree: data.tree,
        fileContents: data.fileContents,
        symbols: data.symbols,
        treeTruncated: Boolean(data.treeTruncated),
        skippedReport: data.skippedReport,
        timestamp: Date.now()
      };

      const req = store.put(entry);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getIndexFromIndexedDB(
  owner: string,
  repo: string,
  commitSha: string
): Promise<BrowserCachedIndex | null> {
  if (!isIndexedDBAvailable() || !owner || !repo || !commitSha) return null;

  const db = await openDB();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const key = buildCacheKey(owner, repo, commitSha);

      const req = store.get(key);
      req.onsuccess = () => {
        resolve(req.result || null);
      };
      req.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
}

const TRIAGE_CACHE_TTL_MS = 10 * 60 * 1000;

export async function saveTriageToIndexedDB<T>(
  owner: string,
  repo: string,
  items: T[]
): Promise<boolean> {
  if (!isIndexedDBAvailable() || !owner || !repo) return false;
  const db = await openDB();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const key = `triage:${owner.toLowerCase().trim()}/${repo.toLowerCase().trim()}`;
      const req = store.put({
        key,
        owner: owner.toLowerCase().trim(),
        repo: repo.toLowerCase().trim(),
        items,
        timestamp: Date.now()
      });
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getTriageFromIndexedDB<T>(
  owner: string,
  repo: string
): Promise<T[] | null> {
  if (!isIndexedDBAvailable() || !owner || !repo) return null;
  const db = await openDB();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const key = `triage:${owner.toLowerCase().trim()}/${repo.toLowerCase().trim()}`;
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result as { items?: T[]; timestamp?: number } | undefined;
        if (!res || !Array.isArray(res.items) || !res.timestamp) {
          resolve(null);
          return;
        }
        if (Date.now() - res.timestamp > TRIAGE_CACHE_TTL_MS) {
          resolve(null);
          return;
        }
        resolve(res.items);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function updateCachedFilesInIndexedDB(
  owner: string,
  repo: string,
  commitSha: string,
  newFiles: Record<string, string>
): Promise<boolean> {
  const existing = await getIndexFromIndexedDB(owner, repo, commitSha);
  if (!existing) return false;
  return saveIndexToIndexedDB(owner, repo, commitSha, {
    repository: existing.repository,
    tree: existing.tree,
    fileContents: { ...(existing.fileContents || {}), ...newFiles },
    symbols: existing.symbols,
    treeTruncated: existing.treeTruncated,
    skippedReport: existing.skippedReport
  });
}

export async function updateCachedSymbolsInIndexedDB(
  owner: string,
  repo: string,
  commitSha: string,
  newSymbols: Record<string, unknown[]>
): Promise<boolean> {
  const existing = await getIndexFromIndexedDB(owner, repo, commitSha);
  if (!existing) return false;
  return saveIndexToIndexedDB(owner, repo, commitSha, {
    repository: existing.repository,
    tree: existing.tree,
    fileContents: existing.fileContents,
    symbols: { ...(existing.symbols || {}), ...newSymbols },
    treeTruncated: existing.treeTruncated,
    skippedReport: existing.skippedReport
  });
}

export async function deleteIndexFromIndexedDB(
  owner: string,
  repo: string,
  commitSha: string
): Promise<boolean> {
  if (!isIndexedDBAvailable()) return false;

  const db = await openDB();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const key = buildCacheKey(owner, repo, commitSha);

      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
