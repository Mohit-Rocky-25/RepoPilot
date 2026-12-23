import { extractSymbols } from "@repopilot/indexer";
import type { Binding, FileModel, Occurrence } from "./model";
import { familyOf, Resolver, type Resolution, type Target } from "./resolver";

export interface Place {
  filePath: string;
  line: number;
  column: number;
  /** The line of code, trimmed. */
  text: string;
}

export interface SymbolLookup {
  name: string;
  /** "external" covers packages and names the language itself provides. */
  scope: "local" | "repository" | "external";
  /** True when scopes and imports lead to these definitions; false when only the name matches. */
  certain: boolean;
  /** The package an external name comes from, when the file says so. */
  from?: string;
  importedAt?: Place;
  definitions: (Place & { endLine: number })[];
  uses: Place[];
  /** Same name, but the code does not say which definition is meant. */
  possibleUses: Place[];
  /** Not every file that contains the name was read. */
  partial: boolean;
}

export interface LookupRequest {
  contents: Map<string, string>;
  filePath: string;
  /** Both 1-based. */
  line: number;
  column: number;
}

const MAX_FILES = 600;
const MAX_PLACES = 300;
const MAX_CANDIDATES = 40;
const CODE_FILE = /\.(rs|java|kt|kts|cpp|cc|cxx|hpp|h)$/i;

const resolvers = new WeakMap<Map<string, string>, Resolver>();
function resolverFor(contents: Map<string, string>): Resolver {
  let resolver = resolvers.get(contents);
  if (!resolver) resolvers.set(contents, (resolver = new Resolver(contents)));
  return resolver;
}

