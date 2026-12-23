import type { RepositoryFile } from "@repopilot/core";

const JS_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const JS_IMPORT = /(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|require\s*\(\s*|import\s*\(\s*)['"](\.{1,2}(?:\/[^'"]*)?)['"]/g;
const PY_FROM = /^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n#]+)/gm;
const PY_IMPORT = /^[ \t]*import[ \t]+([\w., \t]+)/gm;
const RUST_MOD = /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/gm;
const RUST_USE = /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+(crate|super|self|[a-z_]\w*)((?:::\w+)*)/gm;

function join(dir: string, relative: string): string {
  const out = dir ? dir.split("/") : [];
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

/** Resolves in-repository imports for JS/TS, Python, Go and Rust. External packages are ignored. */
export function resolveImports(files: RepositoryFile[]): { source: string; target: string }[] {
  const paths = new Set(files.map((f) => f.path));
  const first = (candidates: string[]) => candidates.find((c) => paths.has(c));

  const pythonRoots = new Set<string>([""]);
  for (const p of paths) {
    if (!p.endsWith("/__init__.py")) continue;
    let pkg = dirOf(p);
    while (pkg && paths.has(`${dirOf(pkg) ? dirOf(pkg) + "/" : ""}__init__.py`)) pkg = dirOf(pkg);
    pythonRoots.add(dirOf(pkg));
  }
  const python = (base: string) => first([`${base}.py`, `${base}/__init__.py`]);

  const goModules = files
    .filter((f) => /(^|\/)go\.mod$/.test(f.path) && f.content)
    .map((f) => ({ dir: dirOf(f.path), name: f.content!.match(/^module\s+(\S+)/m)?.[1] ?? "" }))
    .filter((m) => m.name)
    .sort((a, b) => b.name.length - a.name.length);
  const goPackages = new Map<string, { path: string; content: string }[]>();
  const rustCrates = new Map<string, string>();
  for (const f of files) {
    if (f.path.endsWith(".go") && !f.path.endsWith("_test.go") && f.content) {
      const list = goPackages.get(dirOf(f.path)) ?? [];
      list.push({ path: f.path, content: f.content });
      goPackages.set(dirOf(f.path), list);
    }
    if (/(^|\/)Cargo\.toml$/.test(f.path) && f.content) {
      const name = f.content.match(/\[package\][^[]*?^name\s*=\s*"([^"]+)"/m)?.[1];
      if (name) rustCrates.set(name.replace(/-/g, "_"), join(dirOf(f.path), "src"));
    }
  }
  const goDeclarations = new Map<string, Map<string, string>>();
  for (const [dir, list] of goPackages) {
    const names = new Map<string, string>();
    for (const { path, content } of list) {
      for (const m of content.matchAll(/^(?:func|type|var|const)\s+([A-Za-z_]\w*)/gm)) names.set(m[1], path);
    }
    goDeclarations.set(dir, names);
  }

  const edges = new Map<string, { source: string; target: string }>();
  const add = (source: string, target?: string) => {
    if (target && target !== source) edges.set(`${source}\0${target}`, { source, target });
  };

  for (const { path, content } of files) {
    if (!content) continue;
    const dir = dirOf(path);

    if (JS_EXT.test(path)) {
      for (const m of content.matchAll(JS_IMPORT)) {
        const base = join(dir, m[1]);
        const bare = base.replace(/\.(js|jsx|mjs|cjs)$/, "");
        const exts = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "d.ts"];
        add(path, first([base, ...exts.map((e) => `${bare}.${e}`), ...exts.map((e) => `${base}/index.${e}`)]));
      }
    } else if (path.endsWith(".py")) {
      for (const m of content.matchAll(PY_FROM)) {
        const [, dots, module, names] = m;
        const bases = dots
          ? [join(dir, "../".repeat(dots.length - 1) + module.replace(/\./g, "/"))]
          : Array.from(pythonRoots, (root) => join(root, module.replace(/\./g, "/")));
        for (const base of bases) {
          let submodule = false;
          for (const raw of names.replace(/[()]/g, "").replace(/#[^\n]*/g, "").split(",")) {
            const name = raw.trim().split(/\s+/)[0];
            const target = name ? python(base ? `${base}/${name}` : name) : undefined;
            if (target) submodule = true;
            add(path, target);
          }
          if (!submodule) add(path, python(base));
        }
      }
      for (const m of content.matchAll(PY_IMPORT)) {
        for (const raw of m[1].split(",")) {
          const module = raw.trim().split(/\s+/)[0];
          if (module) for (const root of pythonRoots) add(path, python(join(root, module.replace(/\./g, "/"))));
        }
      }
    } else if (path.endsWith(".go")) {
      for (const m of content.matchAll(/^\s*(?:import\s+)?(?:[\w.]+\s+)?"([^"\s]+)"\s*$/gm)) {
        const mod = goModules.find((g) => m[1] === g.name || m[1].startsWith(g.name + "/"));
        if (!mod) continue;
        const pkgDir = join(mod.dir, m[1].slice(mod.name.length));
        const alias = m[1].split("/").pop()!;
        for (const [name, file] of goDeclarations.get(pkgDir) ?? []) {
          if (new RegExp(`\\b${alias.replace(/\W/g, "")}\\.${name}\\b`).test(content)) add(path, file);
        }
      }
      // Files in one Go package share a namespace without importing each other.
      const words = new Set(content.match(/[A-Za-z_]\w*/g) ?? []);
      for (const [name, file] of goDeclarations.get(dir) ?? []) if (words.has(name)) add(path, file);
    } else if (path.endsWith(".rs")) {
      const stem = path.split("/").pop()!.replace(/\.rs$/, "");
      const moduleDir = /^(mod|lib|main)$/.test(stem) ? dir : join(dir, stem);
      const crateRoot = path.includes("src/") ? path.slice(0, path.lastIndexOf("src/") + 3) : dir;
      const rust = (base: string) => first([`${base}.rs`, `${base}/mod.rs`]);
      for (const m of content.matchAll(RUST_MOD)) add(path, rust(join(moduleDir, m[1])));
      for (const m of content.matchAll(RUST_USE)) {
        const segments = m[2].split("::").filter(Boolean);
        const external = rustCrates.get(m[1]);
        const root =
          m[1] === "crate" ? crateRoot : m[1] === "super" ? dirOf(moduleDir) : m[1] === "self" ? moduleDir : external;
        if (root === undefined) continue;
        let target: string | undefined;
        for (let n = segments.length; n > 0 && !target; n--) target = rust(join(root, segments.slice(0, n).join("/")));
        add(path, target ?? (external ? first([`${external}/lib.rs`]) : undefined));
      }
    }
  }
  return Array.from(edges.values());
}
