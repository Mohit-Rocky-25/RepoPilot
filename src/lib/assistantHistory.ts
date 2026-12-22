export interface StoredAssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  citations?: Array<{
    filePath: string;
    startLine: number;
    endLine: number;
    verified?: boolean;
  }>;
  [key: string]: unknown;
}

const LEGACY_CHAT_PREFIX = "REPOPILOT_CHAT_";

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
      const candidate = (globalThis as { localStorage?: Storage }).localStorage;
      if (candidate && typeof candidate.getItem === "function") {
        return candidate;
      }
    }
  } catch {
    // Storage access blocked (e.g., private browsing or sandboxed iframe)
  }
  return null;
}

export function buildAssistantHistoryKey(repoFullName: string, revision?: string): string {
  const normalizedRepo = repoFullName.trim().toLowerCase();
  const cleanRevision = revision?.trim().toLowerCase();
  if (!cleanRevision) {
    return `${LEGACY_CHAT_PREFIX}${normalizedRepo}`;
  }
  return `${LEGACY_CHAT_PREFIX}${normalizedRepo}@${cleanRevision.slice(0, 12)}`;
}

function normalizeMessage(raw: unknown): StoredAssistantMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  if (item.role !== "user" && item.role !== "assistant") return null;
  if (typeof item.content !== "string") return null;

  let timestamp = Date.now();
  if (typeof item.timestamp === "number" && Number.isFinite(item.timestamp)) {
    timestamp = item.timestamp;
  } else if (typeof item.timestamp === "string") {
    const parsed = Date.parse(item.timestamp);
    if (Number.isFinite(parsed)) {
      timestamp = parsed;
    }
  }

  let citations: StoredAssistantMessage["citations"];
  if (Array.isArray(item.citations)) {
    const normalized = item.citations
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const c = entry as Record<string, unknown>;
        const filePath =
          typeof c.filePath === "string"
            ? c.filePath
            : typeof c.file === "string"
              ? c.file
              : "";
        if (!filePath) return null;
        const startLine = Number(c.startLine);
        const endLine = Number(c.endLine);
        if (!Number.isFinite(startLine) || !Number.isFinite(endLine)) return null;
        return {
          filePath,
          startLine,
          endLine,
          ...(typeof c.verified === "boolean" ? { verified: c.verified } : {})
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null);

    if (normalized.length > 0) {
      citations = normalized;
    }
  }

  return {
    ...item,
    id: item.id,
    role: item.role,
    content: item.content,
    timestamp,
    ...(citations ? { citations } : {})
  };
}

function readRawHistory(storage: Storage, key: string): { found: boolean; messages: StoredAssistantMessage[] } {
  try {
    const raw = storage.getItem(key);
    if (raw === null) {
      return { found: false, messages: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { found: false, messages: [] };
    }
    const messages = parsed
      .map(normalizeMessage)
      .filter((msg): msg is StoredAssistantMessage => msg !== null);
    return { found: true, messages };
  } catch {
    return { found: false, messages: [] };
  }
}

export function loadAssistantHistory(
  repoFullName: string,
  revision?: string
): StoredAssistantMessage[] {
  const storage = getStorage();
  if (!storage || !repoFullName?.trim()) return [];

  const primaryKey = buildAssistantHistoryKey(repoFullName, revision);
  const primary = readRawHistory(storage, primaryKey);
  if (primary.found) {
    return primary.messages;
  }

  // Fallback to legacy unrevisioned keys so existing snapshots keep working
  const legacyLowerKey = buildAssistantHistoryKey(repoFullName);
  if (legacyLowerKey !== primaryKey) {
    const legacyLower = readRawHistory(storage, legacyLowerKey);
    if (legacyLower.found) {
      return legacyLower.messages;
    }
  }

  const legacyExactKey = `${LEGACY_CHAT_PREFIX}${repoFullName.trim()}`;
  if (legacyExactKey !== primaryKey && legacyExactKey !== legacyLowerKey) {
    const legacyExact = readRawHistory(storage, legacyExactKey);
    if (legacyExact.found) {
      return legacyExact.messages;
    }
  }

  return [];
}

export function saveAssistantHistory(
  repoFullName: string,
  messages: StoredAssistantMessage[],
  revision?: string
): boolean {
  const storage = getStorage();
  if (!storage || !repoFullName?.trim()) return false;

  const key = buildAssistantHistoryKey(repoFullName, revision);
  try {
    storage.setItem(key, JSON.stringify(messages));
    return true;
  } catch {
    return false;
  }
}

export function clearAssistantHistory(repoFullName: string, revision?: string): void {
  const storage = getStorage();
  if (!storage || !repoFullName?.trim()) return;

  try {
    storage.removeItem(buildAssistantHistoryKey(repoFullName, revision));
    if (!revision?.trim()) {
      storage.removeItem(`${LEGACY_CHAT_PREFIX}${repoFullName.trim()}`);
    }
  } catch {
    // Ignore storage removal errors
  }
}
