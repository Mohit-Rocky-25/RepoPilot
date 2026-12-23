import { NextRequest, NextResponse } from "next/server";
import { parseGitHubRepoTarget } from "@repopilot/core";
import { MAX_REPO_FILES, MAX_TEXT_FILE_BYTES } from "@repopilot/github";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { sanitizeErrorMessage, validateFilePath, validateGitRevision } from "@/lib/security";
import { serverIndexCache } from "@/lib/serverIndexCache";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";
import { z } from "zod";

// Configures maximum execution budget for serverless runtimes (60 seconds)
export const maxDuration = 60;

const ImportRequestSchema = z.object({
  url: z.string().trim().min(1).max(512),
  sha: z.string().trim().max(128).optional(),
  ref: z.string().trim().max(128).optional(),
  subfolder: z.string().trim().max(256).optional()
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { url, sha, ref, subfolder } = ImportRequestSchema.parse(body);

    const parsedTarget = parseGitHubRepoTarget(url);
    if (!parsedTarget) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Must be a valid GitHub repository link (e.g., https://github.com/owner/repo, git@github.com:owner/repo.git, or owner/repo)"
        },
        { status: 400 }
      );
    }

    const { owner, repo } = parsedTarget;
    const targetRef = sha || ref || parsedTarget.ref;
    const rawSubfolder = subfolder || parsedTarget.subpath;
    const cleanSubfolder = rawSubfolder ? rawSubfolder.trim().replace(/^\/+|\/+$/g, "") : null;

    if (targetRef && !validateGitRevision(targetRef)) {
      return NextResponse.json(
        { success: false, error: "Invalid git revision or branch format." },
        { status: 400 }
      );
    }

    if (cleanSubfolder && !validateFilePath(cleanSubfolder)) {
      return NextResponse.json(
        { success: false, error: "Invalid subfolder path." },
        { status: 400 }
      );
    }

    const { client, auth } = await createServerGitHubClient(req);

    // Fast-path: Serve cached immutable-SHA snapshots under the lighter "general" bucket
    // so browsing/switching already-indexed repos does not burn the strict 5/min "ingest" budget.
    if (sha) {
      const cached = serverIndexCache.get(
        owner,
        repo,
        sha,
        cleanSubfolder || undefined,
        auth.authScope
      );
      if (cached) {
        const generalCheck = await enforceRateLimit(req, "general");
        if (!generalCheck.allowed && generalCheck.response) {
          return generalCheck.response;
        }
        return NextResponse.json({
          success: true,
          repository: cached.repository,
          revision: cached.revision,
          tree: cached.tree,
          treeTruncated: Boolean(cached.treeTruncated),
          skippedReport: cached.skippedReport,
          rateLimit: cached.rateLimit ?? client.lastRateLimit,
          cached: true
        });
      }
    }

    // Enforce IP rate limit for uncached GitHub tarball/tree ingestion
    const rateCheck = await enforceRateLimit(req, "ingest");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    // 1. Fetch Repository Metadata and target Revision concurrently
    const [repository, targetRevision] = await Promise.all([
      client.fetchRepository(owner, repo),
      targetRef
        ? client.resolveRevision(owner, repo, targetRef).catch(() => null)
        : client.resolveRevision(owner, repo, "HEAD").catch(() => null)
    ]);

    // If revision resolution did not succeed, resolve using repository's default branch
    const revision =
      targetRevision ||
      (await client.resolveRevision(owner, repo, targetRef || repository.defaultBranch));

    // Check principal-scoped server index cache with resolved immutable commit SHA
    const cachedBySha = serverIndexCache.get(
      owner,
      repo,
      revision.commitSha,
      cleanSubfolder || undefined,
      auth.authScope
    );
    if (cachedBySha) {
      return NextResponse.json({
        success: true,
        repository: cachedBySha.repository,
        revision: cachedBySha.revision,
        tree: cachedBySha.tree,
        treeTruncated: Boolean(cachedBySha.treeTruncated),
        skippedReport: cachedBySha.skippedReport,
        rateLimit: client.lastRateLimit,
        cached: true
      });
    }

    // 2. Fetch Repository Tree using commitSha for tarball extraction and treeSha for Trees fallback
    const tree = await client.fetchTree(owner, repo, revision.commitSha, revision.treeSha);

    // 3. Filter by subfolder if requested & apply clean cap
    let filteredTree = tree;
    if (cleanSubfolder) {
      filteredTree = tree.filter(
        (f) => f.path === cleanSubfolder || f.path.startsWith(cleanSubfolder + "/")
      );
    }

    const extraOverCap = Math.max(0, filteredTree.length - MAX_REPO_FILES);
    if (extraOverCap > 0) {
      filteredTree = filteredTree.slice(0, MAX_REPO_FILES);
    }

    const upstreamSkipped = client.lastSkippedReport;
    let binaryCount = 0;
    let tooLargeCount = 0;
    for (const f of filteredTree) {
      if (f.isBinary) binaryCount++;
      else if (f.size > MAX_TEXT_FILE_BYTES) tooLargeCount++;
    }

    const ignoredDirectory = upstreamSkipped?.ignoredDirectory ?? 0;
    const overFileCap = (upstreamSkipped?.overFileCap ?? 0) + extraOverCap;
    const symlinks = upstreamSkipped?.symlinks ?? 0;
    const oversizedFiles = upstreamSkipped?.oversizedFiles ?? 0;
    const finalTooLarge = cleanSubfolder
      ? tooLargeCount + oversizedFiles
      : Math.max(tooLargeCount, upstreamSkipped?.tooLarge ?? 0);
    const finalBinary = cleanSubfolder
      ? binaryCount
      : Math.max(binaryCount, upstreamSkipped?.binary ?? 0);

    const skippedReport = {
      totalSkipped: ignoredDirectory + finalBinary + finalTooLarge + overFileCap + symlinks,
      tooLarge: finalTooLarge,
      binary: finalBinary,
      ignoredDirectory,
      overFileCap,
      ...(symlinks > 0 ? { symlinks } : {}),
      ...(oversizedFiles > 0 ? { oversizedFiles } : {})
    };

    const repoData = {
      repository: {
        ...repository,
        selectedRevision: revision.commitSha
      },
      revision: {
        ...revision,
        ...(targetRef ? { ref: targetRef } : {})
      },
      tree: filteredTree,
      treeTruncated: Boolean(client.lastTreeTruncated || extraOverCap > 0),
      skippedReport,
      rateLimit: client.lastRateLimit
    };

    // Store in principal-scoped server-side index cache
    serverIndexCache.set(
      owner,
      repo,
      revision.commitSha,
      repoData,
      cleanSubfolder || undefined,
      undefined,
      auth.authScope
    );

    return NextResponse.json({
      success: true,
      ...repoData,
      cached: false
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        error: sanitizeErrorMessage(error.message, "Failed to import repository."),
        ...(error.code ? { code: error.code } : {}),
        ...(error.resetAt ? { resetAt: error.resetAt } : {})
      },
      { status: error.status || (error instanceof z.ZodError ? 400 : 400) }
    );
  }
}
