import { NextRequest, NextResponse } from "next/server";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  validateFilePath,
  sanitizeErrorMessage
} from "@/lib/security";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";

export async function GET(req: NextRequest) {
  try {
    // 1. IP Rate Limiting (60 req/min)
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const { searchParams } = new URL(req.url);
    const owner = searchParams.get("owner");
    const repo = searchParams.get("repo");
    let sha = searchParams.get("sha")?.trim();
    const blobSha = searchParams.get("blobSha")?.trim();
    const path = searchParams.get("path");

    // Default sha to HEAD if empty, missing, or literal undefined/null string
    if (!sha || sha === "undefined" || sha === "null") {
      sha = "HEAD";
    }

    if (!owner || !repo || !path) {
      return NextResponse.json(
        { error: "Missing required parameters: owner, repo, path" },
        { status: 400 }
      );
    }

    // 2. Strict Input Validation (Traversal & SSRF defense)
    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid repository identifier." },
        { status: 400 }
      );
    }

    if (!validateGitRevision(sha) || (blobSha && !validateGitRevision(blobSha))) {
      return NextResponse.json(
        { error: "Invalid git revision format." },
        { status: 400 }
      );
    }

    if (!validateFilePath(path)) {
      return NextResponse.json(
        { error: "Invalid path traversal attempt." },
        { status: 400 }
      );
    }

    const { client } = await createServerGitHubClient(req);
    const content = await client.fetchFileContent(owner, repo, sha, path, blobSha || undefined);

    return NextResponse.json({
      success: true,
      path,
      content,
      rateLimit: client.lastRateLimit
    });
  } catch (error: any) {
    const status =
      typeof error?.status === "number" && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    return NextResponse.json(
      {
        error: sanitizeErrorMessage(error?.message, "Failed to retrieve file content."),
        ...(error?.code ? { code: error.code } : {}),
        ...(error?.resetAt ? { resetAt: error.resetAt } : {})
      },
      { status }
    );
  }
}
