import { NextRequest, NextResponse } from "next/server";
import { fileImpact } from "@/lib/changeImpact";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { validateFilePath } from "@/lib/security";
import { errorResponse, readRepository } from "@/lib/serverRepository";

export const dynamic = "force-dynamic";
// A cold instance downloads and parses the whole archive first
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const rateCheck = await enforceRateLimit(req, "general", "impact");
    if (!rateCheck.allowed && rateCheck.response) return rateCheck.response;

    const { file, ...repository } = await req.json();
    if (!validateFilePath(file)) return NextResponse.json({ error: "Invalid file." }, { status: 400 });
    const { sha, contents } = await readRepository(req, repository);
    if (!contents.has(file)) return NextResponse.json({ error: "This file was not read, so its uses are not known." }, { status: 404 });
    return NextResponse.json({ sha, impact: await fileImpact(contents, [{ filePath: file }]) });
  } catch (error) {
    return errorResponse(error, "The uses of this file could not be worked out.");
  }
}
