import type { BugHypothesis, PatchProposal, SourceReference } from "@repopilot/core";
import type { StackFrame, ParsedTrace } from "./stackTraceParser";
import { DiffValidator, DiffValidationResult } from "./diffValidator";
import { runLightweightTypeCheck } from "./typeChecker";

export interface BugAnalysisResult {
  hypotheses: BugHypothesis[];
  candidatePatch?: PatchProposal;
  suggestedTests: string[];
  reproducibleReport: string;
  diffValidation?: DiffValidationResult;
  detectedFramework?: string;
  errorCategory?: string;
  fixGuidance?: string[];
  relatedTestFiles?: string[];
  crashingLineContent?: string;
}

interface ErrorPatternDiagnosis {
  category: string;
  rootCauseHint: string;
  guidance: string[];
}

function diagnoseErrorPattern(
  errorType?: string,
  errorMessage?: string,
  crashingLine?: string
): ErrorPatternDiagnosis {
  const combined = `${errorType || ""} ${errorMessage || ""}`.toLowerCase();
  const line = (crashingLine || "").trim();

  if (
    combined.includes("cannot read propert") ||
    combined.includes("undefined is not an object") ||
    combined.includes("null is not an object") ||
    combined.includes("nonetype") ||
    combined.includes("nil pointer dereference") ||
    combined.includes("nullpointerexception")
  ) {
    return {
      category: "Null / Undefined Dereference",
      rootCauseHint:
        "An object or value was null/undefined/nil at the point of property access or method invocation.",
      guidance: [
        "Guard the receiver with optional chaining / explicit nil check before dereferencing.",
        "Trace upstream callers to confirm why an uninitialized or empty value crossed this boundary.",
        line
          ? `Inspect expression on crashing line: \`${line.slice(0, 140)}\`.`
          : "Inspect the first chained access on the culprit line."
      ]
    };
  }

  if (combined.includes("is not a function") || combined.includes("not callable")) {
    return {
      category: "Invalid Invocation / Export Mismatch",
      rootCauseHint:
        "The value being invoked is not callable — commonly a mismatched named/default import, undefined callback, or overwritten method.",
      guidance: [
        "Verify the symbol import/export matches (default vs named export) and check optional callback props.",
        "Add a `typeof fn === 'function'` guard or default no-op when callbacks are optional.",
        "Check bundler or mock definitions if this only fails under tests."
      ]
    };
  }

  if (combined.includes("is not iterable")) {
    return {
      category: "Non-Iterable Collection",
      rootCauseHint:
        "A loop, spread, or destructuring statement expected an iterable collection (array/Map/Set) but received null, undefined, or a plain object.",
      guidance: [
        "Default the collection parameter/value (e.g., `items ?? []`) or validate with `Array.isArray(...)`.",
        "Check API/deserialization contracts to confirm error payloads are not passed where arrays are expected."
      ]
    };
  }

  if (
    combined.includes("keyerror") ||
    combined.includes("indexerror") ||
    combined.includes("index out of range") ||
    combined.includes("slice bounds") ||
    combined.includes("rangeerror")
  ) {
    return {
      category: "Bounds / Missing Key",
      rootCauseHint:
        "A dictionary lookup, slice, or array index accessed a missing key or out-of-range offset.",
      guidance: [
        "Use safe lookup (`.get(key, default)` in Python, explicit length checks in Go/JS/Rust).",
        "Handle empty input collections and off-by-one boundary indices explicitly."
      ]
    };
  }

  if (
    combined.includes("referenceerror") ||
    combined.includes("nameerror") ||
    combined.includes("is not defined")
  ) {
    return {
      category: "Unresolved Symbol / Scope Error",
      rootCauseHint:
        "A variable or identifier was referenced before declaration, out of scope, or missing an import.",
      guidance: [
        "Check spelling, temporal dead zone ordering (`const`/`let`), and missing imports.",
        "Verify environment-specific globals (e.g., `window`/`document` accessed during SSR)."
      ]
    };
  }

  if (
    combined.includes("importerror") ||
    combined.includes("modulenotfounderror") ||
    combined.includes("cannot find module")
  ) {
    return {
      category: "Module / Dependency Resolution",
      rootCauseHint: "A required module path or package could not be resolved at runtime.",
      guidance: [
        "Confirm the package is listed in `package.json` / `pyproject.toml` and installed in the active environment.",
        "Check relative import paths, file casing (Linux CI is case-sensitive), and circular imports."
      ]
    };
  }

  if (
    combined.includes("syntaxerror") ||
    combined.includes("unexpected token") ||
    combined.includes("jsondecodeerror")
  ) {
    return {
      category: "Parse / Syntax Failure",
      rootCauseHint:
        "Input text or JSON payload could not be parsed cleanly — commonly an HTML error page or truncated body parsed as JSON.",
      guidance: [
        "Check `res.ok` and `Content-Type` header before calling `res.json()` or `json.loads()`.",
        "Wrap external payload parsing in structured error handling with clear fallback diagnostics."
      ]
    };
  }

  if (
    combined.includes("401") ||
    combined.includes("403") ||
    combined.includes("429") ||
    combined.includes("econnrefused") ||
    combined.includes("etimedout") ||
    combined.includes("fetch failed") ||
    combined.includes("aborterror") ||
    combined.includes("timeout")
  ) {
    return {
      category: "Network / Auth / Rate-Limit",
      rootCauseHint:
        "An outbound request or upstream service failed due to missing/expired credentials, rate limits, connectivity, or timeout.",
      guidance: [
        "Verify endpoint availability, auth token/scope validity, and CORS configuration.",
        "Add retry-with-backoff for transient 429/5xx responses and show actionable fallback UI on failure."
      ]
    };
  }

  if (
    combined.includes("deadlock") ||
    combined.includes("race") ||
    combined.includes("concurrent map") ||
    combined.includes("already borrowed")
  ) {
    return {
      category: "Concurrency / State Synchronization",
      rootCauseHint:
        "Overlapping async mutations, shared mutable state, or lock ordering caused inconsistent execution.",
      guidance: [
        "Guard shared state with cancellation tokens (`AbortController`), sequence IDs, or mutex synchronization.",
        "Add a regression test firing overlapping requests/updates out of order."
      ]
    };
  }

  if (combined.includes("unwrap()") || combined.includes("panicked at")) {
    return {
      category: "Unhandled Panic / Unwrap",
      rootCauseHint:
        "An explicit panic or unchecked `.unwrap()`/`.expect()` terminated execution on an unexpected `None` or `Err` value.",
      guidance: [
        "Propagate errors explicitly using `?`, `match`, or `if let` instead of panicking in runtime paths.",
        "Document and test the invariant that triggered the panic."
      ]
    };
  }

  return {
    category: errorType || "Runtime Failure",
    rootCauseHint:
      "Probable boundary violation, violated invariant, or missing input validation at the failing call site.",
    guidance: [
      "Inspect input values and preconditions right before the failing line.",
      "Compare against nearby callers and existing unit tests to isolate the unexpected state."
    ]
  };
}

