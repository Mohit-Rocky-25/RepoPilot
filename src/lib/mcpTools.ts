import type { NextRequest } from "next/server";
import { lookupSymbol } from "@repopilot/navigation";
import { SearchEngine } from "@repopilot/search";
import { fileImpact } from "@/lib/changeImpact";
import { positionOf } from "@/lib/findSymbol";
import { fetchIssue } from "@/lib/githubIssue";
import { buildIssueGuide } from "@/lib/issueGuide";
import { readingPath } from "@/lib/readingPath";
import { getRepoSymbols } from "@/lib/repoSymbolIndex";
import { resolveServerGitHubAuth } from "@/lib/resolveServerGitHubAuth";
import { readRepository } from "@/lib/serverRepository";

type Arguments = Record<string, unknown>;
type Repository = Awaited<ReturnType<typeof readRepository>>;

interface Tool {
  name: string;
  title: string;
  description: string;
  properties: Record<string, { type: string; description: string }>;
  required: string[];
  run: (repository: Repository, args: Arguments, req: NextRequest) => Promise<string>;
}

/** A mistake in the request, worded for the agent that made it. */
export class ToolError extends Error {}

const MAX_LISTED = 25;

const text = (args: Arguments, name: string): string => {
  const value = args[name];
  if (typeof value !== "string" || !value.trim()) throw new ToolError(`"${name}" is required and must be text.`);
  return value.trim();
};
const link = ({ owner, repo, sha }: Repository, path: string, line?: number) =>
  `https://github.com/${owner}/${repo}/blob/${sha}/${path.split("/").map(encodeURIComponent).join("/")}${line ? `#L${line}` : ""}`;
const list = (lines: string[]) =>
  [...lines.slice(0, MAX_LISTED).map((l) => `- ${l}`), ...(lines.length > MAX_LISTED ? [`- and ${lines.length - MAX_LISTED} more`] : [])].join("\n");
const needFile = ({ contents, owner, repo }: Repository, file: string) => {
  if (!contents.has(file)) throw new ToolError(`${file} was not found in ${owner}/${repo}, or was too large to read. Paths start at the top of the repository.`);
  return file;
};

