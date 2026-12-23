import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { RepositoryFile } from "@repopilot/core";
import { GitHubApiError } from "@repopilot/github";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";
import { sanitizeErrorMessage, validateGitHubOwner, validateGitHubRepo, validateGitRevision } from "@/lib/security";

/** Checks the names in a request and reads the repository at that commit. */
export async function readRepository(
  req: NextRequest,
  { owner, repo, sha }: { owner: unknown; repo: unknown; sha?: unknown }
): Promise<{ owner: string; repo: string; sha: string; contents: Map<string, string>; tree: RepositoryFile[]; partial: boolean }> {
  if (!validateGitHubOwner(owner as string) || !validateGitHubRepo(repo as string) || (sha !== undefined && !validateGitRevision(sha as string))) {
    throw new GitHubApiError("Invalid repository or commit.", 400);
  }
  const names = { owner: owner as string, repo: repo as string };
  const { client } = await createServerGitHubClient(req);
  const commit = (sha as string | undefined) || (await client.resolveRevision(names.owner, names.repo)).commitSha;
  const tree = await client.fetchTree(names.owner, names.repo, commit);
  const contents = client.getCachedContents(names.owner, names.repo, commit);
  if (!contents) throw new GitHubApiError("This repository is too large to read in full.", 413);
  return { ...names, sha: commit, contents, tree, partial: client.lastTreeTruncated };
}

export function errorResponse(error: unknown, fallback: string): NextResponse {
  const status = (error as { status?: unknown })?.status;
  return NextResponse.json(
    { error: sanitizeErrorMessage((error as Error)?.message, fallback) },
    { status: typeof status === "number" && status >= 400 && status < 600 ? status : 500 }
  );
}