function findRelatedTestFiles(culpritPath: string, repoFiles: string[]): string[] {
  if (!culpritPath || repoFiles.length === 0) return [];
  const baseName = culpritPath.split("/").pop() || "";
  const stem = baseName.replace(/\.[^.]+$/, "").toLowerCase();
  if (!stem || stem === "index") return [];

  const matches: string[] = [];
  for (const file of repoFiles) {
    const lower = file.toLowerCase();
    const isTest =
      lower.includes(".test.") ||
      lower.includes(".spec.") ||
      lower.includes("_test.") ||
      lower.includes("/test_") ||
      lower.startsWith("test_") ||
      lower.includes("/__tests__/");
    if (isTest && lower.includes(stem)) {
      matches.push(file);
      if (matches.length >= 4) break;
    }
  }
  return matches;
}

export class HypothesisEngine {
  static analyze(
    repoKey: string,
    commitSha: string,
    issueTitle: string,
    issueDescription: string,
    parsedTrace: ParsedTrace,
    fileSnippets: Map<string, string>,
    aiDiffProposal?: string,
    repoFiles: string[] = []
  ): BugAnalysisResult {
    const hypotheses: BugHypothesis[] = [];
    const suggestedTests: string[] = [];

    // Filter frames that belong to user code in the repository.
    // Python tracebacks list outermost caller first and the deepest crashing frame last,
    // so reverse them to rank the true crashing frame as hypothesis #1.
    const isPythonTrace = parsedTrace.frames.some((f) =>
      /^\s*File\s+"[^"]+",\s+line\s+\d+/i.test(f.raw)
    );
    const orderedFrames = isPythonTrace ? [...parsedTrace.frames].reverse() : parsedTrace.frames;
    const userFrames = orderedFrames.filter((f) => f.isUserCode);
    const culpritFrame =
      userFrames[0] || orderedFrames.find((f) => !f.isDependency) || orderedFrames[0];

