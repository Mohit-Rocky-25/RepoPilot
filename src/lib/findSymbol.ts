import type { RepositoryReference } from "@repopilot/core";
import type { SymbolLookup } from "@repopilot/navigation";
import { clientFetch } from "@/lib/api";
import type { FileImpact } from "@/lib/changeImpact";
import type { ReadingPath } from "@/lib/readingPath";

export interface SymbolPosition {
  file: string;
  line: number;
  column: number;
}

/** Column of a name whose definition starts at `line`; decorators can put the name a little lower. */
export function positionOf(code: string, file: string, line: number, name: string): SymbolPosition | undefined {
  const lines = code.split("\n");
  const word = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w$])`);
  for (let i = line - 1; i < Math.min(line + 9, lines.length); i++) {
    const m = word.exec(lines[i]);
    if (m) return { file, line: i + 1, column: m.index + 1 };
  }
  return undefined;
}

/** Pass `contents` for a local folder: it is searched here in the browser and never sent anywhere. */
export async function findSymbol(
  repository: RepositoryReference,
  position: SymbolPosition,
  contents?: Map<string, string>
): Promise<SymbolLookup | null> {
  if (contents) {
    const { lookupSymbol } = await import("@repopilot/navigation");
    return lookupSymbol({ contents, filePath: position.file, line: position.line, column: position.column });
  }
  const data = await askServer("/api/symbols/lookup", repository, { ...position });
  return data.symbol ?? null;
}

async function askServer(path: string, repository: RepositoryReference, body: Record<string, unknown>) {
  const res = await clientFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner: repository.owner, repo: repository.repo, sha: repository.selectedRevision, ...body })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The repository could not be read (HTTP ${res.status}).`);
  return data;
}

export async function findImpact(repository: RepositoryReference, file: string, contents?: Map<string, string>): Promise<FileImpact> {
  if (contents) return (await import("@/lib/changeImpact")).fileImpact(contents, [{ filePath: file }]);
  return (await askServer("/api/impact", repository, { file })).impact;
}

export async function findReadingPath(repository: RepositoryReference, contents?: Map<string, string>): Promise<ReadingPath> {
  if (contents) return (await import("@/lib/readingPath")).readingPath(contents);
  return askServer("/api/reading-path", repository, {});
}
