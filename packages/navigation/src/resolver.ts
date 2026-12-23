import { withSyntaxTree } from "@repopilot/indexer";
import { readGo } from "./go";
import { readJavaScript } from "./javascript";
import type { Binding, Expr, FileModel, Node, Occurrence } from "./model";
import { readPython } from "./python";

export type Target = { filePath: string; binding: Binding };

type Entity =
  | { kind: "module"; file?: string; dir?: string }
  | { kind: "class" | "instance"; file: string; id: number }
  | { kind: "object"; file: string; name: string }
  | { kind: "function"; file: string; binding: Binding }
  | { kind: "external"; from?: string };

/** What an import leads to: a named thing, a whole module, or something outside the repository. */
type Import = { targets: Target[] } | { module: Extract<Entity, { kind: "module" }> } | { external: string } | undefined;

export type Resolution =
  /** `all` also holds the other assignments of the same variable. */
  | { state: "certain"; targets: Target[]; all: Target[] }
  | { state: "module"; file: string }
  | { state: "external"; from?: string; importedAt?: Binding }
  | { state: "unknown" };

export interface Definition {
  name: string;
  line: number;
  endLine: number;
}

export type Family = "js" | "python" | "go";

const JS_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
export function familyOf(path: string): Family | undefined {
  if (JS_FILE.test(path)) return "js";
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".go")) return "go";
  return undefined;
}

const MAX_DEPTH = 12;
const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

