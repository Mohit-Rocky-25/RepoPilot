import { NextRequest, NextResponse } from "next/server";
import { StackTraceParser, HypothesisEngine } from "@repopilot/debugging";
import { createModelProvider, redactSecret } from "@repopilot/ai";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  validateFilePath,
  validateAiEndpoint,
  sanitizeErrorMessage
} from "@/lib/security";
import { enforceRateLimit, readJsonWithSizeLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";

const MAX_DEBUG_PAYLOAD_BYTES = 262144; // 256 KB

/**
 * Extracts ONLY the unified diff block from LLM output, trimming leading/trailing
 * prose or markdown fences before passing to DiffValidator.
 */
function extractUnifiedDiffBlock(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const startIdx = lines.findIndex(
    (line, idx) => line.startsWith("--- a/") && idx + 1 < lines.length && lines[idx + 1].startsWith("+++ b/")
  );
  if (startIdx === -1) return null;

  const kept: string[] = [lines[startIdx], lines[startIdx + 1]];
  let inHunk = false;

  for (let i = startIdx + 2; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) {
      break;
    }
    if (line.startsWith("@@ ")) {
      inHunk = true;
      kept.push(line);
      continue;
    }
    if (inHunk) {
      if (
        line.startsWith("+") ||
        line.startsWith("-") ||
        line.startsWith(" ") ||
        line.startsWith("\\ No newline at end of file")
      ) {
        kept.push(line);
        continue;
      }
      if (line.trim() === "") {
        // Stop on blank line if next line is not diff content (trailing prose separator)
        const next = lines[i + 1];
        if (!next || (!next.startsWith("@@ ") && !next.startsWith("+") && !next.startsWith("-") && !next.startsWith(" "))) {
          break;
        }
        kept.push(" ");
        continue;
      }
      // Non-diff prose line after hunks -> stop
      break;
    }
    if (line.startsWith("index ") || line.startsWith("diff --git ")) {
      continue;
    }
    if (line.trim() !== "") {
      break;
    }
  }

  return inHunk ? kept.join("\n").trim() : null;
}

/**
 * Formats a clean verbatim source window WITHOUT line-number prefixes so LLM diff
 * output matches exact repository lines cleanly.
 */
function buildRawDiffSourceWindow(
  content: string,
  crashLine: number,
  radius = 45
): { header: string; source: string } {
  const allLines = content.split(/\r?\n/);
  const totalLines = allLines.length;
  if (totalLines <= 120) {
    return {
      header: `Lines 1-${totalLines} of ${totalLines} (crashing line ${crashLine}, verbatim source without line numbers)`,
      source: allLines.join("\n")
    };
  }
  const target = Math.max(1, Math.min(crashLine || 1, totalLines));
  const winStart = Math.max(1, target - radius);
  const winEnd = Math.min(totalLines, target + radius);
  return {
    header: `Lines ${winStart}-${winEnd} of ${totalLines} (crashing line ${target}, verbatim source without line numbers)`,
    source: allLines.slice(winStart - 1, winEnd).join("\n")
  };
}

