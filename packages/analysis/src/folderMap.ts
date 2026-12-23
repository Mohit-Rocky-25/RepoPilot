import type { SourceImports } from "@repopilot/core";

export interface FolderMapItem {
  path: string;
  name: string;
  kind: "folder" | "file";
  files: number;
  /** Files outside this box that import something in it. */
  usedBy: number;
  /** Files outside this box that it imports. */
  uses: number;
  band: "top" | "middle" | "base" | "alone";
}

export interface FolderMap {
  folder: string;
  items: FolderMapItem[];
  links: { from: string; to: string; count: number }[];
  hidden: { path: string; name: string; kind: "folder" | "file" }[];
}

const MAX_ITEMS = 24;

/** The folder worth opening first: go down while one folder holds most of the source files. */
export function startFolder(imports: SourceImports): string {
  let folder = "";
  for (;;) {
    const prefix = folder ? `${folder}/` : "";
    const inside = imports.files.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
    const counts = new Map<string, number>();
    for (const f of inside) if (f.includes("/")) counts.set(f.split("/")[0], (counts.get(f.split("/")[0]) ?? 0) + 1);
    const [name, count] = Array.from(counts).sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    if (count < inside.length * 0.75 || count < 3) return folder;
    folder = prefix + name;
  }
}

/** One level of the source tree, with imports added up per box. */
export function buildFolderMap(imports: SourceImports, open = ""): FolderMap {
  const childOf = (path: string, folder: string) => {
    const prefix = folder ? `${folder}/` : "";
    if (!path.startsWith(prefix)) return undefined;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf("/");
    return slash === -1 ? { path, folder: false } : { path: prefix + rest.slice(0, slash), folder: true };
  };

  let folder = open;
  for (;;) {
    const children = new Map<string, boolean>();
    for (const f of imports.files) {
      const child = childOf(f, folder);
      if (child) children.set(child.path, child.folder);
    }
    const [only] = children;
    if (children.size !== 1 || !only[1]) break;
    folder = only[0];
  }

  const boxOf = imports.files.map((f) => childOf(f, folder));
  const boxes = new Map<string, { folder: boolean; files: number; usedBy: Set<number>; uses: Set<number> }>();
  for (const child of boxOf) {
    if (!child) continue;
    const box = boxes.get(child.path) ?? { folder: child.folder, files: 0, usedBy: new Set(), uses: new Set() };
    box.files++;
    boxes.set(child.path, box);
  }

  const counts = new Map<string, number>();
  for (const [source, target] of imports.edges) {
    const from = boxOf[source]?.path;
    const to = boxOf[target]?.path;
    if (from === to) continue;
    if (from) boxes.get(from)!.uses.add(target);
    if (to) boxes.get(to)!.usedBy.add(source);
    if (from && to) counts.set(`${from}\0${to}`, (counts.get(`${from}\0${to}`) ?? 0) + 1);
  }

  const all: FolderMapItem[] = Array.from(boxes, ([path, box]) => {
    const usedBy = box.usedBy.size;
    const uses = box.uses.size;
    const share = usedBy / Math.max(1, usedBy + uses);
    const band = usedBy + uses === 0 ? "alone" : share >= 0.7 ? "base" : share <= 0.3 ? "top" : "middle";
    return { path, name: path.split("/").pop()!, kind: box.folder ? "folder" : "file", files: box.files, usedBy, uses, band };
  });
  all.sort((a, b) => b.usedBy + b.uses - (a.usedBy + a.uses) || b.files - a.files || a.path.localeCompare(b.path));

  const items = all.slice(0, MAX_ITEMS);
  const shown = new Set(items.map((i) => i.path));
  return {
    folder,
    items,
    links: Array.from(counts, ([key, count]) => {
      const [from, to] = key.split("\0");
      return { from, to, count };
    })
      .filter((l) => shown.has(l.from) && shown.has(l.to))
      .sort((a, b) => b.count - a.count),
    hidden: all.slice(MAX_ITEMS).map(({ path, name, kind }) => ({ path, name, kind }))
  };
}
