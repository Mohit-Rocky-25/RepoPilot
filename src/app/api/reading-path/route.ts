import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { readingPath } from "@/lib/readingPath";
import { errorResponse, readRepository } from "@/lib/serverRepository";

export const dynamic = "force-dynamic";
// A cold instance downloads and parses the whole archive first
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "general", "reading-path");
    if (!rateCheck.allowed && rateCheck.response) return rateCheck.response;
    const { sha, contents } = await readRepository(req, await req.json());
    return NextResponse.json({ sha, ...(await readingPath(contents)) });
  } catch (error) {
    return errorResponse(error, "The reading path could not be worked out.");
  }
}
