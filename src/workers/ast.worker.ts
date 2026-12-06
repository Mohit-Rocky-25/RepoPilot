import type Parser from "web-tree-sitter";
import { extractSymbols } from "@repopilot/indexer";
import type { IndexedSymbol } from "@repopilot/core";

export type AstSymbolKind = "function" | "class" | "method" | "interface" | "type" | "import";

export interface AstSymbol {
  name: string;
  kind: AstSymbolKind;
  filePath: string;
  startLine: number;
  endLine: number;
  signature: string;
  parser: "tree-sitter-ast" | "lexical";
}

interface WorkerRequest {
  id: string;
  filePath: string;
  content: string;
}

const grammarCache = new Map<string, Parser.Language>();
let initPromise: Promise<void> | null = null;
let parserClass: typeof Parser | null = null;

export function resolveGrammarInfo(filePath: string): { key: string; wasmName: string } | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return { key: "tsx", wasmName: "tree-sitter-tsx.wasm" };
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    return { key: "typescript", wasmName: "tree-sitter-typescript.wasm" };
  }
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return { key: "javascript", wasmName: "tree-sitter-javascript.wasm" };
  }
  if (lower.endsWith(".py")) return { key: "python", wasmName: "tree-sitter-python.wasm" };
  return null;
}

async function ensureInitialized(): Promise<typeof Parser> {
  if (!parserClass) {
    const mod = await import("web-tree-sitter");
    parserClass = (mod.default || mod) as unknown as typeof Parser;
  }
  if (!initPromise) {
    initPromise = parserClass.init({
      locateFile: (scriptName: string) => `/wasm/${scriptName}`
    });
  }
  await initPromise;
  return parserClass;
}

async function getLanguage(key: string, wasmName: string): Promise<Parser.Language> {
  const cached = grammarCache.get(key);
  if (cached) return cached;
  const ParserCls = await ensureInitialized();
  const lang = await ParserCls.Language.load(`/wasm/${wasmName}`);
  grammarCache.set(key, lang);
  return lang;
}

function firstSignatureLine(node: Parser.SyntaxNode, sourceLines: string[]): string {
  const startRow = node.startPosition.row;
  const endRow = Math.min(node.endPosition.row, startRow + 4);
  const collected: string[] = [];
  for (let r = startRow; r <= endRow; r++) {
    const line = (sourceLines[r] ?? "").trim();
    if (!line) continue;
    collected.push(line);
    if (line.includes("{") || line.endsWith(":")) break;
  }
  return collected.join(" ").replace(/\s+/g, " ").slice(0, 180);
}

export function extractSymbolsFromTree(
  tree: Parser.Tree,
  langKey: string,
  filePath: string,
  content: string
): AstSymbol[] {
  const symbols: AstSymbol[] = [];
  const lines = content.split(/\r?\n/);

  const pushSymbol = (node: Parser.SyntaxNode, name: string | undefined, kind: AstSymbolKind) => {
    const cleanName = (name || "").trim();
    if (!cleanName) return;
    symbols.push({
      name: cleanName,
      kind,
      filePath,
      startLine: node.startPosition.row + 1,
      endLine: node.endPosition.row + 1,
      signature: firstSignatureLine(node, lines),
      parser: "tree-sitter-ast"
    });
  };

  const visit = (node: Parser.SyntaxNode, classStack: string[]) => {
    const t = node.type;

    if (langKey === "python") {
      if (t === "decorated_definition") {
        const defNode = node.childForFieldName("definition") || node.namedChildren.find((c) => c.type === "function_definition" || c.type === "class_definition");
        if (defNode) {
          const nameNode = defNode.childForFieldName("name");
          const kind: AstSymbolKind = defNode.type === "class_definition" ? "class" : classStack.length > 0 ? "method" : "function";
          pushSymbol(node, nameNode?.text, kind);
          if (defNode.type === "class_definition" && nameNode?.text) {
            for (const child of defNode.namedChildren) visit(child, [...classStack, nameNode.text]);
            return;
          }
        }
      } else if (t === "class_definition") {
        const nameNode = node.childForFieldName("name");
        pushSymbol(node, nameNode?.text, "class");
        if (nameNode?.text) {
          for (const child of node.namedChildren) visit(child, [...classStack, nameNode.text]);
          return;
        }
      } else if (t === "function_definition") {
        const nameNode = node.childForFieldName("name");
        const kind: AstSymbolKind = classStack.length > 0 ? "method" : "function";
        pushSymbol(node, nameNode?.text, kind);
      } else if (t === "import_statement" || t === "import_from_statement") {
        pushSymbol(node, node.text.split(/\s+/).slice(0, 4).join(" "), "import");
      }
    } else {
      // TypeScript / TSX / JavaScript
      if (t === "function_declaration" || t === "generator_function_declaration") {
        const nameNode = node.childForFieldName("name");
        pushSymbol(node, nameNode?.text, "function");
      } else if (t === "class_declaration") {
        const nameNode = node.childForFieldName("name");
        pushSymbol(node, nameNode?.text, "class");
        if (nameNode?.text) {
          for (const child of node.namedChildren) visit(child, [...classStack, nameNode.text]);
          return;
        }
      } else if (t === "method_definition") {
        const nameNode = node.childForFieldName("name");
        pushSymbol(node, nameNode?.text, "method");
      } else if (t === "interface_declaration") {
        const nameNode = node.childForFieldName("name");
        pushSymbol(node, nameNode?.text, "interface");
      } else if (t === "type_alias_declaration") {
        const nameNode = node.childForFieldName("name");
        pushSymbol(node, nameNode?.text, "type");
      } else if (t === "import_statement") {
        const sourceNode = node.childForFieldName("source");
        pushSymbol(node, sourceNode?.text?.replace(/['"]/g, "") || "import", "import");
      } else if (t === "lexical_declaration" || t === "variable_declaration") {
        for (const decl of node.namedChildren) {
          if (decl.type === "variable_declarator") {
            const nameNode = decl.childForFieldName("name");
            const valueNode = decl.childForFieldName("value");
            if (valueNode && (valueNode.type === "arrow_function" || valueNode.type === "function_expression" || valueNode.type === "function")) {
              pushSymbol(node, nameNode?.text, "function");
            }
          }
        }
      }
    }

    for (const child of node.namedChildren) {
      visit(child, classStack);
    }
  };

  visit(tree.rootNode, []);
  return symbols;
}

if (typeof self !== "undefined" && typeof (self as unknown as { postMessage?: unknown }).postMessage === "function") {
  self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
    const { id, filePath, content } = event.data;
    try {
      const grammarInfo = resolveGrammarInfo(filePath);
      if (!grammarInfo) {
        const extracted = await extractSymbols(filePath, content);
        const lexical = extracted.map((sym: IndexedSymbol) => ({
          name: sym.name,
          kind: (sym.kind as AstSymbolKind) || "function",
          filePath,
          startLine: sym.startLine,
          endLine: sym.endLine,
          signature: sym.signature || "",
          parser: "lexical" as const
        }));
        self.postMessage({ id, symbols: lexical });
        return;
      }

      const ParserCls = await ensureInitialized();
      const lang = await getLanguage(grammarInfo.key, grammarInfo.wasmName);
      const parser = new ParserCls();
      parser.setLanguage(lang);
      const tree = parser.parse(content);
      const symbols = extractSymbolsFromTree(tree, grammarInfo.key, filePath, content);
      tree.delete();
      parser.delete();
      self.postMessage({ id, symbols });
    } catch (err) {
      self.postMessage({
        id,
        symbols: [],
        error: err instanceof Error ? err.message : String(err)
      });
    }
  };
}
