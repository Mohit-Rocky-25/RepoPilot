import { NextRequest, NextResponse } from "next/server";
import { OllamaProvider, OpenAICompatibleProvider } from "@repopilot/ai";
import { rateLimiter, getClientIp } from "@/lib/rateLimiter";
import { validateAiEndpoint } from "@/lib/security";
import { isOAuthEnabled } from "@/lib/featureFlags";

export async function GET(req: NextRequest) {
  const clientIp = getClientIp(req);
  const limitCheck = rateLimiter.check(`ai:capabilities:${clientIp}`, 60, 60000);
  if (!limitCheck.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${limitCheck.resetInSeconds}s.` },
      { status: 429 }
    );
  }

  // 1. Check local Ollama status
  const { searchParams } = new URL(req.url);
  const ollamaUrl = searchParams.get("ollamaUrl") || "http://localhost:11434";
  const ollamaValidation = await validateAiEndpoint(ollamaUrl, { allowLoopbackOllama: true });

  let ollamaAvailable = false;
  let ollamaModels: string[] = [];
  let ollamaError: string | undefined;

  if (ollamaValidation.valid) {
    try {
      const ollama = new OllamaProvider(ollamaUrl);
      const status = await ollama.isAvailable();
      ollamaAvailable = status.available;
      ollamaModels = status.models || [];
      ollamaError = status.error;
    } catch (e: unknown) {
      ollamaError = e instanceof Error ? e.message : "Failed to query local Ollama";
    }
  } else {
    ollamaError = ollamaValidation.reason;
  }

  // 2. Check OpenAI-compatible BYO-key status if provided in headers
  const customApiKey = req.headers.get("x-ai-key");
  const customBaseUrl = req.headers.get("x-ai-base-url") || "https://api.openai.com/v1";
  let customAvailable = false;
  let customError: string | undefined;

  if (customApiKey) {
    const customValidation = await validateAiEndpoint(customBaseUrl, { allowLoopbackOllama: false });
    if (customValidation.valid) {
      const customProvider = new OpenAICompatibleProvider({
        baseUrl: customBaseUrl,
        apiKey: customApiKey
      });
      const customStatus = await customProvider.isAvailable();
      customAvailable = customStatus.available;
      customError = customStatus.error;
    } else {
      customError = customValidation.reason;
    }
  }

  // 3. Check Hosted Free-Tier capability (env-backed, rate-limited to 3 req/hr per IP)
  const hostedFlagEnabled = process.env.ENABLE_HOSTED_AI_FREE_TIER === "true";
  const hostedKeyConfigured = Boolean(process.env.HOSTED_AI_API_KEY?.trim());
  const hostedAvailable = hostedFlagEnabled && hostedKeyConfigured;
  const hostedModel = process.env.HOSTED_AI_MODEL || "gpt-4o-mini";

  // 4. Auth provider configuration status (reconciles server/public feature flags cleanly)
  const githubAuthConfigured = Boolean(
    (process.env.AUTH_GITHUB_ID?.trim() || process.env.GITHUB_CLIENT_ID?.trim()) &&
      (process.env.AUTH_GITHUB_SECRET?.trim() || process.env.GITHUB_CLIENT_SECRET?.trim())
  );
  const googleAuthConfigured = Boolean(
    (process.env.AUTH_GOOGLE_ID?.trim() || process.env.GOOGLE_CLIENT_ID?.trim()) &&
      (process.env.AUTH_GOOGLE_SECRET?.trim() || process.env.GOOGLE_CLIENT_SECRET?.trim())
  );
  const githubAppOAuth = isOAuthEnabled();

  return NextResponse.json({
    authProviders: {
      github: githubAuthConfigured,
      google: googleAuthConfigured,
      githubAppOAuth
    },
    providers: {
      hosted: {
        type: "hosted",
        name: "Hosted Free AI",
        available: hostedAvailable,
        flagEnabled: hostedFlagEnabled,
        configured: hostedKeyConfigured,
        model: hostedModel,
        rateLimit: "3 req/hr per IP",
        description: hostedAvailable
          ? "Server-hosted AI model enabled for instant Q&A without local setup or personal API keys."
          : "Requires ENABLE_HOSTED_AI_FREE_TIER=true and HOSTED_AI_API_KEY configured on the server."
      },
      ollama: {
        type: "ollama",
        name: "Local Ollama",
        available: ollamaAvailable,
        endpoint: ollamaUrl,
        models: ollamaModels,
        error: ollamaError,
        description: "Zero-cost local inference via Ollama (runs browser-direct to localhost:11434 when CORS OLLAMA_ORIGINS is enabled)."
      },
      "openai-compatible": {
        type: "openai-compatible",
        name: "OpenAI-Compatible (BYO Key)",
        available: customAvailable,
        configured: Boolean(customApiKey),
        requiresKey: true,
        error: customError,
        description: "Bring-your-own-key for OpenAI, Groq, Google Gemini, OpenRouter, or DeepSeek. Stored in sessionStorage only."
      },
      offline: {
        type: "offline",
        name: "Offline (Deterministic Only)",
        available: true,
        description: "Deterministic AST, symbol, and code-window search with verified citations. Always available with 100% reliability."
      }
    },
    activeMode: customAvailable
      ? "openai-compatible"
      : hostedAvailable
      ? "hosted"
      : ollamaAvailable
      ? "ollama"
      : "offline"
  });
}
