export type OllamaDiagStatus = "connected" | "cors_blocked" | "offline";

export interface OllamaDiagnosticResult {
  status: OllamaDiagStatus;
  models: string[];
  message: string;
  corsCommands?: {
    unix: string;
    powershell: string;
  };
}

export async function diagnoseOllamaConnection(
  ollamaUrl: string,
  options: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    currentOrigin?: string;
    currentProtocol?: string;
  } = {}
): Promise<OllamaDiagnosticResult> {
  const cleanUrl = (ollamaUrl || "http://localhost:11434").trim().replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 3000;
  const fetchImpl = options.fetchImpl ?? fetch;

  const protocol =
    options.currentProtocol ??
    (typeof window !== "undefined" ? window.location.protocol : "http:");
  const origin =
    options.currentOrigin ??
    (typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : "https://repo-pilot-git.vercel.app");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(`${cleanUrl}/api/tags`, {
      method: "GET",
      signal: controller.signal
    });

    if (!res.ok) {
      return {
        status: "offline",
        models: [],
        message: `Ollama responded with HTTP ${res.status}. Deterministic search & AST exploration remain 100% functional.`
      };
    }

    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = Array.isArray(data.models)
      ? data.models.map((m) => m.name).filter((n): n is string => Boolean(n))
      : [];

    return {
      status: "connected",
      models,
      message:
        models.length > 0
          ? `Connected to Ollama (${models.length} local model${models.length === 1 ? "" : "s"} detected).`
          : "Connected to Ollama, but no local models are pulled yet."
    };
  } catch (err) {
    const isHttps = protocol === "https:";
    const isCorsOrPna =
      isHttps &&
      err instanceof TypeError &&
      /failed to fetch|networkerror|load failed/i.test(err.message);

    if (isCorsOrPna) {
      const targetOrigin = origin.startsWith("https://")
        ? origin
        : "https://repo-pilot-git.vercel.app";
      return {
        status: "cors_blocked",
        models: [],
        message:
          "Browser blocked HTTPS → localhost connection (CORS / Private Network Access). Restart Ollama with OLLAMA_ORIGINS allowed:",
        corsCommands: {
          unix: `OLLAMA_ORIGINS="${targetOrigin}" ollama serve`,
          powershell: `$env:OLLAMA_ORIGINS="${targetOrigin}"; ollama serve`
        }
      };
    }

    return {
      status: "offline",
      models: [],
      message:
        "Local Ollama is offline or unreachable. Deterministic search, Tree-sitter AST exploration, and issue triage remain 100% functional without Ollama."
    };
  } finally {
    clearTimeout(timer);
  }
}