    const culpritSnippet = culpritFrame ? fileSnippets.get(culpritFrame.filePath) || "" : "";
    const culpritLines = culpritSnippet ? culpritSnippet.split(/\r?\n/) : [];
    const crashingLineContent =
      culpritFrame && culpritFrame.lineNumber > 0 && culpritFrame.lineNumber <= culpritLines.length
        ? culpritLines[culpritFrame.lineNumber - 1]?.trim()
        : undefined;

    const diagnosis = diagnoseErrorPattern(
      parsedTrace.errorType,
      parsedTrace.errorMessage,
      crashingLineContent
    );
    const relatedTestFiles = culpritFrame
      ? findRelatedTestFiles(culpritFrame.filePath, repoFiles)
      : [];

    if (culpritFrame) {
      const citation: SourceReference = {
        repoKey,
        commitSha,
        filePath: culpritFrame.filePath,
        startLine: culpritFrame.lineNumber,
        endLine: culpritFrame.lineNumber + 4,
        codeSnippet: culpritSnippet
      };

      const lineContextNote = crashingLineContent
        ? ` Failing line reads: \`${crashingLineContent.slice(0, 120)}\`.`
        : "";

      hypotheses.push({
        id: "hypo-1",
        rank: 1,
        culpritFile: culpritFrame.filePath,
        startLine: culpritFrame.lineNumber,
        endLine: culpritFrame.lineNumber + 4,
        confidence: culpritFrame.isUserCode ? "high" : "low",
        explanation: `Execution failure in "${culpritFrame.filePath}" at line ${culpritFrame.lineNumber}${
          culpritFrame.functionName ? ` inside "${culpritFrame.functionName}()"` : ""
        } [${diagnosis.category}]. ${
          parsedTrace.errorMessage
            ? `Root cause matches: "${parsedTrace.errorMessage}". ${diagnosis.rootCauseHint}`
            : diagnosis.rootCauseHint
        }${lineContextNote}`,
        evidenceCitations: [citation]
      });

      // Secondary hypotheses for up to 2 caller frames in user code
      for (let idx = 1; idx < Math.min(userFrames.length, 3); idx++) {
        const caller = userFrames[idx];
        const callerSnippet = fileSnippets.get(caller.filePath) || "";
        hypotheses.push({
          id: `hypo-${idx + 1}`,
          rank: idx + 1,
          culpritFile: caller.filePath,
          startLine: caller.lineNumber,
          endLine: caller.lineNumber + 2,
          confidence: idx === 1 ? "medium" : "low",
          explanation: `Caller "${caller.filePath}" at line ${caller.lineNumber}${
            caller.functionName ? ` inside "${caller.functionName}()"` : ""
          } invoked the failing path upstream — verify arguments and precondition guards passed down to "${culpritFrame.filePath}".`,
          evidenceCitations: [
            {
              repoKey,
              commitSha,
              filePath: caller.filePath,
              startLine: caller.lineNumber,
              endLine: caller.lineNumber,
              codeSnippet: callerSnippet
            }
          ]
        });
      }
    } else {
      hypotheses.push({
        id: "hypo-fallback",
        rank: 1,
        culpritFile: "Unknown",
        confidence: "low",
        explanation:
          "No stack frames directly mapped to repository files. Check if paths differ from repo root or inspect external dependency versions.",
        evidenceCitations: []
      });
    }

    // Detect test framework from repo files
    const detectedFramework = detectTestFramework(repoFiles);

