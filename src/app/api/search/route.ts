import { NextRequest, NextResponse } from "next/server";
import { globalRepoCache } from "@repopilot/github";
import { SearchEngine } from "@repopilot/search";
import { SearchQuerySchema, type RepositoryFile } from "@repopilot/core";
import { z } from "zod";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  validateFilePath,
  sanitizeErrorMessage
} from "@/lib/security";
import { getRepoSymbols } from "@/lib/repoSymbolIndex";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";

const MAX_CLIENT_FILES = 1500;
const MAX_HYDRATED_BYTES = 8 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    // 1. IP Rate Limiting (60 req/min)
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const body = await req.json();
    const { owner, repo, sha, query, type, language, pathPrefix, files, contents } = body;

    // 2. Strict Input Validation
    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid repository identifier. Owner and repo must be alphanumeric." },
        { status: 400 }
      );
    }

    if (sha && !validateGitRevision(sha)) {
      return NextResponse.json(
        { error: "Invalid git revision or commit SHA format." },
        { status: 400 }
      );
    }

    if (pathPrefix && !validateFilePath(pathPrefix)) {
      return NextResponse.json(
        { error: "Invalid pathPrefix traversal sequence." },
        { status: 400 }
      );
    }

    const validatedQuery = SearchQuerySchema.parse({
      query: typeof query === "string" ? query.slice(0, 256) : "",
      type: type || "all",
      language,
      pathPrefix
    });

    const targetSha = sha || "HEAD";
    const fileContents = new Map<string, string>();
    let totalContentBytes = 0;

    const addContent = (p: string, text: string) => {
      if (!validateFilePath(p) || fileContents.has(p)) return;
      if (totalContentBytes + text.length > MAX_HYDRATED_BYTES) return;
      fileContents.set(p, text);
      totalContentBytes += text.length;
    };

    // Hydrate optional client-supplied contents map
    if (contents && typeof contents === "object" && !Array.isArray(contents)) {
      for (const [rawPath, rawText] of Object.entries(contents)) {
        if (typeof rawText === "string") {
          addContent(rawPath, rawText);
        }
      }
    }

    // Use client-supplied files when provided; otherwise fetch tree via GitHubClient
    let searchFiles: RepositoryFile[] = [];
    let rateLimitOut;
    let archiveContents: Map<string, string> | undefined;

    if (Array.isArray(files) && files.length > 0) {
      for (const item of files.slice(0, MAX_CLIENT_FILES)) {
        if (!item || typeof item !== "object" || typeof item.path !== "string") continue;
        if (!validateFilePath(item.path)) continue;
        const text = typeof item.content === "string" ? item.content : undefined;
        if (text !== undefined) {
          addContent(item.path, text);
        }
        searchFiles.push({
          path: item.path,
          type: item.type === "tree" ? "tree" : "blob",
          sha: typeof item.sha === "string" && item.sha.length >= 7 ? item.sha : "0000000",
          size: typeof item.size === "number" ? item.size : text?.length ?? 0,
          language: typeof item.language === "string" ? item.language : undefined,
          extension: typeof item.extension === "string" ? item.extension : undefined,
          isBinary: Boolean(item.isBinary)
        });
      }
    } else {
      const { client } = await createServerGitHubClient(req);
      searchFiles = await client.fetchTree(owner, repo, targetSha);
      rateLimitOut = client.lastRateLimit;

      // Hydrate from principal+revision-scoped tarball cache at zero extra API calls
      const cachedRepo = globalRepoCache.get(client.buildRepoCacheKey(owner, repo, targetSha));
      if (cachedRepo) {
        archiveContents = cachedRepo.contents;
        for (const [p, text] of cachedRepo.contents.entries()) {
          addContent(p, text);
        }
      }
    }

    const symbols = await getRepoSymbols(searchFiles, archiveContents ?? fileContents);

    const engine = new SearchEngine({
      files: searchFiles,
      symbols,
      fileContents: fileContents.size > 0 ? fileContents : undefined
    });

    const results = engine.search(validatedQuery);
    const hasContents = fileContents.size > 0;
    const mode: "full" | "path-only" =
      validatedQuery.type === "path" || !hasContents ? "path-only" : "full";

    return NextResponse.json({
      success: true,
      query: validatedQuery.query,
      mode,
      hydratedFiles: fileContents.size,
      ...(mode === "path-only" && (validatedQuery.type === "text" || validatedQuery.type === "all")
        ? {
            notice:
              "File contents were not hydrated for this search; returning filename/path matches only."
          }
        : {}),
      results,
      count: results.length,
      ...(rateLimitOut ? { rateLimit: rateLimitOut } : {})
    });
  } catch (error: any) {
    const status =
      typeof error?.status === "number" && error.status >= 400 && error.status < 600
        ? error.status
        : error instanceof z.ZodError
        ? 400
        : 500;
    return NextResponse.json(
      { error: sanitizeErrorMessage(error?.message, "Search failed.") },
      { status }
    );
  }
}
