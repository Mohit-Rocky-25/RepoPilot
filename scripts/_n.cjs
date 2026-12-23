"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// scripts/_n.ts
var import_fs = __toESM(require("fs"));

// packages/indexer/src/symbolExtractor.ts
var treeSitterInitialized = false;
var treeSitterInitPromise = null;
var ParserConstructor = null;
var loadedLanguages = /* @__PURE__ */ new Map();
var currentWasmState = { status: "idle", language: null };
var wasmListeners = /* @__PURE__ */ new Set();
function getWasmStatus() {
  return { ...currentWasmState };
}
function setWasmState(status, language) {
  currentWasmState = {
    status,
    language: language !== void 0 ? language : currentWasmState.language
  };
  for (const listener of wasmListeners) {
    try {
      listener(getWasmStatus());
    } catch {
    }
  }
}
var WASM_CACHE_NAME = "repopilot-wasm-v1";
async function loadWasmWithCacheStorage(wasmBase, wasmFileName) {
  const path = await import("path");
  const fallbackPath = path.join(wasmBase, wasmFileName);
  if (typeof window !== "undefined" && typeof window.caches !== "undefined") {
    try {
      const cache = await window.caches.open(WASM_CACHE_NAME);
      const cacheMatch = await cache.match(wasmFileName);
      if (cacheMatch) {
        const bytes = await cacheMatch.arrayBuffer();
        return await ParserConstructor.Language.load(new Uint8Array(bytes));
      }
      const response = await fetch(`/wasm/${wasmFileName}`);
      if (response.ok) {
        await cache.put(wasmFileName, response.clone());
        const bytes = await response.arrayBuffer();
        return await ParserConstructor.Language.load(new Uint8Array(bytes));
      }
    } catch {
    }
  }
  return await ParserConstructor.Language.load(fallbackPath);
}
async function initTreeSitter() {
  if (treeSitterInitialized) return true;
  if (treeSitterInitPromise) return treeSitterInitPromise;
  treeSitterInitPromise = (async () => {
    try {
      if (typeof window !== "undefined") {
        try {
          const check = await fetch("/wasm/tree-sitter.wasm", { method: "HEAD" });
          if (!check.ok) {
            setWasmState("fallback", null);
            return false;
          }
        } catch {
          setWasmState("fallback", null);
          return false;
        }
      }
      const Parser = (await import("web-tree-sitter")).default || await import("web-tree-sitter");
      ParserConstructor = Parser;
      let locateFile;
      if (typeof window !== "undefined") {
        locateFile = (file) => `/wasm/${file}`;
      } else {
        try {
          const path = await import("path");
          locateFile = (file) => {
            return path.resolve("node_modules/web-tree-sitter", file);
          };
        } catch {
        }
      }
      await Parser.init(locateFile ? { locateFile } : void 0);
      treeSitterInitialized = true;
      return true;
    } catch (err) {
      return false;
    }
  })();
  return treeSitterInitPromise;
}
async function getLanguageGrammar(langKey) {
  if (loadedLanguages.has(langKey)) {
    return loadedLanguages.get(langKey);
  }
  const ready = await initTreeSitter();
  if (!ready || !ParserConstructor) return null;
  try {
    const path = await import("path");
    const wasmBase = path.resolve("node_modules/tree-sitter-wasms/out");
    let wasmFileName = "";
    switch (langKey) {
      case "typescript":
        wasmFileName = "tree-sitter-typescript.wasm";
        break;
      case "tsx":
        wasmFileName = "tree-sitter-tsx.wasm";
        break;
      case "javascript":
        wasmFileName = "tree-sitter-javascript.wasm";
        break;
      case "python":
        wasmFileName = "tree-sitter-python.wasm";
        break;
      case "go":
        wasmFileName = "tree-sitter-go.wasm";
        break;
      case "rust":
        wasmFileName = "tree-sitter-rust.wasm";
        break;
      case "java":
        wasmFileName = "tree-sitter-java.wasm";
        break;
      case "cpp":
        wasmFileName = "tree-sitter-cpp.wasm";
        break;
      case "kotlin":
        wasmFileName = "tree-sitter-kotlin.wasm";
        break;
      default:
        return null;
    }
    const lang = await loadWasmWithCacheStorage(wasmBase, wasmFileName);
    loadedLanguages.set(langKey, lang);
    setWasmState("ready", langKey);
    return lang;
  } catch {
    return null;
  }
}
async function extractSymbols(filePath, content, language) {
  if (!content || typeof content !== "string") {
    return [];
  }
  const ext = filePath.split(".").pop()?.toLowerCase();
  const langKey = resolveLanguageKey(ext, language);
  if (langKey) {
    let parser;
    let tree;
    try {
      const grammar = await getLanguageGrammar(langKey);
      if (grammar && ParserConstructor) {
        parser = new ParserConstructor();
        parser.setLanguage(grammar);
        tree = parser.parse(content);
        if (tree && tree.rootNode) {
          const symbols = extractFromAst(filePath, tree.rootNode, langKey, content);
          if (symbols.length > 0 || !tree.rootNode.hasError()) {
            return symbols;
          }
        }
      }
    } catch {
    } finally {
      tree?.delete?.();
      parser?.delete?.();
    }
  }
  return extractSymbolsHeuristic(filePath, content, language);
}
function resolveLanguageKey(ext, language) {
  if (ext === "tsx") return "tsx";
  if (ext === "ts") return "typescript";
  if (ext === "jsx" || ext === "js" || ext === "mjs" || ext === "cjs") return "javascript";
  if (ext === "py") return "python";
  if (ext === "go") return "go";
  if (ext === "rs") return "rust";
  if (ext === "java") return "java";
  if (ext === "cpp" || ext === "cc" || ext === "cxx" || ext === "hpp" || ext === "h") return "cpp";
  if (ext === "kt" || ext === "kts") return "kotlin";
  if (language === "TypeScript") return ext === "tsx" ? "tsx" : "typescript";
  if (language === "JavaScript") return "javascript";
  if (language === "Python") return "python";
  if (language === "Go") return "go";
  if (language === "Rust") return "rust";
  if (language === "Java") return "java";
  if (language === "C++" || language === "Cpp") return "cpp";
  if (language === "Kotlin") return "kotlin";
  return null;
}
function extractFromAst(filePath, rootNode, langKey, content) {
  const symbols = [];
  const lines = content.split("\n");
  const getSig = (startRow, endRow) => {
    return lines[startRow]?.trim() || "";
  };
  function walk(node, parentClass = null) {
    const startLine = node.startPosition.row + 1;
    const endLine = node.endPosition.row + 1;
    switch (langKey) {
      case "typescript":
      case "tsx":
      case "javascript": {
        if (node.type === "interface_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:iface:${name}:${startLine}`,
              name,
              kind: "interface",
              filePath,
              startLine,
              endLine,
              signature: `interface ${name}`,
              confidence: "ast"
            });
          }
        } else if (node.type === "type_alias_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:type:${name}:${startLine}`,
              name,
              kind: "type",
              filePath,
              startLine,
              endLine,
              signature: `type ${name}`,
              confidence: "ast"
            });
          }
        } else if (node.type === "class_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:class:${name}:${startLine}`,
              name,
              kind: "class",
              filePath,
              startLine,
              endLine,
              signature: `class ${name}`,
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "method_definition") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:method:${name}:${startLine}`,
              name,
              kind: "method",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        } else if (node.type === "function_declaration" || node.type === "generator_function_declaration" || node.type === "function_signature") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:fn:${name}:${startLine}`,
              name,
              kind: "function",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        } else if (node.type === "lexical_declaration" || node.type === "variable_declaration") {
          const isModuleLevel = /^(program|export_statement)$/.test(node.parent?.type ?? "");
          for (const decl of node.children) {
            if (decl.type === "variable_declarator") {
              const name = decl.childForFieldName("name")?.text;
              const val = decl.childForFieldName("value");
              if (name && val && /^[\w$]+$/.test(name)) {
                const isWrappedFunction = val.type === "call_expression" && /^(arrow_function|function|function_expression)$/.test(
                  val.childForFieldName("arguments")?.namedChildren?.[0]?.type ?? ""
                );
                if (/^(arrow_function|function|function_expression)$/.test(val.type) || isWrappedFunction) {
                  symbols.push({
                    id: `${filePath}:fn:${name}:${startLine}`,
                    name,
                    kind: "function",
                    filePath,
                    startLine,
                    endLine: val.endPosition.row + 1,
                    signature: getSig(node.startPosition.row, node.endPosition.row),
                    confidence: "ast"
                  });
                } else if (isModuleLevel && node.text.startsWith("const")) {
                  symbols.push({
                    id: `${filePath}:const:${name}:${startLine}`,
                    name,
                    kind: "constant",
                    filePath,
                    startLine,
                    endLine,
                    signature: `const ${name}`,
                    confidence: "ast"
                  });
                }
              }
            }
          }
        }
        break;
      }
      case "python": {
        if (node.type === "class_definition") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:class:${name}:${startLine}`,
              name,
              kind: "class",
              filePath,
              startLine,
              endLine,
              signature: `class ${name}`,
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "function_definition") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            const kind = parentClass ? "method" : "function";
            symbols.push({
              id: `${filePath}:${kind === "method" ? "method" : "fn"}:${name}:${startLine}`,
              name,
              kind,
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        } else if (node.type === "decorated_definition") {
          for (const child of node.children) {
            if (child.type === "function_definition" || child.type === "class_definition") {
              walk(child, parentClass);
            }
          }
          return;
        }
        break;
      }
      case "go": {
        if (node.type === "function_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:fn:${name}:${startLine}`,
              name,
              kind: "function",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
          }
        } else if (node.type === "method_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:method:${name}:${startLine}`,
              name,
              kind: "method",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
          }
        } else if (node.type === "type_declaration") {
          for (const child of node.children) {
            if (child.type === "type_spec") {
              const name = child.childForFieldName("name")?.text;
              const typeNode = child.childForFieldName("type");
              if (name) {
                const kind = typeNode?.type === "struct_type" ? "class" : typeNode?.type === "interface_type" ? "interface" : "type";
                symbols.push({
                  id: `${filePath}:${kind}:${name}:${startLine}`,
                  name,
                  kind,
                  filePath,
                  startLine,
                  endLine: child.endPosition.row + 1,
                  signature: `type ${name}`,
                  confidence: "ast"
                });
              }
            }
          }
        } else if (node.type === "const_declaration") {
          for (const child of node.children) {
            if (child.type === "const_spec") {
              const name = child.childForFieldName("name")?.text || child.children[0]?.text;
              if (name) {
                symbols.push({
                  id: `${filePath}:const:${name}:${startLine}`,
                  name,
                  kind: "constant",
                  filePath,
                  startLine,
                  endLine: child.endPosition.row + 1,
                  signature: `const ${name}`,
                  confidence: "ast"
                });
              }
            }
          }
        }
        break;
      }
      case "rust": {
        if (node.type === "function_item") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            const kind = parentClass ? "method" : "function";
            symbols.push({
              id: `${filePath}:${kind === "method" ? "method" : "fn"}:${name}:${startLine}`,
              name,
              kind,
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
          }
        } else if (node.type === "struct_item") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:struct:${name}:${startLine}`,
              name,
              kind: "class",
              filePath,
              startLine,
              endLine,
              signature: `struct ${name}`,
              confidence: "ast"
            });
          }
        } else if (node.type === "trait_item") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:trait:${name}:${startLine}`,
              name,
              kind: "interface",
              filePath,
              startLine,
              endLine,
              signature: `trait ${name}`,
              confidence: "ast"
            });
          }
        } else if (node.type === "enum_item") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:enum:${name}:${startLine}`,
              name,
              kind: "type",
              filePath,
              startLine,
              endLine,
              signature: `enum ${name}`,
              confidence: "ast"
            });
          }
        } else if (node.type === "const_item") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:const:${name}:${startLine}`,
              name,
              kind: "constant",
              filePath,
              startLine,
              endLine,
              signature: `const ${name}`,
              confidence: "ast"
            });
          }
        } else if (node.type === "impl_item") {
          const typeNode = node.childForFieldName("type");
          const implName = typeNode?.text || null;
          for (const child of node.children) {
            walk(child, implName);
          }
          return;
        }
        break;
      }
      case "java": {
        if (node.type === "class_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:class:${name}:${startLine}`,
              name,
              kind: "class",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "interface_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:iface:${name}:${startLine}`,
              name,
              kind: "interface",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "enum_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:enum:${name}:${startLine}`,
              name,
              kind: "type",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "constructor_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:constructor:${name}:${startLine}`,
              name,
              kind: "method",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        } else if (node.type === "method_declaration") {
          const name = node.childForFieldName("name")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:method:${name}:${startLine}`,
              name,
              kind: "method",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        }
        break;
      }
      case "cpp": {
        if (node.type === "class_specifier" || node.type === "struct_specifier") {
          const name = node.childForFieldName("name")?.text || node.children.find((c) => c.type === "type_identifier")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:class:${name}:${startLine}`,
              name,
              kind: "class",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "enum_specifier") {
          const name = node.childForFieldName("name")?.text || node.children.find((c) => c.type === "type_identifier")?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:enum:${name}:${startLine}`,
              name,
              kind: "type",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            return;
          }
        } else if (node.type === "function_definition") {
          let declarator = node.childForFieldName("declarator");
          while (declarator && declarator.childForFieldName && declarator.childForFieldName("declarator")) {
            declarator = declarator.childForFieldName("declarator");
          }
          const name = declarator?.childForFieldName("name")?.text || declarator?.text?.split("(")[0]?.trim() || node.children.find((c) => c.type === "function_declarator")?.children.find((c) => c.type === "identifier" || c.type === "field_identifier")?.text;
          if (name) {
            const kind = parentClass ? "method" : "function";
            symbols.push({
              id: `${filePath}:${kind === "method" ? "method" : "fn"}:${name}:${startLine}`,
              name,
              kind,
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        }
        break;
      }
      case "kotlin": {
        if (node.type === "class_declaration") {
          const nameNode = node.children.find((c) => c.type === "type_identifier");
          const name = nameNode?.text;
          const isInterface = node.children.some((c) => c.type === "interface" || c.text === "interface");
          const isEnum = node.children.some((c) => c.type === "enum" || c.text === "enum");
          if (name) {
            const kind = isInterface ? "interface" : isEnum ? "type" : "class";
            symbols.push({
              id: `${filePath}:${kind}:${name}:${startLine}`,
              name,
              kind,
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "object_declaration") {
          const nameNode = node.children.find((c) => c.type === "type_identifier");
          const name = nameNode?.text;
          if (name) {
            symbols.push({
              id: `${filePath}:class:${name}:${startLine}`,
              name,
              kind: "class",
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, name);
            }
            return;
          }
        } else if (node.type === "function_declaration") {
          const nameNode = node.children.find((c) => c.type === "simple_identifier");
          const name = nameNode?.text;
          if (name) {
            const kind = parentClass ? "method" : "function";
            symbols.push({
              id: `${filePath}:${kind === "method" ? "method" : "fn"}:${name}:${startLine}`,
              name,
              kind,
              filePath,
              startLine,
              endLine,
              signature: getSig(node.startPosition.row, node.endPosition.row),
              confidence: "ast"
            });
            for (const child of node.children) {
              walk(child, parentClass);
            }
            return;
          }
        } else if (node.type === "secondary_constructor") {
          const name = parentClass || "constructor";
          symbols.push({
            id: `${filePath}:constructor:${name}:${startLine}`,
            name,
            kind: "method",
            filePath,
            startLine,
            endLine,
            signature: getSig(node.startPosition.row, node.endPosition.row),
            confidence: "ast"
          });
          return;
        }
        break;
      }
    }
    for (const child of node.children) {
      walk(child, parentClass);
    }
  }
  walk(rootNode, null);
  return symbols;
}
function extractSymbolsHeuristic(filePath, content, language) {
  if (!content || typeof content !== "string") {
    return [];
  }
  const symbols = [];
  const lines = content.split("\n");
  const ext = filePath.split(".").pop()?.toLowerCase();
  if (language === "TypeScript" || language === "JavaScript" || ext === "ts" || ext === "tsx" || ext === "js" || ext === "jsx") {
    extractJsTsHeuristic(filePath, lines, symbols);
  } else if (language === "Python" || ext === "py") {
    extractPythonHeuristic(filePath, lines, symbols);
  } else if (language === "Go" || ext === "go") {
    extractGoHeuristic(filePath, lines, symbols);
  } else if (language === "Rust" || ext === "rs") {
    extractRustHeuristic(filePath, lines, symbols);
  } else if (language === "Java" || ext === "java") {
    extractJavaHeuristic(filePath, lines, symbols);
  } else if (language === "C++" || language === "Cpp" || ext === "cpp" || ext === "cc" || ext === "cxx" || ext === "hpp" || ext === "h") {
    extractCppHeuristic(filePath, lines, symbols);
  } else if (language === "Kotlin" || ext === "kt" || ext === "kts") {
    extractKotlinHeuristic(filePath, lines, symbols);
  }
  return symbols;
}
function findBraceEndLine(lines, startIdx) {
  let openBraces = 0;
  let foundFirst = false;
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    for (let c = 0; c < line.length; c++) {
      if (line[c] === "{") {
        openBraces++;
        foundFirst = true;
      } else if (line[c] === "}") {
        openBraces--;
        if (foundFirst && openBraces <= 0) {
          return i + 1;
        }
      }
    }
  }
  return startIdx + 1;
}
function findPythonEndLine(lines, startIdx) {
  const startIndent = lines[startIdx].search(/\S/);
  if (startIndent === -1) return startIdx + 1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const indent = line.search(/\S/);
    if (indent !== -1 && indent <= startIndent) {
      return i;
    }
  }
  return lines.length;
}
function extractJsTsHeuristic(filePath, lines, symbols) {
  const funcPattern = /(?:export\s+)?(?:async\s+)?function\s*\*?\s+([a-zA-Z0-9_$]+)\s*\(([^)]*)\)/;
  const arrowFuncPattern = /(?:export\s+)?(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/;
  const constPattern = /(?:export\s+)?const\s+([A-Z0-9_$]+)\s*=/;
  const classPattern = /(?:export\s+)?(?:abstract\s+)?class\s+([a-zA-Z0-9_$]+)/;
  const interfacePattern = /(?:export\s+)?interface\s+([a-zA-Z0-9_$]+)/;
  const typePattern = /(?:export\s+)?type\s+([a-zA-Z0-9_$]+)\s*=/;
  const methodPattern = /^\s*(?:async\s+)?([a-zA-Z0-9_$]+)\s*\(([^)]*)\)\s*(?::\s*[^{]+)?\s*\{/;
  let insideClass = false;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) return;
    let match = funcPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:fn:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "function",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `function ${match[1]}(${match[2] || ""})`,
        confidence: "heuristic"
      });
      return;
    }
    match = arrowFuncPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:fn:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "function",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `const ${match[1]} = (${match[2] || ""}) =>`,
        confidence: "heuristic"
      });
      return;
    }
    match = classPattern.exec(trimmed);
    if (match) {
      insideClass = true;
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:class:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `class ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = interfacePattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:iface:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "interface",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `interface ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = typePattern.exec(trimmed);
    if (match) {
      symbols.push({
        id: `${filePath}:type:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "type",
        filePath,
        startLine: idx + 1,
        endLine: idx + 1,
        signature: `type ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = constPattern.exec(trimmed);
    if (match) {
      symbols.push({
        id: `${filePath}:const:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "constant",
        filePath,
        startLine: idx + 1,
        endLine: idx + 1,
        signature: `const ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    if (insideClass) {
      match = methodPattern.exec(line);
      if (match && !["if", "for", "while", "switch", "catch"].includes(match[1])) {
        const endLine = findBraceEndLine(lines, idx);
        symbols.push({
          id: `${filePath}:method:${match[1]}:${idx + 1}`,
          name: match[1],
          kind: "method",
          filePath,
          startLine: idx + 1,
          endLine,
          signature: `${match[1]}(${match[2] || ""})`,
          confidence: "heuristic"
        });
      }
    }
  });
}
function extractPythonHeuristic(filePath, lines, symbols) {
  const pyFuncPattern = /^(?:\s*)(?:async\s+)?def\s+([a-zA-Z0-9_]+)\s*\(([^)]*)/;
  const pyClassPattern = /^(?:\s*)class\s+([a-zA-Z0-9_]+)/;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) return;
    let match = pyClassPattern.exec(line);
    if (match) {
      const endLine = findPythonEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:class:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `class ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = pyFuncPattern.exec(line);
    if (match) {
      const isIndented = line.search(/\S/) > 0;
      const kind = isIndented ? "method" : "function";
      const endLine = findPythonEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:${kind === "method" ? "method" : "fn"}:${match[1]}:${idx + 1}`,
        name: match[1],
        kind,
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `def ${match[1]}(${match[2] || ""})`,
        confidence: "heuristic"
      });
    }
  });
}
function extractGoHeuristic(filePath, lines, symbols) {
  const goFuncPattern = /^func\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)/;
  const goMethodPattern = /^func\s+\([^)]+\)\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)/;
  const goTypePattern = /^type\s+([a-zA-Z0-9_]+)\s+(struct|interface|[a-zA-Z0-9_]+)/;
  const goConstPattern = /^const\s+([a-zA-Z0-9_]+)\s*=/;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//")) return;
    let match = goMethodPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:method:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "method",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `func (...) ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = goFuncPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:fn:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "function",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `func ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = goTypePattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      const kind = match[2] === "struct" ? "class" : match[2] === "interface" ? "interface" : "type";
      symbols.push({
        id: `${filePath}:${kind}:${match[1]}:${idx + 1}`,
        name: match[1],
        kind,
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `type ${match[1]} ${match[2]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = goConstPattern.exec(trimmed);
    if (match) {
      symbols.push({
        id: `${filePath}:const:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "constant",
        filePath,
        startLine: idx + 1,
        endLine: idx + 1,
        signature: `const ${match[1]}`,
        confidence: "heuristic"
      });
    }
  });
}
function extractRustHeuristic(filePath, lines, symbols) {
  const rustFnPattern = /(?:pub\s+)?(?:async\s+)?fn\s+([a-zA-Z0-9_]+)/;
  const rustStructPattern = /(?:pub\s+)?struct\s+([a-zA-Z0-9_]+)/;
  const rustEnumPattern = /(?:pub\s+)?enum\s+([a-zA-Z0-9_]+)/;
  const rustTraitPattern = /(?:pub\s+)?trait\s+([a-zA-Z0-9_]+)/;
  const rustConstPattern = /(?:pub\s+)?const\s+([A-Z0-9_]+)\s*:/;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//")) return;
    let match = rustFnPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:fn:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "function",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `fn ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = rustStructPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:struct:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `struct ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = rustTraitPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:trait:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "interface",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `trait ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = rustEnumPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:enum:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "type",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `enum ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = rustConstPattern.exec(trimmed);
    if (match) {
      symbols.push({
        id: `${filePath}:const:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "constant",
        filePath,
        startLine: idx + 1,
        endLine: idx + 1,
        signature: `const ${match[1]}`,
        confidence: "heuristic"
      });
    }
  });
}
function extractJavaHeuristic(filePath, lines, symbols) {
  const javaClassPattern = /(?:public\s+|protected\s+|private\s+)?(?:abstract\s+|final\s+)?class\s+([a-zA-Z0-9_]+)/;
  const javaInterfacePattern = /(?:public\s+|protected\s+|private\s+)?interface\s+([a-zA-Z0-9_]+)/;
  const javaEnumPattern = /(?:public\s+|protected\s+|private\s+)?enum\s+([a-zA-Z0-9_]+)/;
  const javaMethodPattern = /(?:public|protected|private|static|final|native|synchronized|abstract)\s+[\w\<\>\[\],\s]+\s+([a-zA-Z0-9_]+)\s*\([^)]*\)\s*(?:throws\s+[\w,\s]+)?\s*[{;]/;
  let currentClass = null;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    let match = javaClassPattern.exec(trimmed);
    if (match) {
      currentClass = match[1];
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:class:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `class ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = javaInterfacePattern.exec(trimmed);
    if (match) {
      currentClass = match[1];
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:iface:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "interface",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `interface ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = javaEnumPattern.exec(trimmed);
    if (match) {
      currentClass = match[1];
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:enum:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "type",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `enum ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    if (currentClass) {
      const ctorPattern = new RegExp(`^(?:public\\s+|protected\\s+|private\\s+)?${currentClass}\\s*\\([^)]*\\)`);
      match = ctorPattern.exec(trimmed);
      if (match) {
        const endLine = findBraceEndLine(lines, idx);
        symbols.push({
          id: `${filePath}:constructor:${currentClass}:${idx + 1}`,
          name: currentClass,
          kind: "method",
          filePath,
          startLine: idx + 1,
          endLine,
          signature: trimmed.split("{")[0].trim(),
          confidence: "heuristic"
        });
        return;
      }
    }
    match = javaMethodPattern.exec(trimmed);
    if (match && !["if", "for", "while", "switch", "catch"].includes(match[1])) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:method:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "method",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: trimmed.split("{")[0].trim(),
        confidence: "heuristic"
      });
    }
  });
}
function extractCppHeuristic(filePath, lines, symbols) {
  const cppClassPattern = /(?:class|struct)\s+([a-zA-Z0-9_]+)\s*(?::|{|\n)/;
  const cppEnumPattern = /enum\s+(?:class\s+)?([a-zA-Z0-9_]+)/;
  const cppFuncPattern = /(?:[\w:<>]+\s+)+([a-zA-Z0-9_]+)\s*\([^)]*\)\s*(?:const)?\s*[{;]/;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("#")) return;
    let match = cppClassPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:class:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `class ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = cppEnumPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:enum:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "type",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `enum ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = cppFuncPattern.exec(trimmed);
    if (match && !["if", "for", "while", "switch", "catch"].includes(match[1])) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:fn:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "function",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: trimmed.split("{")[0].trim(),
        confidence: "heuristic"
      });
    }
  });
}
function extractKotlinHeuristic(filePath, lines, symbols) {
  const ktClassPattern = /(?:data\s+|sealed\s+|open\s+)?class\s+([a-zA-Z0-9_]+)/;
  const ktInterfacePattern = /interface\s+([a-zA-Z0-9_]+)/;
  const ktEnumPattern = /enum\s+class\s+([a-zA-Z0-9_]+)/;
  const ktObjectPattern = /object\s+([a-zA-Z0-9_]+)/;
  const ktFuncPattern = /fun\s+(?:<[^>]+>\s+)?([a-zA-Z0-9_]+)\s*\(/;
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("/*")) return;
    let match = ktEnumPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:enum:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "type",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `enum ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = ktInterfacePattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:iface:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "interface",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `interface ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = ktClassPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:class:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `class ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = ktObjectPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:class:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "class",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: `object ${match[1]}`,
        confidence: "heuristic"
      });
      return;
    }
    match = ktFuncPattern.exec(trimmed);
    if (match) {
      const endLine = findBraceEndLine(lines, idx);
      symbols.push({
        id: `${filePath}:fn:${match[1]}:${idx + 1}`,
        name: match[1],
        kind: "function",
        filePath,
        startLine: idx + 1,
        endLine,
        signature: trimmed.split("{")[0].trim(),
        confidence: "heuristic"
      });
    }
  });
}

// scripts/_n.ts
process.on("exit", (c) => console.log("exit", c, process.version));
(async () => {
  for (const n of ["honojs__hono", "vitejs__vite"]) {
    const { files } = JSON.parse(import_fs.default.readFileSync(`/tmp/${n}.json`, "utf8"));
    let k = 0, last = "";
    try {
      for (const f of files) {
        last = f.path;
        k += (await extractSymbols(f.path, f.content, f.language)).length;
      }
      console.log(n, k);
    } catch (e) {
      console.log(n, "threw at", last, e?.message);
    }
  }
})();
