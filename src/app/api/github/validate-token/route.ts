import { NextRequest, NextResponse } from "next/server";
import { validateGitHubToken, type TokenValidationResult } from "@repopilot/github";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { sanitizeErrorMessage } from "@/lib/security";

function validationStatusCode(result: TokenValidationResult): number {
  if (result.valid) return 200;
  if (result.error?.includes("401")) return 401;
  if (result.error?.includes("403")) return 403;
  return 200;
}

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    let token = req.headers.get("x-github-token")?.trim();
    if (!token) {
      try {
        const body = await req.json();
        token = typeof body?.token === "string" ? body.token.trim() : undefined;
      } catch {
        // Body was empty or not JSON
      }
    }

    if (!token) {
      return NextResponse.json(
        {
          success: false,
          valid: false,
          error: "No token provided. Please supply token via x-github-token header or JSON body."
        },
        { status: 400 }
      );
    }

    if (token.length > 512) {
      return NextResponse.json(
        {
          success: false,
          valid: false,
          error: "Token exceeds maximum allowed length."
        },
        { status: 400 }
      );
    }

    const result = await validateGitHubToken(token);
    return NextResponse.json(
      {
        success: result.valid,
        ...result
      },
      { status: validationStatusCode(result) }
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        valid: false,
        error: sanitizeErrorMessage(error?.message, "Failed to validate GitHub token.")
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const token = req.headers.get("x-github-token")?.trim();
    if (!token) {
      return NextResponse.json(
        {
          success: false,
          valid: false,
          error: "No token provided in x-github-token header."
        },
        { status: 400 }
      );
    }

    if (token.length > 512) {
      return NextResponse.json(
        {
          success: false,
          valid: false,
          error: "Token exceeds maximum allowed length."
        },
        { status: 400 }
      );
    }

    const result = await validateGitHubToken(token);
    return NextResponse.json(
      {
        success: result.valid,
        ...result
      },
      { status: validationStatusCode(result) }
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        valid: false,
        error: sanitizeErrorMessage(error?.message, "Failed to validate GitHub token.")
      },
      { status: 500 }
    );
  }
}
