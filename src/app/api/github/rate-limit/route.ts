import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";

export async function GET(req: NextRequest) {
  try {
    // 1. IP Rate Limiting (60 req/min)
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const { client, auth } = await createServerGitHubClient(req);
    const status = await client.checkRateLimit();

    const isUserSignedIn =
      auth.authSource === "header-pat" || auth.authSource === "oauth-session";

    // PRIVACY & SECURITY SHIELD:
    // Only expose user identity (@username) when authenticated as the requesting user.
    return NextResponse.json({
      success: true,
      rateLimit: status.rateLimit,
      authenticated: isUserSignedIn ? status.authenticated : false,
      user: isUserSignedIn ? status.user || auth.sessionUserName : undefined,
      mode: auth.authSource
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to check GitHub rate limit."
      },
      { status: error.status || 500 }
    );
  }
}
