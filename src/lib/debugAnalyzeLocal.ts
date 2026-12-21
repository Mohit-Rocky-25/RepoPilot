import type { RepositoryFile } from "@repopilot/core";
import { HypothesisEngine, StackTraceParser } from "@repopilot/debugging";

/**
 * Server / test helper executing deterministic stack-trace analysis and optional
 * in-memory TypeScript type checking without pulling `typescript` into browser bundles.
 */
export function analyzeTraceInMemory(params: {
  repoKey: string;
  commitSha: string;
  title: string;
  description: string;
  stackTrace: string;
  files: RepositoryFile[];
  aiDiffProposal?: string;
}) {
  const repoFilePaths = params.files.map((f) => f.path);
  const parsedTrace = StackTraceParser.parse(params.stackTrace, repoFilePaths);
  const fileSnippets = new Map<string, string>();
  for (const f of params.files) {
    if (typeof f.content === "string") {
      fileSnippets.set(f.path, f.content);
    }
  }

  const analysis = HypothesisEngine.analyze(
    params.repoKey,
    params.commitSha || "LOCAL",
    params.title || "Runtime Issue",
    params.description || "",
    parsedTrace,
    fileSnippets,
    params.aiDiffProposal,
    repoFilePaths
  );

  return {
    parsedTrace,
    ...analysis
  };
}
