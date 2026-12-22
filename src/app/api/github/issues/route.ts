import { NextRequest, NextResponse } from "next/server";
import { gitHubCache } from "@repopilot/github";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { resolveServerGitHubAuth } from "@/lib/resolveServerGitHubAuth";
import { sanitizeErrorMessage, validateGitHubOwner, validateGitHubRepo } from "@/lib/security";

export const dynamic = "force-dynamic";

const GITHUB_API_BASE = "https://api.github.com";
const VALID_ISSUE_STATES = new Set(["open", "closed", "all"]);
const TARGET_ISSUE_COUNT = 30;
const MAX_LIST_PAGES = 3;
const ISSUE_CACHE_TTL_SECONDS = 120;

function forwardRateHeaders(ghRes: Response, extra?: Record<string, string>): Headers {
  const headers = new Headers();
  for (const key of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset"]) {
    const val = ghRes.headers.get(key);
    if (val) headers.set(key, val);
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return headers;
}

function buildIssueRefRegex(issueNumber: number): RegExp {
  return new RegExp(`(?<![a-zA-Z0-9])#${issueNumber}(?!\\d)`);
}

export async function GET(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const owner = (req.nextUrl.searchParams.get("owner") || "").trim();
    const repo = (req.nextUrl.searchParams.get("repo") || "").trim();
    const issueParam = (req.nextUrl.searchParams.get("issue") || "").trim();
    const rawState = (req.nextUrl.searchParams.get("state") || "open").trim().toLowerCase();
    const state = VALID_ISSUE_STATES.has(rawState) ? rawState : "open";
    const rawPage = Number.parseInt(req.nextUrl.searchParams.get("page") || "1", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 20) : 1;
    const refreshParam = (req.nextUrl.searchParams.get("refresh") || "").trim().toLowerCase();
    const bypassCache = refreshParam === "1" || refreshParam === "true";

    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid GitHub owner or repository name." },
        { status: 400 }
      );
    }

    const auth = await resolveServerGitHubAuth(req);

    const ghHeaders: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "RepoPilot-OSS-Client/1.1"
    };
    if (auth.authHeader) {
      ghHeaders.Authorization = auth.authHeader;
    }

    const encodedOwner = encodeURIComponent(owner);
    const encodedRepo = encodeURIComponent(repo);
    const lowerRepoKey = `${owner.toLowerCase()}/${repo.toLowerCase()}`;

    if (!issueParam) {
      const listCacheKey = `issues:${auth.authScope}:${lowerRepoKey}:${state}:p${page}`;
      if (!bypassCache) {
        const cached = gitHubCache.get<{ items: unknown[]; hasMore: boolean }>(listCacheKey);
        if (cached) {
          return NextResponse.json(cached.items, {
            headers: {
              "x-repopilot-cache": "HIT",
              "x-repopilot-state": state,
              "x-repopilot-page": String(page),
              "x-repopilot-has-more": cached.hasMore ? "1" : "0"
            }
          });
        }
      }

      const realIssues: Record<string, unknown>[] = [];
      let lastRes: Response | null = null;
      let hasMore = false;
      const startGhPage = (page - 1) * MAX_LIST_PAGES + 1;

      for (let offset = 0; offset < MAX_LIST_PAGES; offset++) {
        const ghPage = startGhPage + offset;
        const listRes = await fetch(
          `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/issues?state=${encodeURIComponent(state)}&per_page=50&sort=updated&page=${ghPage}`,
          { headers: ghHeaders }
        );
        lastRes = listRes;

        if (listRes.status === 401) {
          return NextResponse.json(
            { error: "GitHub API authentication failed (401 Bad credentials).", code: "UNAUTHORIZED" },
            { status: 401, headers: forwardRateHeaders(listRes) }
          );
        }
        if (listRes.status === 403 || listRes.status === 429) {
          return NextResponse.json(
            { error: "GitHub API rate limit exceeded while loading repository issues.", code: "RATE_LIMIT" },
            { status: listRes.status, headers: forwardRateHeaders(listRes) }
          );
        }
        if (listRes.status === 404) {
          return NextResponse.json(
            { error: "Repository not found or access denied.", code: "NOT_FOUND" },
            { status: 404, headers: forwardRateHeaders(listRes) }
          );
        }
        if (!listRes.ok) {
          return NextResponse.json(
            { error: `Failed to fetch issues from GitHub (HTTP ${listRes.status}).` },
            { status: listRes.status, headers: forwardRateHeaders(listRes) }
          );
        }

        const pageItems = await listRes.json();
        if (!Array.isArray(pageItems) || pageItems.length === 0) {
          hasMore = false;
          break;
        }

        for (const item of pageItems) {
          if (item && typeof item === "object" && !("pull_request" in item)) {
            realIssues.push(item as Record<string, unknown>);
            if (realIssues.length >= TARGET_ISSUE_COUNT) {
              break;
            }
          }
        }

        if (pageItems.length < 50) {
          hasMore = false;
          break;
        }

        hasMore = true;
        if (realIssues.length >= TARGET_ISSUE_COUNT) {
          break;
        }
      }

      const trimmedIssues = realIssues.slice(0, TARGET_ISSUE_COUNT);
      gitHubCache.set(listCacheKey, { items: trimmedIssues, hasMore }, ISSUE_CACHE_TTL_SECONDS);

      const outHeaders = lastRes
        ? forwardRateHeaders(lastRes, {
            "x-repopilot-cache": "MISS",
            "x-repopilot-state": state,
            "x-repopilot-page": String(page),
            "x-repopilot-has-more": hasMore ? "1" : "0"
          })
        : new Headers({ "x-repopilot-cache": "MISS" });

      return NextResponse.json(trimmedIssues, { headers: outHeaders });
    }

    const issueNumber = Number.parseInt(issueParam, 10);
    if (!Number.isFinite(issueNumber) || issueNumber <= 0) {
      return NextResponse.json({ error: "Invalid issue number." }, { status: 400 });
    }

    const detailCacheKey = `issue:${auth.authScope}:${lowerRepoKey}:${issueNumber}`;
    if (!bypassCache) {
      const cachedDetail = gitHubCache.get<Record<string, unknown>>(detailCacheKey);
      if (cachedDetail) {
        return NextResponse.json(cachedDetail, {
          headers: { "x-repopilot-cache": "HIT" }
        });
      }
    }

    const issueRes = await fetch(
      `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/issues/${issueNumber}`,
      { headers: ghHeaders }
    );
    if (issueRes.status === 401) {
      return NextResponse.json(
        { error: "GitHub API authentication failed (401 Bad credentials).", code: "UNAUTHORIZED" },
        { status: 401, headers: forwardRateHeaders(issueRes) }
      );
    }
    if (issueRes.status === 403 || issueRes.status === 429) {
      return NextResponse.json(
        { error: "GitHub API rate limit exceeded while loading issue details.", code: "RATE_LIMIT" },
        { status: issueRes.status, headers: forwardRateHeaders(issueRes) }
      );
    }
    if (issueRes.status === 404) {
      return NextResponse.json(
        { error: `Issue #${issueNumber} was not found.`, code: "NOT_FOUND" },
        { status: 404, headers: forwardRateHeaders(issueRes) }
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
    let searchRateLimited = false;

    try {
      const searchQuery = encodeURIComponent(`repo:${owner}/${repo} type:pr "#${issueNumber}"`);
      const searchRes = await fetch(
        `${GITHUB_API_BASE}/search/issues?q=${searchQuery}&per_page=10`,
        { headers: ghHeaders }
      );
      if (searchRes.status === 403 || searchRes.status === 429) {
        searchRateLimited = true;
      } else if (searchRes.ok) {
        const searchData = (await searchRes.json()) as { items?: Record<string, unknown>[] };
        const prItems = Array.isArray(searchData?.items) ? searchData.items : [];
        const refRegex = buildIssueRefRegex(issueNumber);

        const matchingPrs = prItems.filter((pr) => {
          if (!pr || typeof pr !== "object") return false;
          const title = typeof pr.title === "string" ? pr.title : "";
          const body = typeof pr.body === "string" ? pr.body : "";
          return refRegex.test(title) || refRegex.test(body);
        });

        for (let i = 0; i < Math.min(matchingPrs.length, 5); i++) {
          const pr = matchingPrs[i];
          let reviewComments: unknown[] = [];
          if (i < 2 && pr.number) {
            try {
              const cRes = await fetch(
                `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/pulls/${pr.number}/comments?per_page=10`,
                { headers: ghHeaders }
              );
              if (cRes.status === 403 || cRes.status === 429) {
                searchRateLimited = true;
              } else if (cRes.ok) {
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

    const payload = {
      issue: rawIssue,
      linkedPrs,
      ...(searchRateLimited ? { searchRateLimited: true } : {})
    };
    gitHubCache.set(detailCacheKey, payload, ISSUE_CACHE_TTL_SECONDS);

    return NextResponse.json(payload, {
      headers: forwardRateHeaders(issueRes, { "x-repopilot-cache": "MISS" })
    });
  } catch (error) {
    console.error("GitHub issues proxy error:", error);
    return NextResponse.json(
      { error: sanitizeErrorMessage(error instanceof Error ? error.message : undefined, "Failed to query repository issues.") },
      { status: 500 }
    );
  }
}
