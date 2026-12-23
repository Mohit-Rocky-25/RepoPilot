import { NextRequest, NextResponse } from "next/server";
import { fetchPull } from "@/lib/githubPull";
import { readPullRequest } from "@/lib/pullRequestReader";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { resolveServerGitHubAuth } from "@/lib/resolveServerGitHubAuth";
import { validateGitHubOwner, validateGitHubRepo } from "@/lib/security";
import { errorResponse, readRepository } from "@/lib/serverRepository";

export const dynamic = "force-dynamic";
// A cold instance downloads and parses the whole archive first
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "debug", "pulls");
    if (!rateCheck.allowed && rateCheck.response) return rateCheck.response;

    const { owner, repo, number } = await req.json();
    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo) || !Number.isInteger(number) || number < 1) {
      return NextResponse.json({ error: "Paste a link to a GitHub pull request." }, { status: 400 });
    }
    const auth = await resolveServerGitHubAuth(req);
    const { pull, files } = await fetchPull(owner, repo, number, auth.authHeader ? { Authorization: auth.authHeader } : {});
    const { contents, partial } = await readRepository(req, { owner, repo, sha: pull.baseSha });
    return NextResponse.json({
      owner,
      repo,
      pull,
      report: await readPullRequest(contents, files),
      partial: partial || files.length < pull.changedFiles
    });
  } catch (error) {
    return errorResponse(error, "The pull request could not be read.");
  }
}