    // Regression-test TODO placeholder scaffold
    if (detectedFramework && culpritFrame) {
      const safeFnId = (culpritFrame.functionName || "reproduce_issue").replace(
        /[^a-zA-Z0-9_]/g,
        "_"
      );
      const testName = `test_${safeFnId}`;
      if (detectedFramework === "vitest" || detectedFramework === "jest") {
        suggestedTests.push(`import { describe, it, expect } from "${detectedFramework}";

describe("Regression: ${issueTitle || "Issue Reproduction"}", () => {
  // TODO placeholder scaffold — does NOT verify the bug until real reproduction inputs are added.
  it.todo("TODO: reproduce failure at ${culpritFrame.filePath}:${culpritFrame.lineNumber} and assert the fix");
  // Example template once fixtures are wired:
  // it("handles boundary condition without throwing in ${culpritFrame.filePath}", async () => {
  //   expect(() => { /* invoke ${safeFnId} with failing input */ }).not.toThrow();
  // });
});`);
      } else if (detectedFramework === "pytest") {
        suggestedTests.push(`import pytest

@pytest.mark.skip(reason="TODO placeholder scaffold: add failing reproduction input before enabling")
def ${testName}():
    """TODO placeholder regression test for: ${issueTitle || "Issue Reproduction"}"""
    raise NotImplementedError("TODO: reproduce failure at ${culpritFrame.filePath}:${culpritFrame.lineNumber}")`);
      } else if (detectedFramework === "go") {
        suggestedTests.push(`func TestRegression_${safeFnId}(t *testing.T) {
    t.Skip("TODO placeholder scaffold: add failing reproduction input for ${culpritFrame.filePath}:${culpritFrame.lineNumber}")
}`);
      } else if (detectedFramework === "cargo") {
        suggestedTests.push(`#[test]
#[ignore = "TODO placeholder scaffold: add failing reproduction input"]
fn test_regression() {
    todo!("Reproduce failure at ${culpritFrame.filePath}:${culpritFrame.lineNumber}");
}`);
      }
    } else {
      // Plain checklist if framework not confidently detected
      suggestedTests.push(
        "1. Write a unit test reproducing the input conditions that triggered the error.",
        "2. Execute the test and verify that it fails with the expected error message.",
        "3. Apply fix and confirm the test transitions from failing to passing.",
        "4. Verify that existing test suite passes without regressions."
      );
    }

    // Patch proposal: ONLY validate and propose if a real AI diff is provided
    let candidatePatch: PatchProposal | undefined;
    let diffValidation: DiffValidationResult | undefined;

    if (aiDiffProposal) {
      diffValidation = DiffValidator.validateAndApply(aiDiffProposal, fileSnippets);
      if (diffValidation.valid && diffValidation.targetFile) {
        // Enforce rule: Never present a diff without the matched stack frame and the lines it changes
        const target = diffValidation.targetFile;
        const matchedFrame = parsedTrace.frames.find(
          (f) =>
            f.filePath === target ||
            f.filePath.endsWith("/" + target) ||
            target.endsWith("/" + f.filePath)
        );

        if (matchedFrame) {
          const startLine = diffValidation.startLine || matchedFrame.lineNumber;
          const endLine = diffValidation.endLine || startLine;
          const changedLines = {
            startLine,
            endLine,
            linesAdded: diffValidation.linesAdded || 0,
            linesRemoved: diffValidation.linesRemoved || 0
          };

          // Run in-memory lightweight TypeScript type check
          const typeCheck = runLightweightTypeCheck(target, diffValidation.patchedContent || "");

          // Calculate confidence and rationale
          let confidence: "high" | "medium" | "low" = "medium";
          let confidenceReason = "";

          const isDirectFrameMatch =
            matchedFrame.lineNumber >= Math.max(1, startLine - 3) &&
            matchedFrame.lineNumber <= endLine + 3;

          if (matchedFrame.isUserCode && isDirectFrameMatch) {
            confidence = "high";
            confidenceReason = `Diff directly alters lines ${startLine}–${endLine} covering the exact failure frame in "${matchedFrame.filePath}:${matchedFrame.lineNumber}".`;
          } else if (matchedFrame.isUserCode) {
            confidence = "medium";
            confidenceReason = `Diff modifies "${target}" (lines ${startLine}–${endLine}) which matches a caller stack frame, but not the exact line ${matchedFrame.lineNumber}.`;
          } else {
            confidence = "low";
            confidenceReason = `Diff modifies a dependency or runtime boundary file "${target}".`;
          }

          if (typeCheck.status === "failed") {
            confidence = "low";
            confidenceReason += ` In-memory type check failed: ${typeCheck.reason}`;
          } else if (typeCheck.status === "passed") {
            confidenceReason += ` In-memory check: ${typeCheck.reason}`;
          }

          candidatePatch = {
            id: "patch-1",
            bugId: hypotheses[0]?.id || "bug-1",
            filePath: target,
            diff: aiDiffProposal,
            rationale: `Fixes failure in ${target} (Unverified: review before applying). Validated against in-memory file content.`,
            suggestedTests:
              suggestedTests.length > 0 ? suggestedTests : ["Verify reproduction trace resolves."],
            verificationStatus: "unverified",
            confidence,
            confidenceReason,
            typeCheckStatus: typeCheck.status,
            typeCheckReason: typeCheck.reason,
            matchedStackFrame: {
              filePath: matchedFrame.filePath,
              lineNumber: matchedFrame.lineNumber,
              functionName: matchedFrame.functionName
            },
            changedLines
          };
        }
      }
    }