export const TOOLS: Tool[] = [
  {
    name: "search_code",
    title: "Search code",
    description: "Find files, functions, classes and text in a public GitHub repository. Use a name or a few words from the code, not a sentence.",
    properties: { query: { type: "string", description: "A name or some text, such as url_for" } },
    required: ["query"],
    async run(repository, args) {
      const query = text(args, "query").slice(0, 200);
      const engine = new SearchEngine({
        files: repository.tree,
        symbols: await getRepoSymbols(repository.tree, repository.contents),
        fileContents: repository.contents
      });
      const hits = engine.search({ query, type: "all", limit: 20 });
      if (hits.length === 0) return `Nothing matches "${query}".`;
      return list(hits.map((h) => `${h.filePath}${h.lineNumber ? `:${h.lineNumber}` : ""} (${h.matchType}) ${h.previewText.trim().slice(0, 160)}\n  ${link(repository, h.filePath, h.lineNumber)}`));
    }
  },
  {
    name: "find_definition",
    title: "Find a definition and its uses",
    description:
      "Find where a function, class or variable is defined and every place that uses it. Follows imports in JavaScript, TypeScript, Python and Go. Give file and line of one use when several things share the name.",
    properties: {
      name: { type: "string", description: "The name, without a class or module in front" },
      file: { type: "string", description: "A file that contains the name. Optional" },
      line: { type: "number", description: "The line in that file, from 1. Optional" }
    },
    required: ["name"],
    async run(repository, args) {
      const name = text(args, "name");
      const { contents, tree } = repository;
      const starts: { file: string; line: number }[] = [];
      if (args.file !== undefined) {
        starts.push({ file: needFile(repository, text(args, "file")), line: Number.isInteger(args.line) ? Math.max(1, args.line as number) : 1 });
      } else {
        for (const s of await getRepoSymbols(tree, contents)) if (s.name === name) starts.push({ file: s.filePath, line: s.startLine });
      }
      const seen = new Set<string>();
      const parts: string[] = [];
      for (const start of starts.slice(0, 5)) {
        const code = contents.get(start.file)!;
        const whole = args.file !== undefined && args.line === undefined;
        const position = whole ? firstUse(code, start.file, name) : positionOf(code, start.file, start.line, name);
        const found = position && (await lookupSymbol({ contents, filePath: position.file, line: position.line, column: position.column }));
        if (!found) continue;
        const key = found.definitions.map((d) => `${d.filePath}:${d.line}`).join();
        if (seen.has(key)) continue;
        seen.add(key);
        if (found.scope === "external") {
          parts.push(`${name} is not defined in this repository${found.from ? `. It comes from ${found.from}` : ""}.`);
          continue;
        }
        parts.push(
          `${found.certain ? "Defined in" : "The code does not say which one is meant. Possible definitions"}:\n${list(found.definitions.map((d) => `${d.filePath}:${d.line} ${d.text}\n  ${link(repository, d.filePath, d.line)}`))}`
        );
        if (found.uses.length > 0) parts.push(`Used in ${found.uses.length} places${found.partial ? " (list cut short)" : ""}:\n${list(found.uses.map((u) => `${u.filePath}:${u.line} ${u.text}`))}`);
        if (found.possibleUses.length > 0) parts.push(`Same name, not confirmed:\n${list(found.possibleUses.map((u) => `${u.filePath}:${u.line} ${u.text}`))}`);
      }
      return parts.length > 0 ? parts.join("\n\n") : `No definition named ${name} was found. Try search_code.`;
    }
  },
  {
    name: "what_depends_on",
    title: "What depends on a file",
    description: "List the files that use a file and the tests to run first after changing it. Use before editing.",
    properties: { file: { type: "string", description: "Path from the top of the repository" } },
    required: ["file"],
    async run(repository, args) {
      const file = needFile(repository, text(args, "file"));
      const { direct, passedOnBy, indirect, tests } = await fileImpact(repository.contents, [{ filePath: file }]);
      return [
        direct.length > 0
          ? `Used directly by ${direct.length} files:\n${list(direct.map((d) => `${d.filePath}${d.names.length ? ` (${d.names.slice(0, 5).join(", ")})` : ""}`))}`
          : "No other source file uses it directly.",
        passedOnBy.length > 0 && `Offered to others by:\n${list(passedOnBy)}`,
        indirect.length > 0 && `${indirect.length} more files depend on it through those.`,
        tests.length > 0
          ? `Tests to run first, likeliest first:\n${list(tests.slice(0, 8).map((t) => `${t.filePath} (${t.reasons.join("; ")})`))}`
          : "No test for it was found."
      ]
        .filter(Boolean)
        .join("\n\n");
    }
  },
  {
    name: "where_to_start",
    title: "Where to start reading",
    description: "Up to seven files, in order, that explain most of a repository. Use when it is new to you.",
    properties: {},
    required: [],
    async run(repository) {
      const { steps } = await readingPath(repository.contents);
      if (steps.length === 0) return "No reading order to suggest: no source files that use each other were found.";
      return steps.map((s, i) => `${i + 1}. ${s.filePath} (${s.lines} lines). ${s.reason}\n   ${link(repository, s.filePath)}`).join("\n");
    }
  },
  {
    name: "files_for_issue",
    title: "Files for an issue",
    description: "Find the files a GitHub issue is most likely about, with the lines to look at and the reason for each.",
    properties: { number: { type: "number", description: "The issue number" } },
    required: ["number"],
    async run(repository, args, req) {
      const { number } = args;
      if (!Number.isInteger(number) || (number as number) < 1) throw new ToolError('"number" must be an issue number.');
      const auth = await resolveServerGitHubAuth(req);
      const issue = await fetchIssue(repository.owner, repository.repo, number as number, auth.authHeader ? { Authorization: auth.authHeader } : {});
      const guide = await buildIssueGuide({ title: issue.title, body: issue.body, tree: repository.tree, contents: repository.contents });
      if (guide.confidence === "none") return "The issue names no code, file, error or message that appears in this repository.";
      return [
        `${guide.confidence === "high" ? "One file stands out." : "Several files fit, so check more than the first."}`,
        ...guide.files.map(
          (f, i) => `${i + 1}. ${f.filePath}:${f.focusLine ?? f.startLine}${f.symbolName ? ` ${f.symbolName}` : ""}. ${f.reasons.join(". ")}\n   ${link(repository, f.filePath, f.focusLine ?? f.startLine)}`
        ),
        guide.tests.length > 0 ? `Tests: ${guide.tests.join(", ")}` : ""
      ]
        .filter(Boolean)
        .join("\n");
    }
  }
];

function firstUse(code: string, file: string, name: string) {
  const lines = code.split("\n");
  for (let line = 1; line <= lines.length; line += 10) {
    const found = positionOf(code, file, line, name);
    if (found) return found;
  }
  return undefined;
}

export const describeTools = () =>
  TOOLS.map(({ name, title, description, properties, required }) => ({
    name,
    title,
    description,
    inputSchema: {
      type: "object",
      properties: {
        repository: { type: "string", description: "owner/name of a GitHub repository, such as pallets/flask" },
        ref: { type: "string", description: "Branch, tag or commit. The default branch when left out" },
        ...properties
      },
      required: ["repository", ...required]
    },
    annotations: { readOnlyHint: true, openWorldHint: true }
  }));

export async function runTool(tool: Tool, args: Arguments, req: NextRequest): Promise<string> {
  const [owner, repo, ...more] = text(args, "repository").replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/, "").split("/");
  if (!owner || !repo || more.length > 0) throw new ToolError('"repository" must look like owner/name.');
  const repository = await readRepository(req, { owner, repo, sha: args.ref });
  const answer = await tool.run(repository, args, req);
  return `${owner}/${repo} at ${repository.sha.slice(0, 7)}\n\n${answer}${repository.partial ? "\n\nThis repository has more files than were read, so some results can be missing." : ""}`;
}
