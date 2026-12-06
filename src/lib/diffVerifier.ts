import { applyPatch, parsePatch } from "diff";

export type DiffVerificationStatus =
  | "VERIFIED_CLEAN"
  | "FUZZY_MATCH"
  | "HUNK_MISMATCH"
  | "INVALID_DIFF";

export interface DiffVerificationResult {
  status: DiffVerificationStatus;
  patchedContent: string | null;
  hunksTotal: number;
  errorReason?: string;
}

/**
 * Deterministically verifies a unified diff against an immutable source file.
 * - Strict application (fuzzFactor: 0) -> VERIFIED_CLEAN
 * - Fuzzy application (fuzzFactor: 1) -> FUZZY_MATCH (minor line-offset drift)
 * - Valid diff header/hunks that fail to apply -> HUNK_MISMATCH
 * - Unparseable or empty diff -> INVALID_DIFF
 */
export function verifyUnifiedDiff(
  originalContent: string,
  unifiedDiff: string
): DiffVerificationResult {
  const trimmed = (unifiedDiff || "").trim();
  if (!trimmed) {
    return {
      status: "INVALID_DIFF",
      patchedContent: null,
      hunksTotal: 0,
      errorReason: "Diff text is empty."
    };
  }

  let parsed: ReturnType<typeof parsePatch>;
  try {
    parsed = parsePatch(trimmed);
  } catch (err) {
    return {
      status: "INVALID_DIFF",
      patchedContent: null,
      hunksTotal: 0,
      errorReason: err instanceof Error ? err.message : "Failed to parse unified diff."
    };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return {
      status: "INVALID_DIFF",
      patchedContent: null,
      hunksTotal: 0,
      errorReason: "No unified diff patches found."
    };
  }

  const primaryPatch = parsed[0];
  const hunksTotal = Array.isArray(primaryPatch.hunks) ? primaryPatch.hunks.length : 0;

  if (hunksTotal === 0) {
    return {
      status: "INVALID_DIFF",
      patchedContent: null,
      hunksTotal: 0,
      errorReason: "Diff contains zero valid hunks."
    };
  }

  const strictResult = applyPatch(originalContent, primaryPatch, { fuzzFactor: 0 });
  if (typeof strictResult === "string") {
    return {
      status: "VERIFIED_CLEAN",
      patchedContent: strictResult,
      hunksTotal
    };
  }

  const fuzzyResult = applyPatch(originalContent, primaryPatch, { fuzzFactor: 1 });
  if (typeof fuzzyResult === "string") {
    return {
      status: "FUZZY_MATCH",
      patchedContent: fuzzyResult,
      hunksTotal,
      errorReason: "Patch required fuzzFactor=1 (context line offset drift detected)."
    };
  }

  return {
    status: "HUNK_MISMATCH",
    patchedContent: null,
    hunksTotal,
    errorReason: "Hunk context lines do not match the pinned-SHA source file."
  };
}
