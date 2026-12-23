import { extractSymbols } from "@repopilot/indexer";
import type { IndexedSymbol, RepositoryFile } from "@repopilot/core";

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|kts|cpp|cc|cxx|hpp|h)$/i;

/** One index per unpacked archive; entries disappear when the repo cache evicts the archive. */
const indexes = new WeakMap<Map<string, string>, Promise<IndexedSymbol[]>>();

/** Parses every code file with Tree-sitter once per cached revision. */
export function getRepoSymbols(
  files: RepositoryFile[],
  contents: Map<string, string>
): Promise<IndexedSymbol[]> {
  const existing = indexes.get(contents);
  if (existing) return existing;
  const pending = (async () => {
    const symbols: IndexedSymbol[] = [];
    for (const file of files) {
      const text = contents.get(file.path);
      if (text && CODE_FILE.test(file.path)) {
        symbols.push(...(await extractSymbols(file.path, text, file.language)));
      }
    }
    return symbols;
  })();
  indexes.set(contents, pending);
  pending.catch(() => indexes.delete(contents));
  return pending;
}
