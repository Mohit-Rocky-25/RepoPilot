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

export async function probePythonEngineHealth(timeoutMs = 1000): Promise<boolean> {
  if (typeof fetch === "undefined") return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getPythonEngineBaseUrl()}/health`, {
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

async function postPythonEngine<T>(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs = 5000
): Promise<T | null> {
  if (typeof fetch === "undefined") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getPythonEngineBaseUrl()}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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
