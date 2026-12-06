import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  isGoogleAuthConfigured,
  resolveGoogleRedirectUri,
  generatePKCE,
  encodeSignedSession,
  decodeSignedSession,
  GOOGLE_OAUTH_CONFIG,
  GoogleSessionData
} from "../../src/lib/googleAuth";
import { GET as callbackHandler } from "../../src/app/api/auth/google/callback/route";
import { POST as logoutHandler } from "../../src/app/api/auth/google/logout/route";

describe("Google OAuth 2.0 / OpenID Connect Implementation", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  describe("Configuration and Helper Utilities", () => {
    it("reports configured status accurately", () => {
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
      expect(isGoogleAuthConfigured()).toBe(false);

      process.env.GOOGLE_CLIENT_ID = "mock-client-id.apps.googleusercontent.com";
      process.env.GOOGLE_CLIENT_SECRET = "";
      expect(isGoogleAuthConfigured()).toBe(false);

      process.env.GOOGLE_CLIENT_SECRET = "GOCSPX-mock-secret";
      expect(isGoogleAuthConfigured()).toBe(true);
    });

    it("resolves redirect URI correctly based on origin", () => {
      delete process.env.NEXT_PUBLIC_SITE_URL;
      const uri = resolveGoogleRedirectUri("http://localhost:3000");
      expect(uri).toBe("http://localhost:3000/api/auth/google/callback");
    });

    it("generates valid PKCE verifier and challenge pair (RFC 7636)", () => {
      const { codeVerifier, codeChallenge } = generatePKCE();
      expect(codeVerifier).toBeDefined();
      expect(codeChallenge).toBeDefined();
      expect(codeVerifier.length).toBeGreaterThanOrEqual(43);
      expect(codeChallenge).not.toBe(codeVerifier);
    });

    it("signs, verifies, and rejects tampered session tokens", () => {
      const mockSession: GoogleSessionData = {
        user: {
          id: "google-12345",
          email: "developer@example.com",
          name: "Developer",
          picture: "https://example.com/photo.jpg"
        },
        createdAt: Date.now(),
        expiresAt: Date.now() + 3600 * 1000
      };

      const signedToken = encodeSignedSession(mockSession);
      expect(signedToken).toContain(".");

      const decoded = decodeSignedSession(signedToken);
      expect(decoded).not.toBeNull();
      expect(decoded?.user.email).toBe("developer@example.com");

      // Tampered token check
      const tampered = signedToken.slice(0, -4) + "XXXX";
      expect(decodeSignedSession(tampered)).toBeNull();

      // Expired token check
      const expiredSession: GoogleSessionData = {
        ...mockSession,
        expiresAt: Date.now() - 1000
      };
      const expiredToken = encodeSignedSession(expiredSession);
      expect(decodeSignedSession(expiredToken)).toBeNull();
    });
  });

  describe("Callback Endpoint (/api/auth/google/callback)", () => {
    it("renders friendly diagnostic HTML if Google returns access_denied", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/google/callback?error=access_denied");
      const res = await callbackHandler(req);

      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain("Google Cloud Consent Screen Error");
      expect(html).toContain("Test users");
    });

    it("rejects request if state cookie is missing or mismatch", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/google/callback?code=mock-code&state=mock-state");
      const res = await callbackHandler(req);

      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain("OAuth session expired or missing state cookie");
    });

    it("exchanges code, fetches userinfo, and sets session cookie on success", async () => {
      process.env.GOOGLE_CLIENT_ID = "mock-id.apps.googleusercontent.com";
      process.env.GOOGLE_CLIENT_SECRET = "mock-secret";

      const state = "valid-state-123";
      const verifier = "valid-verifier-456";

      // Mock Google Token & UserInfo endpoints
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("oauth2.googleapis.com/token")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              access_token: "mock-google-access-token",
              id_token: "mock-id-token"
            })
          });
        }
        if (url.includes("googleapis.com/oauth2/v3/userinfo")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              sub: "google-uid-999",
              email: "alice@example.com",
              name: "Alice Engineer",
              given_name: "Alice",
              picture: "https://lh3.googleusercontent.com/photo.jpg",
              email_verified: true
            })
          });
        }
        return Promise.reject(new Error("Unexpected endpoint"));
      });
      global.fetch = mockFetch;

      const req = new NextRequest(
        `http://localhost:3000/api/auth/google/callback?code=mock-auth-code&state=${state}`,
        {
          headers: {
            cookie: `${GOOGLE_OAUTH_CONFIG.cookieStateName}=${state}:${verifier}:%2Fsettings`
          }
        }
      );

      const res = await callbackHandler(req);
      expect(res.status).toBe(200);

      const sessionCookie = res.cookies.get(GOOGLE_OAUTH_CONFIG.cookieSessionName);
      expect(sessionCookie).toBeDefined();

      const decoded = decodeSignedSession(sessionCookie!.value);
      expect(decoded?.user.email).toBe("alice@example.com");
      expect(decoded?.user.name).toBe("Alice Engineer");
    });
  });

  describe("Logout Endpoint", () => {
    it("logout deletes the session cookie", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/google/logout", {
        method: "POST"
      });
      const res = await logoutHandler(req);
      expect(res.status).toBe(200);

      const cookieHeader = res.headers.get("set-cookie");
      expect(cookieHeader).toContain("repopilot_google_session=;");
    });
  });
});