    // Reproducible PR Draft Markdown Report
    const relatedTestsLine =
      relatedTestFiles.length > 0
        ? `- **Related Test Files:** ${relatedTestFiles.map((t) => `\`${t}\``).join(", ")}\n`
        : "";
    const prDraftMarkdown = `## Bug Investigation & Candidate Fix (Unverified: review before applying)

- **Pinned Commit SHA:** \`${commitSha}\`
- **Target Repository:** \`${repoKey}\`
- **Error Category:** ${diagnosis.category}
- **Suspected Culprit File:** \`${culpritFrame ? culpritFrame.filePath : "Unknown"}\`
- **Error Signature:** \`${parsedTrace.errorType || "Error"}: ${parsedTrace.errorMessage || "Unknown"}\`
${relatedTestsLine}
### Root Cause Analysis
${hypotheses.map((h) => `- **Hypothesis ${h.rank} (${h.confidence} confidence):** ${h.explanation}`).join("\n")}

### Actionable Investigation Checklist
${diagnosis.guidance.map((g) => `- [ ] ${g}`).join("\n")}

### Risk Assessment & Human Review Notes
- **Risk Level:** Medium. Automated patch suggestions must be verified with regression tests before merging.
- **Touched Files:** ${culpritFrame ? `\`${culpritFrame.filePath}\`` : "None"}
- **Verification Requirement:** Run the regression test skeleton below to verify the fix.

${
  candidatePatch
    ? `### Validated Unified Diff
\`\`\`diff
${candidatePatch.diff}
\`\`\``
    : `### Suggestion Scaffold (No automated diff generated)
${suggestedTests.join("\n")}
`
}
`;

    return {
      hypotheses,
      candidatePatch,
      diffValidation,
      suggestedTests,
      reproducibleReport: prDraftMarkdown,
      detectedFramework,
      errorCategory: diagnosis.category,
      fixGuidance: diagnosis.guidance,
      relatedTestFiles,
      crashingLineContent
    };
  }
}

function detectTestFramework(repoFiles: string[]): string | undefined {
  const fileSet = new Set(repoFiles.map((f) => f.toLowerCase()));

  for (const f of fileSet) {
    if (f.endsWith("vitest.config.ts") || f.endsWith("vitest.config.js")) return "vitest";
    if (f.endsWith("jest.config.js") || f.endsWith("jest.config.ts")) return "jest";
    if (f.endsWith("pytest.ini") || f.endsWith("conftest.py") || f.includes("tests/test_"))
      return "pytest";
    if (f.endsWith("_test.go")) return "go";
    if (f.endsWith("cargo.toml")) return "cargo";
  }

  return undefined;
}
