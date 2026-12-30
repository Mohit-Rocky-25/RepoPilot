import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { authSecret } from "../../src/lib/authSecret";
import { resolveServerGitHubAuth } from "../../src/lib/resolveServerGitHubAuth";

const COOKIE = "authjs.session-token";

async function requestSignedWith(secret: string): Promise<NextRequest> {
  const token = await encode({ token: { githubAccessToken: "gho_session" }, secret, salt: COOKIE });
  return new NextRequest("http://localhost:3000/api/search", { headers: { cookie: `${COOKIE}=${token}` } });
}

describe("Session secret", () => {
  beforeEach(() => {
    for (const name of ["AUTH_SECRET", "NEXTAUTH_SECRET", "GITHUB_TOKEN", "NEXT_PHASE"]) vi.stubEnv(name, "");
    for (const name of ["AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]) vi.stubEnv(name, "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("does not accept a session signed with a secret from the source code in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(authSecret()).toBeUndefined();
    for (const known of ["repopilot-dev-fallback-secret-change-in-production", "repopilot-local-dev-only-secret"]) {
      expect((await resolveServerGitHubAuth(await requestSignedWith(known))).authSource).toBe("unauthenticated");
    }
  });

  it("reads a session signed with the configured secret in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "a-private-secret");
    expect((await resolveServerGitHubAuth(await requestSignedWith("a-private-secret"))).token).toBe("gho_session");
  });

  it("also reads NEXTAUTH_SECRET, as sign-in does", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "older-name");
    expect((await resolveServerGitHubAuth(await requestSignedWith("older-name"))).token).toBe("gho_session");
  });

  it("reads local sessions when no secret is set in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await resolveServerGitHubAuth(await requestSignedWith(authSecret()!))).token).toBe("gho_session");
  });
});
