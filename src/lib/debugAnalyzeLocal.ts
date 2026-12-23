import type { RepositoryFile } from "@repopilot/core";
import { HypothesisEngine, StackTraceParser } from "@repopilot/debugging";

/** The stack trace analysis of `/api/debugging/analyze`, for a folder that must not leave the browser. */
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

  const frameSnippets: Record<string, string> = {};
  for (const { filePath } of parsedTrace.frames) {
    const content = fileSnippets.get(filePath);
    if (content !== undefined) frameSnippets[filePath] = content;
  }
  return {
    parsedTrace,
    ...analysis,
    frameSnippets,
    aiStatus: "skipped" as const
  };
}
