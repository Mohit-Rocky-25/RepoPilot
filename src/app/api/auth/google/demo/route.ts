import { NextRequest, NextResponse } from "next/server";
import { sanitizeReturnUrl } from "@/lib/googleAuth";

export const dynamic = "force-dynamic";

/**
 * Fallback / Compatibility Route for Demo & Instant Evaluation requests.
 * Safely redirects to the dedicated /login interface preserving sanitized returnUrl parameters.
 */
export async function GET(req: NextRequest) {
  const rawReturn = req.nextUrl.searchParams.get("returnTo") || req.nextUrl.searchParams.get("returnUrl");
  const returnTo = sanitizeReturnUrl(rawReturn, "/");
  const loginUrl = new URL("/login", req.nextUrl.origin);
  loginUrl.searchParams.set("returnUrl", returnTo);
  return NextResponse.redirect(loginUrl);
}

export async function POST(req: NextRequest) {
  return GET(req);
}

