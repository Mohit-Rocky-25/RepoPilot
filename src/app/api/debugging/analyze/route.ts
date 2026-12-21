import { NextRequest, NextResponse } from "next/server";
import { StackTraceParser, HypothesisEngine } from "@repopilot/debugging";
import { createModelProvider, redactSecret } from "@repopilot/ai";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  validateFilePath,
  sanitizeErrorMessage
} from "@/lib/security";
import { enforceRateLimit, checkPayloadSize } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";
import { buildFocusedFileContext } from "@/lib/debugWorkbench";

export async function POST(req: NextRequest) {
  let customApiKey: string | undefined;

  try {
    // 1. DoS Defense: Body size cap (128 KB to accommodate focused local snippets safely)
    const sizeCheck = checkPayloadSize(req, 131072);
    if (sizeCheck) return sizeCheck;

    // 2. IP Rate Limiting (20 req/min for compute-heavy debugging analysis)
    const rateCheck = await enforceRateLimit(req, "debug");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    // Read optional AI headers
    customApiKey = req.headers.get("x-ai-key") || undefined;
    const headerProvider = req.headers.get("x-ai-provider") as
      "ollama" | "openai-compatible" | "hosted" | "offline" | null;
    const headerBaseUrl = req.headers.get("x-ai-base-url") || undefined;
    const headerModel = req.headers.get("x-ai-model") || undefined;

    const body = await req.json();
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
      const entries = Object.entries(inMemorySnippets as Record<string, unknown>).slice(0, 4);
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

    // 6. Optional AI Patch Draft using a focused crash window around the failing line
    let aiDiffProposal: string | undefined;
    let aiStatus: "used" | "unavailable" | "failed" | "skipped" = "skipped";
    let aiNote: string | undefined;

    if (customApiKey || headerProvider === "ollama") {
      try {
        const provider = createModelProvider({
          type: headerProvider === "ollama" ? "ollama" : "openai-compatible",
          baseUrl: headerBaseUrl || "http://localhost:11434",
          apiKey: customApiKey,
          model: headerModel || "qwen2.5-coder:7b"
        });
        const avail = await provider.isAvailable();
        if (!avail.available) {
          aiStatus = "unavailable";
          aiNote =
            avail.error ||
            "Configured AI provider is unreachable. Showing deterministic analysis instead.";
        } else {
          const culprit = parsedTrace.frames.find((f) => f.isUserCode) || parsedTrace.frames[0];
          const fileContent = culprit ? fileSnippets.get(culprit.filePath) : undefined;
          if (culprit && fileContent) {
            const focusedWindow = buildFocusedFileContext(fileContent, culprit.lineNumber, 45);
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
              `Focused source window for ${culprit.filePath} (centered on line ${culprit.lineNumber}):\n${focusedWindow}`,
              `Generate ONLY a minimal valid unified diff fixing this bug. Start with --- a/${culprit.filePath} and +++ b/${culprit.filePath}. Preserve exact surrounding context lines without line-number prefixes. Do not include markdown commentary.`
            ]
              .filter(Boolean)
              .join("\n\n");

            const diffRaw = await provider.generate({
              model: headerModel || "qwen2.5-coder:7b",
              prompt,
              systemPrompt:
                "You are a precise patch generator. Output ONLY a valid unified diff matching exact original lines, without prose or fences."
            });
            const match = /--- a\/[^\n]*\n\+\+\+ b\/[\s\S]*/.exec(diffRaw);
            if (match) {
              aiDiffProposal = match[0].replace(/```/g, "").trim();
              aiStatus = "used";
              aiNote = `Unified diff drafted by ${headerModel || "configured model"} and validated in memory.`;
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
          customApiKey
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

    return NextResponse.json({
      success: true,
      parsedTrace,
      ...analysis,
      aiStatus,
      aiNote,
      rateLimit: rateLimitOut
    });
  } catch (error: any) {
    const safeError = sanitizeErrorMessage(
      redactSecret(error.message || "Failed to analyze bug report.", customApiKey)
    );
    return NextResponse.json({ error: safeError }, { status: 500 });
  }
}
