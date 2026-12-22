import { NextRequest, NextResponse } from "next/server";
import { validateGitHubOwner, validateGitHubRepo, validateGitRevision, sanitizeErrorMessage } from "@/lib/security";
import { filterIngestionTree } from "@/lib/rawCdnFetcher";
import { resolveServerGitHubAuth } from "@/lib/resolveServerGitHubAuth";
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
        : "Repository is private or access is forbidden. Add a GitHub token in Settings to access private repositories.",
      code,
      resetAt
    },
    { status: ghRes.status === 429 ? 429 : 403, headers }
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

    // Unified 4-tier GitHub auth resolver (x-github-token -> Auth.js JWT -> App Basic -> GITHUB_TOKEN)
    const auth = await resolveServerGitHubAuth(req);

    const ghHeaders: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "RepoPilot-OSS-Client/1.1"
    };
    if (auth.authHeader) {
      ghHeaders["Authorization"] = auth.authHeader;
    }

    // Call 1: Resolve target ref / HEAD to immutable commit_sha & tree_sha
    const commitUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(ref)}`;
    const commitRes = await fetch(commitUrl, { headers: ghHeaders });

    if (commitRes.status === 401) {
      return NextResponse.json(
        {
          error: "GitHub API authentication failed (401 Bad credentials). Please verify your token.",
          code: "UNAUTHORIZED"
        },
        { status: 401, headers: extractForwardedHeaders(commitRes) }
      );
    }
    if (commitRes.status === 403 || commitRes.status === 429) {
      return buildForbiddenResponse(commitRes);
    }
    if (commitRes.status === 404) {
      return NextResponse.json(
        {
          error: "Repository or revision not found (if private, verify your GitHub token in Settings).",
          code: "NOT_FOUND"
        },
        { status: 404, headers: extractForwardedHeaders(commitRes) }
      );
    }
    if (!commitRes.ok) {
      return NextResponse.json(
        { error: `Failed to resolve commit revision (HTTP ${commitRes.status}).` },
        { status: commitRes.status, headers: extractForwardedHeaders(commitRes) }
      );
    }

    const commitData = (await commitRes.json()) as {
      sha?: string;
      commit?: { tree?: { sha?: string } };
    };
    const commitSha = commitData.sha || ref;
    const treeSha = commitData.commit?.tree?.sha || commitSha;

    // Call 2: Fetch entire recursive file tree with ETag forwarding
    const treeHeaders: Record<string, string> = { ...ghHeaders };
    const ifNoneMatch = req.headers.get("if-none-match");
    if (ifNoneMatch) {
      treeHeaders["If-None-Match"] = ifNoneMatch;
    }

    const treeUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`;
    const treeRes = await fetch(treeUrl, { headers: treeHeaders });

    if (treeRes.status === 304) {
      return new NextResponse(null, {
        status: 304,
        headers: extractForwardedHeaders(treeRes)
      });
    }

    if (treeRes.status === 401) {
      return NextResponse.json(
        { error: "GitHub API authentication failed (401 Bad credentials).", code: "UNAUTHORIZED" },
        { status: 401, headers: extractForwardedHeaders(treeRes) }
      );
    }

    if (treeRes.status === 403 || treeRes.status === 429) {
      return buildForbiddenResponse(treeRes);
    }

    if (treeRes.status === 404) {
      return NextResponse.json(
        { error: "Repository tree not found.", code: "NOT_FOUND" },
        { status: 404, headers: extractForwardedHeaders(treeRes) }
      );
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

    const quotaMode =
      auth.authSource === "oauth-session" || auth.authSource === "header-pat"
        ? "github-user"
        : auth.authSource === "app-basic"
        ? "github-app-basic"
        : auth.authSource === "env-token"
        ? "github-env-token"
        : "unauthenticated";

    return NextResponse.json(
      {
        success: true,
        owner,
        repo,
        commitSha,
        treeTruncated: Boolean(treeData.truncated),
        tree: filteredTree,
        quotaMode
      },
      { status: 200, headers: outHeaders }
    );
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err instanceof Error ? err.message : undefined, "Failed to fetch repository tree.") },
      { status: 500 }
    );
  }
}