function join(dir: string, relative: string): string {
  const out = dir ? dir.split("/") : [];
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

/** Reads files when they are first needed and works out what names in them refer to. */
export class Resolver {
  private models = new Map<string, Promise<FileModel | undefined>>();
  private ready = new Map<string, FileModel>();
  private missing = new Set<string>();
  private pythonRoots?: string[];
  private goModules?: { dir: string; name: string }[];
  private goDirs?: Map<string, string[]>;
  private jsPaths?: { dir: string; pattern: string; targets: string[] }[];
  private packages?: { dir: string; name: string }[];

  constructor(private contents: Map<string, string>) {}

  load(path: string): Promise<FileModel | undefined> {
    const existing = this.models.get(path);
    if (existing) return existing;
    const content = this.contents.get(path);
    const family = familyOf(path);
    const pending =
      content === undefined || !family
        ? Promise.resolve(undefined)
        : withSyntaxTree(path, content, (root: Node) =>
            family === "js" ? readJavaScript(path, root) : family === "python" ? readPython(path, root) : readGo(path, root)
          ).then((model) => {
            if (model) this.ready.set(path, model);
            return model;
          });
    this.models.set(path, pending);
    return pending;
  }

  /**
   * Resolving is synchronous and simple to follow; when it needs a file that has not been
   * read yet it notes the file, and the whole step is repeated once the file is there.
   */
  private async settle<T>(step: () => T): Promise<T> {
    for (;;) {
      this.missing.clear();
      const result = step();
      if (this.missing.size === 0) return result;
      await Promise.all(Array.from(this.missing, (path) => this.load(path)));
    }
  }

  private model(path: string): FileModel | undefined {
    const model = this.ready.get(path);
    if (!model && !this.models.has(path) && this.contents.has(path)) this.missing.add(path);
    return model;
  }

  /** Every file this one takes something from. */
  async importsOf(path: string): Promise<{ target: string; name?: string; passesOn: boolean }[]> {
    const model = await this.load(path);
    if (!model) return [];
    return this.settle(() => {
      const found: { target: string; name?: string; passesOn: boolean }[] = [];
      const isPackageIndex = path.endsWith("__init__.py");
      const take = (spec: string, imported: string, passesOn: boolean) => {
        const module = this.findModule(path, spec);
        const name = imported.startsWith("*") || imported === "default" ? undefined : imported;
        if (module?.file) found.push({ target: module.file, name, passesOn });
        const next = this.follow(path, spec, imported);
        if (!next || "external" in next) return;
        if ("module" in next) {
          if (next.module.file) found.push({ target: next.module.file, passesOn });
        } else for (const t of next.targets) found.push({ target: t.filePath, name, passesOn });
      };
      for (const scope of model.scopes) {
        for (const list of scope.names.values()) {
          for (const b of list) if (b.kind === "import" && b.from) take(b.from.spec, b.from.imported, isPackageIndex);
        }
      }
      for (const { from } of model.exports.values()) if (from) take(from.spec, from.imported, true);
      for (const spec of model.starExports) take(spec, "*", model.language === "js" || isPackageIndex);
      // `models.User` after `import models`
      for (const o of model.occurrences) {
        if (o.role !== "member" || o.object?.t !== "id") continue;
        if (this.lookup(model, o.scope, o.object.name)?.[0].kind !== "import") continue;
        const r = this.resolveNow(path, o);
        if (r.state === "certain") for (const t of r.targets) found.push({ target: t.filePath, name: o.name, passesOn: isPackageIndex });
        else if (r.state === "module") found.push({ target: r.file, passesOn: isPackageIndex });
      }
      return found;
    });
  }

  async definitions(path: string): Promise<Definition[]> {
    const model = await this.load(path);
    if (!model) return [];
    const found: Definition[] = [];
    const add = (map: Map<string, Binding[]>, all = false) => {
      for (const [name, list] of map) {
        if (!/^[\w$]+$/.test(name)) continue;
        for (const b of list) {
          if (all || b.kind === "function" || b.kind === "class" || (b.kind === "variable" && model.exports.has(name))) {
            found.push({ name, line: b.line, endLine: b.endLine });
          }
        }
      }
    };
    add(model.scopes[0].names);
    for (const c of model.classes) add(c.members, true);
    for (const o of model.objects.values()) add(o, true);
    return found;
  }

  resolve(path: string, occurrence: Occurrence): Promise<Resolution> {
    return this.settle(() => this.resolveNow(path, occurrence));
  }

  private resolveNow(path: string, o: Occurrence): Resolution {
    const model = this.model(path);
    if (!model) return { state: "unknown" };

    const own = this.declaredAt(model, o);
    if (own?.same) return this.certain(this.original({ filePath: path, binding: own }));
    if (own && own.kind !== "import") {
      const siblings = own.kind === "member" ? [own] : model.scopes[own.scope].names.get(own.name) ?? [own];
      const all = siblings.map((binding) => ({ filePath: path, binding }));
      return own.kind === "function" ? this.certain(all) : { state: "certain", targets: [{ filePath: path, binding: own }], all };
    }
    if (own) return this.fromImport(this.follow(path, own.from!.spec, own.from!.imported), own);
    if (o.from) return this.fromImport(this.follow(path, o.from.spec, o.from.imported));

    if (o.role === "plain") {
      const found = this.lookup(model, o.scope, o.name, o.index);
      if (found) {
        if (found[0].kind === "import") return this.fromImport(this.follow(path, found[0].from!.spec, found[0].from!.imported), found[0]);
        return this.certain(found.map((binding) => ({ filePath: path, binding })), o);
      }
      const wider = this.beyondFile(model, o.name);
      return wider ?? { state: "external" };
    }
    if (o.role === "member") {
      const entity = this.evaluate(model, o.scope, o.classId, o.object, 0);
      if (!entity) return { state: "unknown" };
      if (entity.kind === "external") return { state: "external", from: entity.from };
      const targets = this.member(entity, o.name, 0);
      if (targets === "external") return { state: "external" };
      if (targets && "module" in targets) return targets.module.file ? { state: "module", file: targets.module.file } : { state: "unknown" };
      if (targets && targets.targets.length > 0) return this.certain(targets.targets);
      // `map[Key]T{key: …}` and plain variables used as composite literal keys
      if (model.language === "go" && o.object?.t === "instance") {
        const found = this.lookup(model, o.scope, o.name);
        if (found) return this.certain(found.map((binding) => ({ filePath: path, binding })));
      }
    }
    return { state: "unknown" };
  }

  /** From `{ total }` to the `total` it repeats. */
  private original(target: Target): Target[] {
    const model = this.model(target.filePath);
    const found = target.binding.same && model && this.lookup(model, target.binding.scope, target.binding.name);
    if (!found) return [target];
    if (found[0].kind !== "import") return found.map((binding) => ({ filePath: target.filePath, binding }));
    const next = this.follow(target.filePath, found[0].from!.spec, found[0].from!.imported);
    return next && "targets" in next ? next.targets : [target];
  }

  private certain(all: Target[], use?: Occurrence): Resolution {
    // Overloads and conditional definitions are all shown
    const declared = all.filter((t) => t.binding.kind === "function" || t.binding.kind === "class");
    if (declared.length > 0) return { state: "certain", targets: declared, all };
    // For a variable that is assigned again, the last assignment above the use
    const above = use && all.filter((t) => t.binding.since <= use.index);
    return { state: "certain", targets: above?.length ? above.slice(-1) : all.slice(0, 1), all };
  }

  private fromImport(found: Import, importedAt?: Binding): Resolution {
    if (!found) return { state: "unknown" };
    if ("external" in found) return { state: "external", from: found.external, importedAt };
    if ("module" in found) return found.module.file ? { state: "module", file: found.module.file } : { state: "unknown" };
    return this.certain(found.targets);
  }

  private declared = new WeakMap<FileModel, Map<number, Binding>>();
  declaredAt(model: FileModel, o: Pick<Occurrence, "index">): Binding | undefined {
    let map = this.declared.get(model);
    if (!map) {
      map = new Map();
      const add = (names: Map<string, Binding[]>) => {
        for (const list of names.values()) for (const b of list) if (!map!.has(b.index)) map!.set(b.index, b);
      };
      model.classes.forEach((c) => add(c.members));
      model.objects.forEach(add);
      model.scopes.forEach((s) => add(s.names));
      this.declared.set(model, map);
    }
    return map.get(o.index);
  }

  /** Finds a name in the scopes around it, by each language's own rules. */
  private lookup(model: FileModel, scope: number, name: string, before = Infinity): Binding[] | undefined {
    for (let s = scope; s !== -1; s = model.scopes[s].parent) {
      const current = model.scopes[s];
      // Python functions cannot see the names of the class around them
      if (model.language === "python" && current.kind === "class" && s !== scope) continue;
      let found = current.names.get(name);
      // A Python class body runs from top to bottom: a method further down is not defined yet
      if (model.language === "python" && current.kind === "class") found = found?.filter((b) => b.index < before);
      if (found?.length) return found;
    }
    return undefined;
  }

  /** Names that need no import: the rest of a Go package, and `from x import *`. */
  private beyondFile(model: FileModel, name: string): Resolution | undefined {
    if (model.language === "go") {
      const targets = this.goPackage(dirOf(model.path), name, model.goPackage);
      if (targets.length > 0) return this.certain(targets);
      for (const spec of model.starExports) {
        const found = this.follow(model.path, spec, name);
        if (found && "targets" in found) return this.certain(found.targets);
      }
      return undefined;
    }
    if (model.language === "python") {
      for (const spec of [...model.starExports].reverse()) {
        const found = this.follow(model.path, spec, name);
        if (found && !("external" in found)) return this.fromImport(found);
      }
    }
    return undefined;
  }

  // ---------------------------------------------------------------- modules

  private follow(path: string, spec: string, imported: string, depth = 0): Import {
    if (depth > MAX_DEPTH) return undefined;
    const target = this.findModule(path, spec);
    if (!target) return { external: spec };
    if (imported === "*") return { module: target };
    if (imported === "*cjs") return this.commonJs(target.file!) ?? { module: target };
    return this.exportOf(target, imported, depth + 1);
  }

  private exportOf(module: { file?: string; dir?: string }, name: string, depth: number): Import {
    if (depth > MAX_DEPTH) return undefined;
    if (module.dir !== undefined && !module.file) {
      if (this.goFiles(module.dir).length > 0) {
        const targets = this.goPackage(module.dir, name);
        return targets.length > 0 ? { targets } : undefined;
      }
      return this.pythonChild(module.dir, name);
    }
    const file = module.file!;
    const model = this.model(file);
    if (!model) return undefined;

    if (model.language === "python") {
      const found = model.scopes[0].names.get(name);
      if (found) {
        const [first] = found;
        const next = first.kind === "import" ? this.follow(file, first.from!.spec, first.from!.imported, depth + 1) : undefined;
        if (next && !("external" in next)) return next;
        // `try: from ._version import v` with `except ImportError: v = "unknown"`
        const here = found.filter((f) => f.kind !== "import");
        if (here.length > 0) return { targets: here.map((binding) => ({ filePath: file, binding })) };
        if (next) return next;
      }
      if (file.endsWith("__init__.py")) {
        const child = this.pythonChild(dirOf(file), name);
        if (child) return child;
      }
      for (const spec of model.starExports) {
        const next = this.follow(file, spec, name, depth + 1);
        if (next && !("external" in next)) return next;
      }
      return undefined;
    }

    const entry = model.exports.get(name);
    if (entry?.from) return this.follow(file, entry.from.spec, entry.from.imported, depth + 1);
    if (entry?.local) {
      const found = model.scopes[0].names.get(entry.local);
      if (found?.[0].kind === "import") return this.follow(file, found[0].from!.spec, found[0].from!.imported, depth + 1);
      if (found) return { targets: found.map((binding) => ({ filePath: file, binding })) };
    }
    const assigned = model.objects.get("module.exports")?.get(name);
    if (assigned) return { targets: this.original({ filePath: file, binding: assigned[0] }) };
    if (name === "default") {
      const cjs = this.commonJs(file);
      if (cjs) return cjs;
    }
    for (const spec of model.starExports) {
      const next = this.follow(file, spec, name, depth + 1);
      if (next && !("external" in next)) return next;
    }
    if (model.commonJs) {
      const entity = this.evaluate(model, 0, -1, model.commonJs, depth + 1);
      const found = entity && this.member(entity, name, depth + 1);
      if (found && found !== "external") return found;
    }
    return undefined;
  }

  /** The value of `module.exports = …`. */
  private commonJs(file: string): Import {
    const model = this.model(file);
    if (model?.commonJs?.t !== "id") return undefined;
    const found = model.scopes[0].names.get(model.commonJs.name);
    if (!found) return undefined;
    if (found[0].kind === "import") return this.follow(file, found[0].from!.spec, found[0].from!.imported, 1);
    return { targets: found.map((binding) => ({ filePath: file, binding })) };
  }

  private findModule(from: string, spec: string): Extract<Entity, { kind: "module" }> | undefined {
    const family = familyOf(from);
    if (family === "js") {
      const file = this.jsModule(from, spec);
      return file ? { kind: "module", file } : undefined;
    }
    if (family === "python") return this.pythonModule(from, spec);
    const dir = this.goPackageDir(spec);
    return dir !== undefined ? { kind: "module", dir } : undefined;
  }

  private jsFile(base: string): string | undefined {
    const exts = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "d.ts"];
    const bare = base.replace(/\.(js|jsx|mjs|cjs)$/, "");
    return [
      ...(JS_FILE.test(base) ? [base] : []),
      ...exts.map((e) => `${bare}.${e}`),
      ...exts.map((e) => `${base}.${e}`),
      ...exts.map((e) => (base ? `${base}/index.${e}` : `index.${e}`))
    ].find((p) => this.contents.has(p));
  }

  private jsModule(from: string, spec: string): string | undefined {
    if (/^\.{1,2}(\/|$)/.test(spec)) return this.jsFile(join(dirOf(from), spec));
    for (const { dir, pattern, targets } of this.pathAliases()) {
      if (dir && !from.startsWith(`${dir}/`)) continue;
      const star = pattern.indexOf("*");
      const matches = star === -1 ? spec === pattern : spec.startsWith(pattern.slice(0, star)) && spec.endsWith(pattern.slice(star + 1));
      if (!matches) continue;
      const middle = star === -1 ? "" : spec.slice(star, spec.length - (pattern.length - star - 1));
      for (const t of targets) {
        const file = this.jsFile(join(dir, t.replace("*", middle)));
        if (file) return file;
      }
    }
    // Another package of the same repository
    const own = this.workspacePackages().find((p) => spec === p.name || spec.startsWith(`${p.name}/`));
    if (!own) return undefined;
    const rest = spec.slice(own.name.length + 1);
    return (rest ? [`src/${rest}`, rest] : ["src/index", "src", "", "lib/index"])
      .map((p) => this.jsFile(join(own.dir, p)))
      .find(Boolean);
  }

  private json(path: string): any {
    try {
      const text = this.contents.get(path)!;
      return JSON.parse(
        text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? "").replace(/,(\s*[}\]])/g, "$1")
      );
    } catch {
      return undefined;
    }
  }

  private pathAliases() {
    if (!this.jsPaths) {
      this.jsPaths = [];
      for (const path of this.contents.keys()) {
        if (!/(^|\/)(ts|js)config[\w.-]*\.json$/.test(path)) continue;
        const options = this.json(path)?.compilerOptions;
        for (const [pattern, targets] of Object.entries(options?.paths ?? {})) {
          if (!Array.isArray(targets)) continue;
          const base = typeof options.baseUrl === "string" ? options.baseUrl : ".";
          this.jsPaths.push({ dir: dirOf(path), pattern, targets: targets.map((t) => `${base}/${t}`) });
        }
      }
      this.jsPaths.sort((a, b) => b.dir.length - a.dir.length || b.pattern.length - a.pattern.length);
    }
    return this.jsPaths;
  }

  private workspacePackages() {
    this.packages ??= Array.from(this.contents.keys())
      .filter((p) => /(^|\/)package\.json$/.test(p))
      .map((p) => ({ dir: dirOf(p), name: String(this.json(p)?.name ?? "") }))
      .filter((p) => p.name)
      .sort((a, b) => b.name.length - a.name.length);
    return this.packages;
  }

  private pythonModule(from: string, spec: string): Extract<Entity, { kind: "module" }> | undefined {
    const dots = spec.match(/^\.*/)![0].length;
    const rest = spec.slice(dots).replace(/\./g, "/");
    const bases = dots
      ? [join(dirOf(from), "../".repeat(dots - 1) + rest)]
      : this.roots().map((root) => join(root, rest));
    // A script can import the file next to it; a module inside a package cannot
    if (!dots && !this.contents.has(join(dirOf(from), "__init__.py"))) bases.push(join(dirOf(from), rest));
    for (const base of bases) {
      const file = this.pythonFile(base);
      if (file) return { kind: "module", file };
    }
    if (!rest && !dots) return undefined;
    // A folder without __init__.py is still importable
    const dir = bases.find((base) => base && this.hasDir(base));
    return dir ? { kind: "module", dir } : undefined;
  }

  private pythonFile = (base: string) =>
    [`${base}.py`, base ? `${base}/__init__.py` : "__init__.py"].find((p) => this.contents.has(p));

  private pythonChild(dir: string, name: string): Import {
    const base = join(dir, name);
    const file = this.pythonFile(base);
    if (file) return { module: { kind: "module", file } };
    return this.hasDir(base) ? { module: { kind: "module", dir: base } } : undefined;
  }

  private dirs?: Set<string>;
  private hasDir(dir: string): boolean {
    if (!this.dirs) {
      this.dirs = new Set();
      for (const p of this.contents.keys()) if (p.endsWith(".py")) for (let d = dirOf(p); d; d = dirOf(d)) this.dirs.add(d);
    }
    return this.dirs.has(dir);
  }

  private roots(): string[] {
    if (!this.pythonRoots) {
      const roots = new Set<string>([""]);
      for (const p of this.contents.keys()) {
        if (!p.endsWith("/__init__.py")) continue;
        let pkg = dirOf(p);
        while (dirOf(pkg) && this.contents.has(`${dirOf(pkg)}/__init__.py`)) pkg = dirOf(pkg);
        roots.add(dirOf(pkg));
      }
      // Shallow roots first: `src` before a copy bundled inside a test folder
      this.pythonRoots = Array.from(roots).sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length);
    }
    return this.pythonRoots;
  }

  private goFiles(dir: string): string[] {
    if (!this.goDirs) {
      this.goDirs = new Map();
      for (const p of this.contents.keys()) {
        if (p.endsWith(".go")) this.goDirs.set(dirOf(p), [...(this.goDirs.get(dirOf(p)) ?? []), p]);
      }
    }
    return this.goDirs.get(dir) ?? [];
  }

  private goPackageDir(spec: string): string | undefined {
    this.goModules ??= Array.from(this.contents)
      .filter(([p]) => /(^|\/)go\.mod$/.test(p))
      .map(([p, text]) => ({ dir: dirOf(p), name: text.match(/^module\s+(\S+)/m)?.[1] ?? "" }))
      .filter((m) => m.name)
      .sort((a, b) => b.name.length - a.name.length);
    for (const m of this.goModules) {
      if (spec !== m.name && !spec.startsWith(`${m.name}/`)) continue;
      const dir = join(m.dir, spec.slice(m.name.length));
      if (this.goFiles(dir).length > 0) return dir;
    }
    return undefined;
  }

  private goPackage(dir: string, name: string, packageName?: string): Target[] {
    const targets: Target[] = [];
    for (const file of this.goFiles(dir)) {
      if (packageName === undefined && file.endsWith("_test.go")) continue;
      // Reading every file of the package for each name would be slow; the name must at least be in it
      if (!this.contents.get(file)!.includes(name)) continue;
      const model = this.model(file);
      if (!model || (packageName !== undefined && model.goPackage !== packageName)) continue;
      for (const binding of model.scopes[0].names.get(name) ?? []) {
        if (binding.kind !== "import") targets.push({ filePath: file, binding });
      }
    }
    return targets;
  }

  // ---------------------------------------------------------------- values

  private evaluate(model: FileModel, scope: number, classId: number, e: Expr | undefined, depth: number): Entity | undefined {
    if (!e || depth > MAX_DEPTH) return undefined;
    const file = model.path;
    switch (e.t) {
      case "this":
        if (e.object) return { kind: "object", file, name: e.object };
        return classId >= 0 ? { kind: "instance", file, id: classId } : undefined;
      case "super": {
        if (classId < 0) return undefined;
        const base = model.classes[classId].bases[0];
        const entity = this.evaluate(model, model.classes[classId].scope, -1, base, depth + 1);
        return entity?.kind === "class" ? { ...entity, kind: "instance" } : entity;
      }
      case "id": {
        const found = this.lookup(model, scope, e.name);
        if (!found) {
          const wider = this.beyondFile(model, e.name);
          if (wider?.state === "certain") return this.entityOf(wider.targets, depth + 1);
          if (wider?.state === "module") return { kind: "module", file: wider.file };
          return { kind: "external" };
        }
        if (found[0].kind === "import") return this.importEntity(this.follow(file, found[0].from!.spec, found[0].from!.imported, depth + 1), depth);
        return this.entityOf(found.map((binding) => ({ filePath: file, binding })), depth + 1);
      }
      case "require":
        return this.importEntity(this.follow(file, e.spec, "*cjs", depth + 1), depth);
      case "member": {
        const object = this.evaluate(model, scope, classId, e.object, depth + 1);
        if (!object || object.kind === "external") return object;
        const found = this.member(object, e.name, depth + 1);
        return found === "external" ? { kind: "external" } : this.importEntity(found, depth);
      }
      case "instance": {
        const of = this.evaluate(model, scope, classId, e.of, depth + 1);
        if (of?.kind === "class") return { ...of, kind: "instance" };
        // `new Route()` where Route is an old-style constructor function
        if (of?.kind === "function") return { kind: "object", file: of.file, name: of.binding.name };
        return of;
      }
      case "result":
      case "call": {
        const call = e.t === "result" ? e.of : e;
        if (call.t !== "call") return undefined;
        const fn = this.evaluate(model, scope, classId, call.fn, depth + 1);
        if (fn?.kind === "class") return { ...fn, kind: "instance" };
        // A package's function can hand back an object of this repository, so nothing is claimed
        if (fn?.kind !== "function") return undefined;
        const returned = fn.binding.returns?.[e.t === "result" ? e.index : 0];
        const home = this.model(fn.file);
        const entity = home && this.evaluate(home, fn.binding.scope, fn.binding.ownerClass, returned, depth + 1);
        return entity?.kind === "class" ? { ...entity, kind: "instance" } : entity;
      }
    }
  }

  private importEntity(found: Import, depth: number): Entity | undefined {
    if (!found) return undefined;
    if ("external" in found) return { kind: "external", from: found.external };
    if ("module" in found) return found.module;
    return this.entityOf(found.targets, depth + 1);
  }

  private entityOf(targets: Target[], depth: number): Entity | undefined {
    if (depth > MAX_DEPTH) return undefined;
    // The declaration that says most: a class, then an annotated or assigned value
    const { filePath: file, binding } =
      targets.find((t) => t.binding.kind === "class") ?? targets.find((t) => t.binding.type || t.binding.init) ?? targets[0];
    const model = this.model(file);
    if (!model) return undefined;
    if (binding.kind === "class") return { kind: "class", file, id: binding.classId! };
    if (binding.type) {
      const type = this.evaluate(model, binding.scope, binding.ownerClass, binding.type, depth + 1);
      return type?.kind === "class" ? { ...type, kind: "instance" } : type;
    }
    if (binding.kind === "function" || binding.returns) return { kind: "function", file, binding };
    if (binding.init && !(binding.init.t === "id" && binding.init.name === binding.name)) {
      const value = this.evaluate(model, binding.scope, binding.ownerClass, binding.init, depth + 1);
      if (value) return value;
    }
    if (model.objects.has(binding.name) && binding.scope === 0) return { kind: "object", file, name: binding.name };
    return undefined;
  }

  private member(entity: Entity, name: string, depth: number): Exclude<Import, { external: string } | undefined> | "external" | undefined {
    if (depth > MAX_DEPTH) return undefined;
    switch (entity.kind) {
      case "module": {
        const found = this.exportOf(entity, name, depth + 1);
        return found && "external" in found ? "external" : found;
      }
      case "class":
      case "instance": {
        const model = this.model(entity.file);
        const own = model?.classes[entity.id];
        if (!model || !own) return undefined;
        const direct = own.members.get(name) ?? (own.scope === 0 ? this.addedMembers(model, own.name, name) : undefined);
        if (direct) return Array.isArray(direct) ? { targets: direct.map((binding) => ({ filePath: entity.file, binding })) } : direct;
        for (const base of own.bases) {
          const parent = this.evaluate(model, own.scope, -1, base, depth + 1);
          if (!parent || parent.kind === "external") continue;
          const found = this.member(parent, name, depth + 1);
          if (found) return found;
        }
        return undefined;
      }
      case "object": {
        const found = this.model(entity.file)?.objects.get(entity.name)?.get(name);
        return found && { targets: this.original({ filePath: entity.file, binding: found[0] }) };
      }
      case "function": {
        const found = this.model(entity.file)?.objects.get(entity.binding.name)?.get(name);
        return found && { targets: found.slice(0, 1).map((binding) => ({ filePath: entity.file, binding })) };
      }
      default:
        return undefined;
    }
  }

  /** Members written outside the class body; in Go that is every method, in any file of the package. */
  private addedMembers(model: FileModel, className: string, name: string): Binding[] | { targets: Target[] } | undefined {
    if (model.language !== "go") return model.objects.get(className)?.get(name);
    for (const file of this.goFiles(dirOf(model.path))) {
      if (!this.contents.get(file)!.includes(name)) continue;
      const found = this.model(file)?.objects.get(className)?.get(name);
      if (found) return { targets: found.map((binding) => ({ filePath: file, binding })) };
    }
    return undefined;
  }
}

const resolvers = new WeakMap<Map<string, string>, Resolver>();

/** One resolver per unpacked repository; it goes away together with the contents. */
export function resolverFor(contents: Map<string, string>): Resolver {
  let resolver = resolvers.get(contents);
  if (!resolver) resolvers.set(contents, (resolver = new Resolver(contents)));
  return resolver;
}