const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordPattern = (name: string, flags = "") => new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`, flags);

function place(contents: Map<string, string>, filePath: string, line: number, column: number): Place {
  const text = contents.get(filePath)?.split("\n", line)[line - 1] ?? "";
  return { filePath, line, column, text: text.trim().slice(0, 200) };
}

const idOf = (t: Target) => `${t.filePath}\0${t.binding.index}`;
const isMember = (b: Binding) => b.kind === "member";

export async function lookupSymbol(request: LookupRequest): Promise<SymbolLookup | null> {
  const { contents, filePath, line, column } = request;
  const source = contents.get(filePath);
  if (source === undefined) return null;
  const family = familyOf(filePath);
  if (!family) return CODE_FILE.test(filePath) ? lookupByName(request) : null;

  const resolver = resolverFor(contents);
  const model = await resolver.load(filePath);
  if (!model) return lookupByName(request);
  const origin = model?.occurrences.find((o) => o.line === line && o.column <= column && column < o.column + o.name.length);
  if (!origin) return null;
  if (origin.role === "key" && family === "python") return null;

  const { name } = origin;
  const result: SymbolLookup = { name, scope: "repository", certain: true, definitions: [], uses: [], possibleUses: [], partial: false };
  const resolution = await resolver.resolve(filePath, origin);
  const define = (targets: Target[]) =>
    targets.map((t) => ({ ...place(contents, t.filePath, t.binding.line, t.binding.column), endLine: t.binding.endLine }));

  if (resolution.state === "external") {
    const { from, importedAt } = resolution;
    // The package itself is not here, but this file's own uses of it are
    for (const o of importedAt ? model.occurrences : []) {
      if (o.name !== importedAt!.name || o.role !== "plain" || o.index === importedAt!.index) continue;
      const r = await resolver.resolve(filePath, o);
      if (r.state === "external" && r.importedAt === importedAt) result.uses.push(place(contents, filePath, o.line, o.column));
    }
    return {
      ...result,
      scope: "external",
      ...(from ? { from } : {}),
      ...(importedAt ? { importedAt: place(contents, filePath, importedAt.line, importedAt.column) } : {})
    };
  }
  if (resolution.state === "module") {
    return { ...result, definitions: [{ ...place(contents, resolution.file, 1, 1), endLine: 1 }] };
  }

  const files = filesWith(contents, name, family, filePath);
  result.partial = files.length > MAX_FILES;
  const searched = files.slice(0, MAX_FILES);

  if (resolution.state === "certain") {
    const [first] = resolution.targets;
    result.definitions = define(resolution.targets);
    const home = (await resolver.load(first.filePath))!;
    const inClass = home.scopes[first.binding.scope].kind === "class" && first.binding.kind !== "param";
    if (!isMember(first.binding) && first.binding.scope !== 0 && !inClass) result.scope = "local";
    await collectUses(resolver, contents, resolution, home, result, searched);
    return result;
  }

  // Nothing says which one is meant: offer everything in the repository with that name
  const candidates: Target[] = [];
  const unresolved: { filePath: string; o: Occurrence }[] = [];
  for (const path of searched) {
    const m = await resolver.load(path);
    if (!m) continue;
    for (const o of m.occurrences) {
      if (o.name !== name) continue;
      const own = resolver.declaredAt(m, o);
      if (own ? isMember(own) || m.scopes[own.scope].kind === "class" : false) candidates.push({ filePath: path, binding: own! });
      else if (o.role === "member") unresolved.push({ filePath: path, o });
    }
  }
  if (candidates.length === 0) return { ...result, scope: "external", certain: false };
  result.certain = false;
  result.partial ||= candidates.length > MAX_CANDIDATES || unresolved.length > MAX_PLACES;
  result.definitions = define(candidates.slice(0, MAX_CANDIDATES));
  for (const { filePath: path, o } of unresolved.slice(0, MAX_PLACES)) {
    if ((await resolver.resolve(path, o)).state === "unknown") result.possibleUses.push(place(contents, path, o.line, o.column));
  }
  return result;
}

/** Files of one language that contain the word, the current file and its neighbours first. */
function filesWith(contents: Map<string, string>, name: string, family: string, near: string): string[] {
  const word = wordPattern(name);
  const files: string[] = [];
  for (const [path, text] of contents) if (familyOf(path) === family && text.includes(name) && word.test(text)) files.push(path);
  const folder = near.split("/").slice(0, -1).join("/");
  const rank = (p: string) => (p === near ? 0 : p.startsWith(folder) ? 1 : 2);
  return files.sort((a, b) => rank(a) - rank(b));
}

async function collectUses(
  resolver: Resolver,
  contents: Map<string, string>,
  { targets, all }: { targets: Target[]; all: Target[] },
  home: FileModel,
  result: SymbolLookup,
  searched: string[]
) {
  const wanted = new Set(all.map(idOf));
  const shown = new Set(targets.map(idOf));
  const definitionNames = new Set(targets.map((t) => t.binding.name));
  const files = result.scope === "local" ? [home.path] : new Set([home.path, ...searched]);
  // `import Anything from "./store"` can rename a default export without saying the original name
  if (result.scope !== "local" && home.language === "js") {
    const isDefault =
      definitionNames.has(home.exports.get("default")?.local ?? "\0") ||
      (home.commonJs?.t === "id" && definitionNames.has(home.commonJs.name));
    const parts = home.path.replace(/\.\w+$/, "").split("/");
    const stem = parts[parts.length - 1] === "index" ? parts[parts.length - 2] : parts[parts.length - 1];
    if (isDefault && stem) {
      for (const [path, text] of contents) if (familyOf(path) === "js" && text.includes(stem)) (files as Set<string>).add(path);
    }
    if (definitionNames.size > 0 && ![...definitionNames].includes(result.name)) {
      for (const n of definitionNames) for (const path of filesWith(contents, n, "js", home.path).slice(0, MAX_FILES)) (files as Set<string>).add(path);
    }
  } else if (result.scope !== "local" && !definitionNames.has(result.name)) {
    for (const n of definitionNames) for (const path of filesWith(contents, n, home.language, home.path).slice(0, MAX_FILES)) (files as Set<string>).add(path);
  }

  const member = isMember(targets[0].binding) || home.scopes[targets[0].binding.scope]?.kind === "class";
  for (const path of files) {
    const model = await resolver.load(path);
    if (!model) continue;
    const names = new Set(definitionNames);
    for (const scope of model.scopes) {
      for (const [local, bindings] of scope.names) {
        const from = bindings[0].from;
        if (from && !names.has(local) && (definitionNames.has(from.imported) || /^(default|\*cjs)$/.test(from.imported))) names.add(local);
      }
    }
    for (const o of model.occurrences) {
      if (!names.has(o.name) || o.role === "key" || o.alias) continue;
      if (shown.has(`${path}\0${o.index}`)) continue;
      if (result.uses.length >= MAX_PLACES) {
        result.partial = true;
        return;
      }
      const r: Resolution = await resolver.resolve(path, o);
      if (r.state === "certain" && r.all.some((t) => wanted.has(idOf(t)))) result.uses.push(place(contents, path, o.line, o.column));
      else if (r.state === "unknown" && member && o.role === "member" && definitionNames.has(o.name)) {
        if (result.possibleUses.length < MAX_PLACES) result.possibleUses.push(place(contents, path, o.line, o.column));
        else result.partial = true;
      }
    }
  }
}

/** For languages without scope rules here: definitions and mentions with the same name, never called certain. */
async function lookupByName({ contents, filePath, line, column }: LookupRequest): Promise<SymbolLookup | null> {
  const text = contents.get(filePath)!.split("\n")[line - 1] ?? "";
  const name = Array.from(text.matchAll(/[A-Za-z_]\w*/g)).find((m) => m.index! < column && column <= m.index! + m[0].length)?.[0];
  if (!name) return null;
  const extension = filePath.split(".").pop()!;
  const group = /^(cpp|cc|cxx|hpp|h)$/.test(extension) ? /\.(cpp|cc|cxx|hpp|h)$/ : /^kts?$|^java$/.test(extension) ? /\.(kts?|java)$/ : new RegExp(`\\.${extension}$`);
  const word = wordPattern(name);
  const result: SymbolLookup = { name, scope: "repository", certain: false, definitions: [], uses: [], possibleUses: [], partial: false };
  let read = 0;
  for (const [path, content] of contents) {
    if (!group.test(path) || !content.includes(name) || !word.test(content)) continue;
    if (++read > MAX_FILES) {
      result.partial = true;
      break;
    }
    const own = (await extractSymbols(path, content)).filter((s) => s.name === name);
    for (const s of own) result.definitions.push({ ...place(contents, path, s.startLine, 1), endLine: s.endLine });
    content.split("\n").forEach((l, i) => {
      if (!l.includes(name) || own.some((s) => s.startLine === i + 1)) return;
      const m = word.exec(l.replace(/\/\/.*$/, ""));
      if (!m) return;
      if (result.possibleUses.length < MAX_PLACES) result.possibleUses.push(place(contents, path, i + 1, m.index + 1));
      else result.partial = true;
    });
  }
  return result.definitions.length > 0 ? result : null;
}
