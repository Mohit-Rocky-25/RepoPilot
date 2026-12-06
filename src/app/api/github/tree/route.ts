import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { validateGitHubOwner, validateGitHubRepo, validateGitRevision } from "@/lib/security";
import { filterIngestionTree } from "@/lib/rawCdnFetcher";
import { buildGitHubAuthHeader } from "@/lib/githubTreeAuth";
import type { RepositoryFile } from "@repopilot/core";

export const dynamic = "force-dynamic";

const GITHUB_API_BASE = "https://api.github.com";

function extractForwardedHeaders(ghRes: Response): Headers {
  const headers = new Headers();
  for (const key of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "etag"]) {
    const val = ghRes.headers.get(key);
    if (val) headers.set(key, val);
  }
  return headers;
}

function buildForbiddenResponse(ghRes: Response): NextResponse {
  const headers = extractForwardedHeaders(ghRes);
  const remaining = ghRes.headers.get("x-ratelimit-remaining");
  const resetEpoch = ghRes.headers.get("x-ratelimit-reset");
  const resetAt = resetEpoch ? new Date(Number(resetEpoch) * 1000).toISOString() : undefined;

  const isRateLimit = remaining === "0" || ghRes.status === 429;
  const code = isRateLimit ? "RATE_LIMIT" : "PRIVATE_REPO";

  return NextResponse.json(
    {
      error: isRateLimit
        ? "GitHub API rate limit temporarily exhausted."
        : "Repository is private or access is forbidden. RepoPilot only indexes public repositories.",
      code,
      resetAt
    },
    { status: 403, headers }
  );
}

export async function GET(req: NextRequest) {
  try {
    const owner = (req.nextUrl.searchParams.get("owner") || "").trim();
    const repo = (req.nextUrl.searchParams.get("repo") || "").trim();
    const ref = (req.nextUrl.searchParams.get("ref") || "HEAD").trim();

    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid GitHub owner or repository name." },
        { status: 400 }
      );
    }

    if (ref && ref !== "HEAD" && !validateGitRevision(ref)) {
      return NextResponse.json({ error: "Invalid revision parameter." }, { status: 400 });
    }

    // 1. Read encrypted Auth.js JWT server-side
    const secret = process.env.AUTH_SECRET || "repopilot-dev-fallback-secret-change-in-production";
    const token = await getToken({
      req,
      secret,
      secureCookie: req.nextUrl.protocol === "https:"
    }).catch(() => null);

    // 2. Token Waterfall: User GitHub token -> App OAuth Basic Auth -> Unauthenticated
    const authHeader = buildGitHubAuthHeader(
      token?.githubAccessToken,
      process.env.AUTH_GITHUB_ID || process.env.GITHUB_CLIENT_ID,
      process.env.AUTH_GITHUB_SECRET || process.env.GITHUB_CLIENT_SECRET
    );

    const ghHeaders: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "RepoPilot-OSS-Client/1.1"
    };
    if (authHeader) {
      ghHeaders["Authorization"] = authHeader;
    }

    // Call 1: Resolve target ref / HEAD to immutable commit_sha
    const commitUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(ref)}`;
    const commitRes = await fetch(commitUrl, { headers: ghHeaders });

    if (commitRes.status === 403 || commitRes.status === 429) {
      return buildForbiddenResponse(commitRes);
    }
    if (commitRes.status === 404) {
      return NextResponse.json(
        {
          error: "Repository not found or is private.",
          code: "PRIVATE_REPO"
        },
        { status: 403, headers: extractForwardedHeaders(commitRes) }
      );
    }
    if (!commitRes.ok) {
      return NextResponse.json(
        { error: `Failed to resolve HEAD commit (HTTP ${commitRes.status}).` },
        { status: commitRes.status, headers: extractForwardedHeaders(commitRes) }
      );
    }

    const commitData = (await commitRes.json()) as {
      sha?: string;
      commit?: { tree?: { sha?: string } };
    };
    const commitSha = commitData.sha || ref;

    // Call 2: Fetch entire recursive file tree with ETag forwarding
    const treeHeaders: Record<string, string> = { ...ghHeaders };
    const ifNoneMatch = req.headers.get("if-none-match");
    if (ifNoneMatch) {
      treeHeaders["If-None-Match"] = ifNoneMatch;
    }

    const treeUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`;
    const treeRes = await fetch(treeUrl, { headers: treeHeaders });

    if (treeRes.status === 304) {
      return new NextResponse(null, {
        status: 304,
        headers: extractForwardedHeaders(treeRes)
      });
    }

    if (treeRes.status === 403 || treeRes.status === 429) {
      return buildForbiddenResponse(treeRes);
    }

    if (!treeRes.ok) {
      return NextResponse.json(
        { error: `Failed to fetch repository tree (HTTP ${treeRes.status}).` },
        { status: treeRes.status, headers: extractForwardedHeaders(treeRes) }
      );
    }

    const treeData = (await treeRes.json()) as {
      truncated?: boolean;
      tree?: Array<{ path: string; type: string; sha: string; size?: number }>;
    };

    const rawBlobs: RepositoryFile[] = (treeData.tree || [])
      .filter((item) => item.type === "blob" && Boolean(item.path))
      .map((item) => ({
        path: item.path,
        type: "blob",
        sha: item.sha,
        size: item.size ?? 0,
        isBinary: false
      }));

    const filteredTree = filterIngestionTree(rawBlobs);
    const outHeaders = extractForwardedHeaders(treeRes);

    return NextResponse.json(
      {
        success: true,
        owner,
        repo,
        commitSha,
        treeTruncated: Boolean(treeData.truncated),
        tree: filteredTree,
        quotaMode: token?.githubAccessToken
          ? "github-user"
          : authHeader
          ? "github-app-basic"
          : "unauthenticated"
      },
      { status: 200, headers: outHeaders }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch repository tree." },
      { status: 500 }
    );
  }
}
