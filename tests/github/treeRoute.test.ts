import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn()
}));

import { getToken } from "next-auth/jwt";
import { GET } from "../../src/app/api/github/tree/route";
import { buildGitHubAuthHeader } from "../../src/lib/githubTreeAuth";

describe("/api/github/tree Token Waterfall & ETag (Phase 3)", () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
    process.env.AUTH_GITHUB_ID = "app_client_id";
    process.env.AUTH_GITHUB_SECRET = "app_client_secret";
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
  });

  it("builds Bearer header for signed-in GitHub users and Basic auth fallback for guests", () => {
    expect(buildGitHubAuthHeader("ghu_user_token", "id", "sec")).toBe("Bearer ghu_user_token");
    const expectedBasic = `Basic ${Buffer.from("id:sec").toString("base64")}`;
    expect(buildGitHubAuthHeader(undefined, "id", "sec")).toBe(expectedBasic);
    expect(buildGitHubAuthHeader(undefined, "", "")).toBeUndefined();
  });

  it("uses Basic Auth waterfall for guests, forwards ETag/rate-limit headers, and filters tree", async () => {
    vi.mocked(getToken).mockResolvedValue(null);

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      expect(auth).toBe(`Basic ${Buffer.from("app_client_id:app_client_secret").toString("base64")}`);

      if (u.includes("/commits/")) {
        return new Response(JSON.stringify({ sha: "deadbeef1234" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          truncated: false,
          tree: [
            { path: "src/index.ts", type: "blob", sha: "s1", size: 200 },
            { path: "node_modules/pkg/a.js", type: "blob", sha: "s2", size: 100 },
            { path: "assets/logo.png", type: "blob", sha: "s3", size: 500 }
          ]
        }),
        {
          status: 200,
          headers: {
            "x-ratelimit-limit": "5000",
            "x-ratelimit-remaining": "4998",
            "x-ratelimit-reset": "1700000000",
            etag: '"abc-etag"'
          }
        }
      );
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const req = new NextRequest("http://localhost:3000/api/github/tree?owner=vercel&repo=swr");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-ratelimit-remaining")).toBe("4998");
    expect(res.headers.get("etag")).toBe('"abc-etag"');

    const json = await res.json();
    expect(json.commitSha).toBe("deadbeef1234");
    expect(json.quotaMode).toBe("github-app-basic");
    expect(json.tree.map((f: { path: string }) => f.path)).toEqual(["src/index.ts"]);
  });

  it("returns 304 Not Modified when ETag matches", async () => {
    vi.mocked(getToken).mockResolvedValue({ githubAccessToken: "ghu_123" } as never);

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/commits/")) {
        return new Response(JSON.stringify({ sha: "sha1" }), { status: 200 });
      }
      expect((init?.headers as Record<string, string>)?.["If-None-Match"]).toBe('"cached-etag"');
      expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer ghu_123");
      return new Response(null, { status: 304, headers: { etag: '"cached-etag"' } });
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const req = new NextRequest("http://localhost:3000/api/github/tree?owner=vercel&repo=swr", {
      headers: { "if-none-match": '"cached-etag"' }
    });
    const res = await GET(req);
    expect(res.status).toBe(304);
  });

  it("returns structured 403 RATE_LIMIT when GitHub quota is exhausted", async () => {
    vi.mocked(getToken).mockResolvedValue(null);

    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 403,
        headers: {
          "x-ratelimit-limit": "60",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1700000000"
        }
      })
    );
    global.fetch = mockFetch as unknown as typeof fetch;

    const req = new NextRequest("http://localhost:3000/api/github/tree?owner=vercel&repo=swr");
    const res = await GET(req);
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe("RATE_LIMIT");
    expect(json.resetAt).toBeTruthy();
  });
});
