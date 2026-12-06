import { describe, it, expect } from "vitest";
import { verifyUnifiedDiff } from "@/lib/diffVerifier";

const SAMPLE_SOURCE = [
  "export function add(a: number, b: number): number {",
  "  const sum = a + b;",
  "  return sum;",
  "}",
  ""
].join("\n");

describe("verifyUnifiedDiff (Phase 4)", () => {
  it("returns VERIFIED_CLEAN for a strict matching unified diff", () => {
    const cleanDiff = [
      "--- a/math.ts",
      "+++ b/math.ts",
      "@@ -1,4 +1,4 @@",
      " export function add(a: number, b: number): number {",
      "-  const sum = a + b;",
      "+  const sum = Number(a) + Number(b);",
      "   return sum;",
      " }"
    ].join("\n");

    const res = verifyUnifiedDiff(SAMPLE_SOURCE, cleanDiff);
    expect(res.status).toBe("VERIFIED_CLEAN");
    expect(res.hunksTotal).toBe(1);
    expect(res.patchedContent).toContain("Number(a) + Number(b)");
  });

  it("returns FUZZY_MATCH when 1 context line has minor drift", () => {
    const fuzzyDiff = [
      "--- a/math.ts",
      "+++ b/math.ts",
      "@@ -1,4 +1,4 @@",
      " export function add(a: number, b: number): number {",
      "-  const sum = a + b;",
      "+  const sum = a + b + 0;",
      "   return sum;",
      " } // drifted trailing comment"
    ].join("\n");

    const res = verifyUnifiedDiff(SAMPLE_SOURCE, fuzzyDiff);
    expect(res.status).toBe("FUZZY_MATCH");
    expect(res.hunksTotal).toBe(1);
    expect(res.patchedContent).toContain("a + b + 0");
  });

  it("returns HUNK_MISMATCH for hallucinated context lines", () => {
    const badDiff = [
      "--- a/math.ts",
      "+++ b/math.ts",
      "@@ -1,4 +1,4 @@",
      " export function nonexistentFunction(): void {",
      "-  const foo = 1;",
      "+  const foo = 2;",
      "   return foo;",
      " }"
    ].join("\n");

    const res = verifyUnifiedDiff(SAMPLE_SOURCE, badDiff);
    expect(res.status).toBe("HUNK_MISMATCH");
    expect(res.patchedContent).toBeNull();
    expect(res.hunksTotal).toBe(1);
    expect(res.errorReason).toBeTruthy();
  });

  it("returns INVALID_DIFF for malformed or empty diff text", () => {
    expect(verifyUnifiedDiff(SAMPLE_SOURCE, "").status).toBe("INVALID_DIFF");
    expect(verifyUnifiedDiff(SAMPLE_SOURCE, "not a unified diff at all").status).toBe("INVALID_DIFF");
  });
});
