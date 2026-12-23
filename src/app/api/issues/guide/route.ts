import { NextRequest, NextResponse } from "next/server";
import { fetchIssue } from "@/lib/githubIssue";
import { buildIssueGuide } from "@/lib/issueGuide";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient, resolveServerGitHubAuth } from "@/lib/resolveServerGitHubAuth";
import { sanitizeErrorMessage, validateGitHubOwner, validateGitHubRepo, validateGitRevision } from "@/lib/security";

export const dynamic = "force-dynamic";
// A cold instance downloads and parses the whole archive first
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "debug");
    if (!rateCheck.allowed && rateCheck.response) return rateCheck.response;

    const { owner, repo, number, sha } = await req.json();
    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo) || !Number.isInteger(number) || number < 1) {
      return NextResponse.json({ error: "Paste a link to a GitHub issue." }, { status: 400 });
    }

    if (sha !== undefined && !validateGitRevision(sha)) {
      return NextResponse.json({ error: "Invalid commit SHA." }, { status: 400 });
    }

    const auth = await resolveServerGitHubAuth(req);
    const { client } = await createServerGitHubClient(req);
    const [issue, commitSha] = await Promise.all([
      fetchIssue(owner, repo, number, auth.authHeader ? { Authorization: auth.authHeader } : {}),
      sha ?? client.resolveRevision(owner, repo).then((r) => r.commitSha)
    ]);
    const tree = await client.fetchTree(owner, repo, commitSha);
    const contents = client.getCachedContents(owner, repo, commitSha);
    if (!contents) {
      return NextResponse.json(
        { error: "This repository is too large to read in full, so its issues can't be matched to files." },
        { status: 413 }
      );
    }

    const guide = await buildIssueGuide({ title: issue.title, body: issue.body, tree, contents });
    const { body: _body, ...shown } = issue;
    return NextResponse.json({
      owner,
      repo,
      sha: commitSha,
      issue: shown,
      guide,
      partial: client.lastTreeTruncated
    });
  } catch (error) {
    const status = (error as { status?: unknown })?.status;
    return NextResponse.json(
      { error: sanitizeErrorMessage((error as Error)?.message, "The issue could not be read.") },
      { status: typeof status === "number" && status >= 400 && status < 600 ? status : 500 }
    );
  }
}