export async function POST(req: NextRequest) {
  let customApiKey: string | undefined;

  try {
    // 1. IP Rate Limiting (20 req/min for compute-heavy debugging analysis)
    const rateCheck = await enforceRateLimit(req, "debug");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    // 2. DoS Defense: Body size cap (256 KB, enforced on both Content-Length and actual chunked body bytes)
    const { data: body, errorResponse: bodyError } = await readJsonWithSizeLimit<any>(
      req,
      MAX_DEBUG_PAYLOAD_BYTES
    );
    if (bodyError || !body || typeof body !== "object") {
      return (
        bodyError ||
        NextResponse.json({ error: "Invalid JSON request body.", code: "INVALID_JSON" }, { status: 400 })
      );
    }

    // Read optional AI headers
    customApiKey = req.headers.get("x-ai-key") || undefined;
    const headerProvider = req.headers.get("x-ai-provider") as
      | "ollama"
      | "openai-compatible"
      | "hosted"
      | "offline"
      | null;
    const headerBaseUrl = req.headers.get("x-ai-base-url") || undefined;
    const headerModel = req.headers.get("x-ai-model") || undefined;

    const {
      owner,
      repo,
      sha,
      title,
      description,
      stackTrace,
      isLocal,
      repoFilePaths: clientRepoPaths,
      inMemorySnippets
    } = body as {
      owner?: string;
      repo?: string;
      sha?: string;
      title?: string;
      description?: string;
      stackTrace?: string;
      isLocal?: boolean;
      repoFilePaths?: unknown;
      inMemorySnippets?: unknown;
    };

    // 3. Strict Input Validation
    if (!isLocal && (!validateGitHubOwner(owner || "") || !validateGitHubRepo(repo || ""))) {
      return NextResponse.json(
        { error: "Invalid repository identifier. Owner and repo must be alphanumeric." },
        { status: 400 }
      );
    }

    if (!stackTrace || typeof stackTrace !== "string" || !stackTrace.trim()) {
      return NextResponse.json({ error: "Stack trace is required." }, { status: 400 });
    }

    if (sha && !isLocal && !validateGitRevision(sha)) {
      return NextResponse.json(
        { error: "Invalid git revision or commit SHA format." },
        { status: 400 }
      );
    }

    // P0 SSRF Defense: validate caller-supplied x-ai-base-url BEFORE creating any provider
    const isExplicitOffline = headerProvider === "offline";
    const isExplicitHosted = headerProvider === "hosted";
    const isLocalOllama = headerProvider === "ollama";
    if (!isExplicitOffline && !isExplicitHosted && headerBaseUrl) {
      const endpointValidation = await validateAiEndpoint(headerBaseUrl, {
        allowLoopbackOllama: isLocalOllama
      });
      if (!endpointValidation.valid) {
        return NextResponse.json(
          { error: endpointValidation.reason || "Invalid AI endpoint (SSRF defense)." },
          { status: 400 }
        );
      }
    }

    const safeTitle = typeof title === "string" ? title.slice(0, 256) : "Runtime Issue";
    const safeDesc = typeof description === "string" ? description.slice(0, 2000) : "";
    const safeOwner = isLocal ? (owner || "local").slice(0, 100) : (owner as string);
    const safeRepo = isLocal ? (repo || "workspace").slice(0, 100) : (repo as string);
    const safeSha = sha || (isLocal ? "LOCAL" : "HEAD");

    // Seed validated in-memory snippets (supports local workspaces + zero-fetch GitHub repos)
    const fileSnippets = new Map<string, string>();
    if (
      inMemorySnippets &&
      typeof inMemorySnippets === "object" &&
      !Array.isArray(inMemorySnippets)
    ) {
      const entries = Object.entries(inMemorySnippets as Record<string, unknown>).slice(0, 8);
      for (const [fPath, content] of entries) {
        if (validateFilePath(fPath) && typeof content === "string" && content.length <= 102400) {
          fileSnippets.set(fPath, content);
        }
      }
    }

    let repoFilePaths: string[] = [];
    let rateLimitOut: unknown = undefined;
    let client: Awaited<ReturnType<typeof createServerGitHubClient>>["client"] | null = null;

    if (Array.isArray(clientRepoPaths) && clientRepoPaths.length > 0) {
      repoFilePaths = clientRepoPaths
        .filter((p): p is string => typeof p === "string" && validateFilePath(p))
        .slice(0, 2000);
    }

    if (!isLocal && repoFilePaths.length === 0) {
      const gh = await createServerGitHubClient(req);
      client = gh.client;
      const tree = await client.fetchTree(safeOwner, safeRepo, safeSha);
      repoFilePaths = tree.map((f) => f.path);
      rateLimitOut = client.lastRateLimit;
    }

    // 4. Parse Stack Trace across Node, Python, Go, Rust, Java, C#
    const parsedTrace = StackTraceParser.parse(stackTrace, repoFilePaths);

    // 5. Fetch missing snippets for up to 3 culprit frames on GitHub repos
    if (!isLocal) {
      const framesToFetch = parsedTrace.frames
        .filter((f) => validateFilePath(f.filePath) && !fileSnippets.has(f.filePath))
        .slice(0, 3);

      if (framesToFetch.length > 0) {
        if (!client) {
          const gh = await createServerGitHubClient(req);
          client = gh.client;
        }
        const snippetResults = await Promise.allSettled(
          framesToFetch.map(async (frame) => {
            const content = await client!.fetchFileContent(
              safeOwner,
              safeRepo,
              safeSha,
              frame.filePath
            );
            return { filePath: frame.filePath, snippet: content };
          })
        );
        for (const res of snippetResults) {
          if (res.status === "fulfilled" && res.value) {
            fileSnippets.set(res.value.filePath, res.value.snippet);
          }
        }
        rateLimitOut = client.lastRateLimit;
      }
    }

    // 6. Optional AI Patch Draft using a clean verbatim source window (no line-number prefixes)
    let aiDiffProposal: string | undefined;
    let aiStatus: "used" | "diff_rejected" | "unavailable" | "failed" | "skipped" = "skipped";
    let aiNote: string | undefined;
    let activeModelName: string | undefined;

    let activeApiKey: string | undefined = isLocalOllama || isExplicitOffline ? undefined : customApiKey;
    let activeBaseUrl: string | undefined = headerBaseUrl;
    let activeModel: string | undefined = headerModel;
    let activeProviderType: "ollama" | "openai-compatible" | "offline" | null = null;

    if (!isExplicitOffline) {
      if (isExplicitHosted) {
        const isHostedEnabled = process.env.ENABLE_HOSTED_AI_FREE_TIER === "true";
        const hostedKey = process.env.HOSTED_AI_API_KEY?.trim();
        if (isHostedEnabled && hostedKey) {
          const freeTierRate = await enforceRateLimit(req, "hosted_free_tier");
          if (!freeTierRate.allowed && freeTierRate.response) {
            return freeTierRate.response;
          }
          activeProviderType = "openai-compatible";
          activeApiKey = hostedKey;
          activeBaseUrl = process.env.HOSTED_AI_BASE_URL || "https://api.openai.com/v1";
          activeModel = process.env.HOSTED_AI_MODEL || "gpt-4o-mini";
        } else {
          aiStatus = "unavailable";
          aiNote =
            "Hosted Free AI is not configured on this server (HOSTED_AI_API_KEY unset). Showing deterministic analysis instead.";
        }
      } else if (isLocalOllama) {
        activeProviderType = "ollama";
        activeBaseUrl = headerBaseUrl || process.env.OLLAMA_BASE_URL || "http://localhost:11434";
        activeModel = headerModel || process.env.DEFAULT_MODEL || "qwen2.5-coder:7b";
      } else if (customApiKey) {
        activeProviderType = "openai-compatible";
        activeBaseUrl = headerBaseUrl || "https://api.openai.com/v1";
        activeModel = headerModel || "gpt-4o-mini";
      }
    }

    if (activeProviderType) {
      activeModelName = activeModel;
      try {
        const provider = createModelProvider({
          type: activeProviderType,
          baseUrl: activeBaseUrl,
          apiKey: activeApiKey,
          model: activeModel
        });
        const avail = await provider.isAvailable();
        if (!avail.available) {
          aiStatus = "unavailable";
          aiNote =
            redactSecret(avail.error || "", activeApiKey) ||
            "Configured AI provider is unreachable. Showing deterministic analysis instead.";
        } else {
          const culprit = parsedTrace.frames.find((f) => f.isUserCode) || parsedTrace.frames[0];
          const fileContent = culprit ? fileSnippets.get(culprit.filePath) : undefined;
          if (culprit && fileContent) {
            const rawWindow = buildRawDiffSourceWindow(fileContent, culprit.lineNumber, 45);
            const caller = parsedTrace.frames.find(
              (f) => f.isUserCode && f.filePath !== culprit.filePath
            );
            const callerContext = caller
              ? `\nCaller frame: ${caller.filePath}:${caller.lineNumber}${caller.functionName ? ` (${caller.functionName})` : ""}\n`
              : "";
            const prompt = [
              `Bug title: ${safeTitle}`,
              safeDesc ? `Context: ${safeDesc}` : "",
              `Stack trace:\n${stackTrace.slice(0, 1200)}`,
              callerContext,
              `Target file: ${culprit.filePath}\nRange metadata: ${rawWindow.header}\n${rawWindow.source}`,
              `Generate ONLY a minimal valid unified diff fixing this bug. Start with --- a/${culprit.filePath} and +++ b/${culprit.filePath}. Use accurate @@ -oldStart,oldCount +newStart,newCount @@ line numbers from the metadata above and copy context lines verbatim. Do not include prose or markdown fences.`
            ]
              .filter(Boolean)
              .join("\n\n");

            const diffRaw = await provider.generate({
              model: activeModel || "gpt-4o-mini",
              prompt,
              systemPrompt:
                "You are a precise patch generator. Output ONLY a valid unified diff matching exact original lines, without prose or fences."
            });
            const extractedDiff = extractUnifiedDiffBlock(diffRaw);
            if (extractedDiff) {
              aiDiffProposal = extractedDiff;
            } else {
              aiStatus = "failed";
              aiNote =
                "AI response did not contain a valid unified diff; showing deterministic scaffold.";
            }
          } else {
            aiStatus = "skipped";
            aiNote = "No mapped source file content available for AI diff drafting.";
          }
        }
      } catch (err: any) {
        aiStatus = "failed";
        aiNote = redactSecret(
          err?.message || "AI diff generation failed; falling back to deterministic analysis.",
          activeApiKey
        );
      }
    }

    // 7. Formulate Hypotheses & In-Memory Validated Patch
    const analysis = HypothesisEngine.analyze(
      `${safeOwner}/${safeRepo}`,
      safeSha,
      safeTitle,
      safeDesc,
      parsedTrace,
      fileSnippets,
      aiDiffProposal,
      repoFilePaths
    );

    // P0 Honest diff status: compute aiStatus/aiNote AFTER HypothesisEngine calls DiffValidator!
    if (aiDiffProposal) {
      if (analysis.candidatePatch) {
        aiStatus = "used";
        aiNote = `Unified diff drafted by ${activeModelName || "configured model"} and applied in memory against ${analysis.candidatePatch.filePath} (unverified: run tests before merging).`;
      } else {
        aiStatus = "diff_rejected";
        aiNote =
          analysis.diffValidation && !analysis.diffValidation.valid
            ? `AI diff rejected by in-memory validator: ${analysis.diffValidation.error}`
            : "AI diff was dropped because it did not target a file matched in the stack trace.";
      }
    }

    const frameSnippets: Record<string, string> = {};
    for (const [fp, content] of fileSnippets.entries()) {
      frameSnippets[fp] = content;
    }

    return NextResponse.json({
      success: true,
      parsedTrace,
      ...analysis,
      frameSnippets,
      aiStatus,
      aiNote,
      rateLimit: rateLimitOut
    });
  } catch (error: any) {
    const rawStatus = Number(error?.status || error?.response?.status);
    const status = [400, 401, 403, 404, 429].includes(rawStatus) ? rawStatus : 500;
    const safeError = sanitizeErrorMessage(
      redactSecret(error.message || "Failed to analyze bug report.", customApiKey)
    );
    return NextResponse.json({ error: safeError }, { status });
  }
}
