import type { RepositoryReference } from "@repopilot/core";
import type { SymbolLookup } from "@repopilot/navigation";
import { clientFetch } from "@/lib/api";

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
  const res = await clientFetch("/api/symbols/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner: repository.owner, repo: repository.repo, sha: repository.selectedRevision, ...position })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `This name could not be looked up (HTTP ${res.status}).`);
  return data.symbol ?? null;
}
