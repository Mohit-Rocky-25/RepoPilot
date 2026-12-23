import { NextRequest, NextResponse } from "next/server";
import { lookupSymbol } from "@repopilot/navigation";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";
import {
  sanitizeErrorMessage,
  validateFilePath,
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision
} from "@/lib/security";

export const dynamic = "force-dynamic";
// A cold instance downloads the whole archive first
export const maxDuration = 60;

const isPosition = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1;

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "general", "symbols");
    if (!rateCheck.allowed && rateCheck.response) return rateCheck.response;

    const { owner, repo, sha, file, line, column } = await req.json();
    if (
      !validateGitHubOwner(owner) ||
      !validateGitHubRepo(repo) ||
      !validateGitRevision(sha) ||
      !validateFilePath(file) ||
      !isPosition(line) ||
      !isPosition(column)
    ) {
      return NextResponse.json({ error: "Invalid repository, file or position." }, { status: 400 });
    }

    const { client } = await createServerGitHubClient(req);
    const commitSha: string = sha || (await client.resolveRevision(owner, repo)).commitSha;
    await client.fetchTree(owner, repo, commitSha);
    const contents = client.getCachedContents(owner, repo, commitSha);
    if (!contents) {
      return NextResponse.json({ error: "This repository is too large to look names up in." }, { status: 413 });
    }
    if (!contents.has(file)) {
      return NextResponse.json({ error: "This file is too large to look names up in." }, { status: 404 });
    }
    return NextResponse.json({ sha: commitSha, symbol: await lookupSymbol({ contents, filePath: file, line, column }) });
  } catch (error) {
    const status = (error as { status?: unknown })?.status;
    return NextResponse.json(
      { error: sanitizeErrorMessage((error as Error)?.message, "This name could not be looked up.") },
      { status: typeof status === "number" && status >= 400 && status < 600 ? status : 500 }
    );
  }
}
