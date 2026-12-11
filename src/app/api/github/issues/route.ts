import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { validateGitHubOwner, validateGitHubRepo } from "@/lib/security";
import { buildGitHubAuthHeader } from "@/lib/githubTreeAuth";

export const dynamic = "force-dynamic";

const GITHUB_API_BASE = "https://api.github.com";

function forwardRateHeaders(ghRes: Response): Headers {
  const headers = new Headers();
  for (const key of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset"]) {
    const val = ghRes.headers.get(key);
    if (val) headers.set(key, val);
  }
  return headers;
}

export async function GET(req: NextRequest) {
  try {
    const owner = (req.nextUrl.searchParams.get("owner") || "").trim();
    const repo = (req.nextUrl.searchParams.get("repo") || "").trim();
    const issueParam = (req.nextUrl.searchParams.get("issue") || "").trim();

    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid GitHub owner or repository name." },
        { status: 400 }
      );
    }

    const secret = process.env.AUTH_SECRET || "repopilot-dev-fallback-secret-change-in-production";
    const jwt = await getToken({
      req,
      secret,
      secureCookie: req.nextUrl.protocol === "https:"
    }).catch(() => null);

    const headerPat = req.headers.get("x-github-token")?.trim() || null;
    const authHeader = buildGitHubAuthHeader(
      headerPat || jwt?.githubAccessToken,
      process.env.AUTH_GITHUB_ID || process.env.GITHUB_CLIENT_ID,
      process.env.AUTH_GITHUB_SECRET || process.env.GITHUB_CLIENT_SECRET
    );

    const ghHeaders: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "RepoPilot-OSS-Client/1.1"
    };
    if (authHeader) {
      ghHeaders.Authorization = authHeader;
    }

    const encodedOwner = encodeURIComponent(owner);
    const encodedRepo = encodeURIComponent(repo);

    if (!issueParam) {
      const listRes = await fetch(
        `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/issues?state=open&per_page=30&sort=updated`,
        { headers: ghHeaders }
      );

      if (listRes.status === 403 || listRes.status === 429) {
        return NextResponse.json(
          { error: "GitHub API rate limit exceeded while loading repository issues." },
          { status: listRes.status, headers: forwardRateHeaders(listRes) }
        );
      }
      if (!listRes.ok) {
        return NextResponse.json(
          { error: `Failed to fetch issues from GitHub (HTTP ${listRes.status}).` },
          { status: listRes.status, headers: forwardRateHeaders(listRes) }
        );
      }

      const items = await listRes.json();
      return NextResponse.json(items, { headers: forwardRateHeaders(listRes) });
    }

    const issueNumber = Number.parseInt(issueParam, 10);
    if (!Number.isFinite(issueNumber) || issueNumber <= 0) {
      return NextResponse.json({ error: "Invalid issue number." }, { status: 400 });
    }

    const issueRes = await fetch(
      `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/issues/${issueNumber}`,
      { headers: ghHeaders }
    );
    if (issueRes.status === 403 || issueRes.status === 429) {
      return NextResponse.json(
        { error: "GitHub API rate limit exceeded while loading issue details." },
        { status: issueRes.status, headers: forwardRateHeaders(issueRes) }
      );
    }
    if (!issueRes.ok) {
      return NextResponse.json(
        { error: `Failed to fetch issue #${issueNumber} (HTTP ${issueRes.status}).` },
        { status: issueRes.status, headers: forwardRateHeaders(issueRes) }
      );
    }

    const rawIssue = await issueRes.json();
    const linkedPrs: Array<{ pr: Record<string, unknown>; reviewComments: unknown[] }> = [];

    try {
      const searchRes = await fetch(
        `${GITHUB_API_BASE}/search/issues?q=repo:${encodedOwner}/${encodedRepo}+type:pr+${issueNumber}&per_page=5`,
        { headers: ghHeaders }
      );
      if (searchRes.ok) {
        const searchData = (await searchRes.json()) as { items?: Record<string, unknown>[] };
        const prItems = Array.isArray(searchData?.items) ? searchData.items : [];
        for (let i = 0; i < Math.min(prItems.length, 5); i++) {
          const pr = prItems[i];
          if (!pr || typeof pr !== "object") continue;
          let reviewComments: unknown[] = [];
          if (i < 2 && pr.number) {
            try {
              const cRes = await fetch(
                `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/pulls/${pr.number}/comments?per_page=10`,
                { headers: ghHeaders }
              );
              if (cRes.ok) {
                const rawComments = await cRes.json();
                if (Array.isArray(rawComments)) reviewComments = rawComments;
              }
            } catch {
              // Optional review comments
            }
          }
          linkedPrs.push({ pr, reviewComments });
        }
      }
    } catch {
      // Optional linked PR lookup
    }

    return NextResponse.json(
      { issue: rawIssue, linkedPrs },
      { headers: forwardRateHeaders(issueRes) }
    );
  } catch (error) {
    console.error("GitHub issues proxy error:", error);
    return NextResponse.json({ error: "Failed to query repository issues." }, { status: 500 });
  }
}
