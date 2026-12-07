import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { resolveServerGitHubAuth } from "../../src/lib/resolveServerGitHubAuth";
import { GET as getRateLimit } from "../../src/app/api/github/rate-limit/route";
import { GitHubClient } from "@repopilot/github";

describe("3-Tier GitHub 5k/hr Auth Waterfall & Rate-Limit Route", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GITHUB_TOKEN;
    delete process.env.AUTH_GITHUB_ID;
    delete process.env.AUTH_GITHUB_SECRET;
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_SECRET;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("prioritizes explicit header PAT over App OAuth Basic Auth", async () => {
    process.env.AUTH_GITHUB_ID = "client_id_123";
    process.env.AUTH_GITHUB_SECRET = "client_secret_456";

    const req = new NextRequest("http://localhost:3000/api/github/rate-limit", {
      headers: { "x-github-token": "ghp_personal_token_abc" }
    });

    const auth = await resolveServerGitHubAuth(req);
    expect(auth.authSource).toBe("header-pat");
    expect(auth.hasPersonalToken).toBe(true);
    expect(auth.authHeader).toBe("Bearer ghp_personal_token_abc");
  });

  it("falls back cleanly to App OAuth Basic Auth (5,000 req/hr) when AUTH_GITHUB_ID/SECRET exist", async () => {
    process.env.AUTH_GITHUB_ID = "my_oauth_app_id";
    process.env.AUTH_GITHUB_SECRET = "my_oauth_app_secret";

    const req = new NextRequest("http://localhost:3000/api/github/rate-limit");
    const auth = await resolveServerGitHubAuth(req);

    const expectedBasic = `Basic ${Buffer.from("my_oauth_app_id:my_oauth_app_secret").toString("base64")}`;
    expect(auth.authSource).toBe("app-basic");
    expect(auth.hasPersonalToken).toBe(false);
    expect(auth.authHeader).toBe(expectedBasic);
  });

  it("GET /api/github/rate-limit returns 5,000 quota under app-basic without falsely exposing server identity", async () => {
    process.env.AUTH_GITHUB_ID = "app_id_xyz";
    process.env.AUTH_GITHUB_SECRET = "app_secret_xyz";

    vi.spyOn(GitHubClient.prototype, "checkRateLimit").mockResolvedValue({
      rateLimit: {
        limit: 5000,
        remaining: 4992,
        resetAt: "2026-12-07T12:00:00.000Z"
      },
      authenticated: false
    });

    const req = new NextRequest("http://localhost:3000/api/github/rate-limit", {
      headers: { "x-forwarded-for": "10.10.10.22" }
    });

    const res = await getRateLimit(req);
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.success).toBe(true);
    expect(data.rateLimit.limit).toBe(5000);
    expect(data.rateLimit.remaining).toBe(4992);
    expect(data.authenticated).toBe(false);
    expect(data.mode).toBe("app-basic");
    expect(data.user).toBeUndefined();
  });
});
