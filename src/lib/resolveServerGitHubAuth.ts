import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { GitHubClient } from "@repopilot/github";
import { buildGitHubAuthHeader } from "./githubTreeAuth";

export type GitHubAuthSource =
  | "header-pat"
  | "oauth-session"
  | "app-basic"
  | "env-token"
  | "unauthenticated";

export interface ResolvedGitHubAuth {
  token?: string;
  authHeader?: string;
  hasPersonalToken: boolean;
  authSource: GitHubAuthSource;
  sessionUserName?: string;
}

/**
 * Resolves GitHub API credentials across all 3 tiers:
 * 1. Explicit `x-github-token` header (sessionStorage PAT)
 * 2. Encrypted Auth.js v5 JWT `githubAccessToken` (GitHub OAuth login)
 * 3. Server App OAuth Basic Auth (`AUTH_GITHUB_ID:AUTH_GITHUB_SECRET` — 5,000 req/hr guest quota)
 * 4. Optional server `GITHUB_TOKEN` env fallback
 */
export async function resolveServerGitHubAuth(req: NextRequest): Promise<ResolvedGitHubAuth> {
  const headerToken = req.headers.get("x-github-token")?.trim();
  if (headerToken) {
    return {
      token: headerToken,
      authHeader: buildGitHubAuthHeader(headerToken),
      hasPersonalToken: true,
      authSource: "header-pat"
    };
  }

  let sessionGithubToken: string | undefined;
  let sessionUserName: string | undefined;
  try {
    const secret = process.env.AUTH_SECRET || "repopilot-dev-fallback-secret-change-in-production";
    const secureCookie =
      req.nextUrl?.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    const jwt = await getToken({ req, secret, secureCookie });
    if (typeof jwt?.githubAccessToken === "string" && jwt.githubAccessToken.trim()) {
      sessionGithubToken = jwt.githubAccessToken.trim();
      sessionUserName = typeof jwt?.name === "string" ? jwt.name : undefined;
    }
  } catch {
    // No valid Auth.js cookie present
  }

  if (sessionGithubToken) {
    return {
      token: sessionGithubToken,
      authHeader: buildGitHubAuthHeader(sessionGithubToken),
      hasPersonalToken: true,
      authSource: "oauth-session",
      sessionUserName
    };
  }

  const oauthId = process.env.AUTH_GITHUB_ID || process.env.GITHUB_CLIENT_ID;
  const oauthSecret = process.env.AUTH_GITHUB_SECRET || process.env.GITHUB_CLIENT_SECRET;
  const basicHeader = buildGitHubAuthHeader(undefined, oauthId, oauthSecret);
  if (basicHeader) {
    return {
      authHeader: basicHeader,
      hasPersonalToken: false,
      authSource: "app-basic"
    };
  }

  const envToken = process.env.GITHUB_TOKEN?.trim();
  if (envToken) {
    return {
      token: envToken,
      authHeader: buildGitHubAuthHeader(envToken),
      hasPersonalToken: false,
      authSource: "env-token"
    };
  }

  return {
    hasPersonalToken: false,
    authSource: "unauthenticated"
  };
}

export async function createServerGitHubClient(req: NextRequest): Promise<{
  client: GitHubClient;
  auth: ResolvedGitHubAuth;
}> {
  const auth = await resolveServerGitHubAuth(req);
  const client = new GitHubClient({
    token: auth.token,
    authHeader: auth.authHeader
  });
  return { client, auth };
}
