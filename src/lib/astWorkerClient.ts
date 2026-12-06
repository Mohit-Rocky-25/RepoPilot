import type ParserType from "web-tree-sitter";
import { extractSymbols } from "@repopilot/indexer";
import type { IndexedSymbol } from "@repopilot/core";
import {
  extractSymbolsFromTree,
  resolveGrammarInfo,
  type AstSymbol,
  type AstSymbolKind
} from "@/workers/ast.worker";

export type { AstSymbol, AstSymbolKind };

let browserWorker: Worker | null = null;
let requestCounter = 0;
const pendingRequests = new Map<
  string,
  { resolve: (symbols: AstSymbol[]) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    return null;
  }
  if (!browserWorker) {
    browserWorker = new Worker(new URL("../workers/ast.worker.ts", import.meta.url), {
      type: "module"
    });
    browserWorker.onmessage = (event: MessageEvent<{ id: string; symbols: AstSymbol[]; error?: string }>) => {
      const { id, symbols, error } = event.data;
      const entry = pendingRequests.get(id);
      if (!entry) return;
      pendingRequests.delete(id);
      if (error) {
        entry.reject(new Error(error));
      } else {
        entry.resolve(symbols);
      }
    };
  }
  return browserWorker;
}

const nodeGrammarCache = new Map<string, ParserType.Language>();
let nodeInitPromise: Promise<void> | null = null;
let nodeParserClass: typeof ParserType | null = null;

async function parseDirectWithTreeSitter(filePath: string, content: string): Promise<AstSymbol[]> {
  const grammarInfo = resolveGrammarInfo(filePath);
  if (!grammarInfo) {
    const extracted = await extractSymbols(filePath, content);
    return extracted.map((sym: IndexedSymbol) => ({
      name: sym.name,
      kind: (sym.kind as AstSymbolKind) || "function",
      filePath,
      startLine: sym.startLine,
      endLine: sym.endLine,
      signature: sym.signature || "",
      parser: "lexical" as const
    }));
  }

  const path = await import("path");
  const wasmDir = path.join(process.cwd(), "public", "wasm");
  if (!nodeParserClass) {
    const mod = await import("web-tree-sitter");
    nodeParserClass = (mod.default || mod) as unknown as typeof ParserType;
  }
  if (!nodeInitPromise) {
    nodeInitPromise = nodeParserClass.init({
      locateFile: (scriptName: string) => path.join(wasmDir, scriptName)
    });
  }
  await nodeInitPromise;

  let lang = nodeGrammarCache.get(grammarInfo.key);
  if (!lang) {
    lang = await nodeParserClass.Language.load(path.join(wasmDir, grammarInfo.wasmName));
    nodeGrammarCache.set(grammarInfo.key, lang);
  }

  const parser = new nodeParserClass();
  parser.setLanguage(lang);
  const tree = parser.parse(content);
  const symbols = extractSymbolsFromTree(tree, grammarInfo.key, filePath, content);
  tree.delete();
  parser.delete();
  return symbols;
}

/**
 * Extracts AST symbols off the main thread in the browser via ast.worker.ts,
 * or directly via web-tree-sitter in Node/test environments.
 */
export async function extractAstSymbols(filePath: string, content: string): Promise<AstSymbol[]> {
  const worker = getWorker();
  if (worker) {
    const id = `ast_${++requestCounter}`;
    return new Promise<AstSymbol[]>((resolve, reject) => {
      pendingRequests.set(id, { resolve, reject });
      worker.postMessage({ id, filePath, content });
    });
  }
  return parseDirectWithTreeSitter(filePath, content);
}
