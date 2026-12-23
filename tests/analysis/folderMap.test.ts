import { describe, expect, it } from "vitest";
import { ArchitectureAnalyzer, buildFolderMap, startFolder } from "@repopilot/analysis";
import type { RepositoryFile } from "@repopilot/core";

const file = (path: string, content = ""): RepositoryFile => ({
  path,
  type: "blob",
  sha: "0000000",
  size: content.length,
  isBinary: false,
  content
});

// app -> views -> db (3 files) ; cli -> app
const files = [
  "src/web/app.py",
  "src/web/cli.py",
  "src/web/views/home.py",
  "src/web/views/cart.py",
  "src/web/db/models.py",
  "src/web/db/query.py"
];
const at = (p: string) => files.indexOf(p);
const imports = {
  files,
  edges: [
    [at("src/web/cli.py"), at("src/web/app.py")],
    [at("src/web/app.py"), at("src/web/views/home.py")],
    [at("src/web/app.py"), at("src/web/db/models.py")],
    [at("src/web/views/home.py"), at("src/web/db/models.py")],
    [at("src/web/views/cart.py"), at("src/web/db/models.py")],
    [at("src/web/views/cart.py"), at("src/web/db/query.py")],
    [at("src/web/db/query.py"), at("src/web/db/models.py")]
  ] as [number, number][]
};

describe("buildFolderMap", () => {
  it("skips folders that only wrap one other folder", () => {
    expect(buildFolderMap(imports).folder).toBe("src/web");
  });

  it("shows folders and files one level down, with file and import counts", () => {
    const { items } = buildFolderMap(imports);
    expect(items.map((i) => i.path).sort()).toEqual(["src/web/app.py", "src/web/cli.py", "src/web/db", "src/web/views"]);
    expect(items.find((i) => i.path === "src/web/db")).toMatchObject({ kind: "folder", files: 2, usedBy: 3, uses: 0 });
  });

  it("adds up imports between two boxes and leaves out imports inside a box", () => {
    const { links } = buildFolderMap(imports);
    expect(links).toContainEqual({ from: "src/web/views", to: "src/web/db", count: 3 });
    expect(links.some((l) => l.from === l.to)).toBe(false);
  });

  it("puts starting points in the first band and shared foundations in the last", () => {
    const band = (p: string) => buildFolderMap(imports).items.find((i) => i.path === p)!.band;
    expect(band("src/web/cli.py")).toBe("top");
    expect(band("src/web/app.py")).toBe("middle");
    expect(band("src/web/db")).toBe("base");
  });

  it("opens a folder and counts imports that come from outside it", () => {
    const { items } = buildFolderMap(imports, "src/web/db");
    expect(items.map((i) => i.name).sort()).toEqual(["models.py", "query.py"]);
    expect(items.find((i) => i.name === "models.py")).toMatchObject({ kind: "file", usedBy: 4 });
  });

  it("keeps the busiest boxes when a folder is crowded and reports the rest", () => {
    const many = Array.from({ length: 60 }, (_, i) => `lib/f${i}.js`);
    const map = buildFolderMap({ files: many, edges: many.slice(1).map((_, i) => [i + 1, 59] as [number, number]) });
    expect(map.items).toHaveLength(24);
    expect(map.items.map((i) => i.path)).toContain("lib/f59.js");
    expect(map.hidden).toHaveLength(36);
  });
});

describe("startFolder", () => {
  const lib = Array.from({ length: 8 }, (_, i) => `lib/${i < 4 ? "core" : "http"}/f${i}.js`);

  it("starts inside the folder that holds most of the code", () => {
    expect(startFolder({ files: ["webpack.config.js", "index.js", ...lib], edges: [] })).toBe("lib");
  });

  it("starts at the top when the code is spread out", () => {
    expect(startFolder({ files: ["a/1.js", "a/2.js", "b/1.js", "b/2.js"], edges: [] })).toBe("");
  });
});

describe("ArchitectureAnalyzer.generateGraph", () => {
  const graph = ArchitectureAnalyzer.generateGraph(
    [
      file("src/flask/app.py", "from .helpers import x\n"),
      file("src/flask/helpers.py", "x = 1\n"),
      file("tests/test_app.py", "from flask.app import y\n"),
      file("README.md", "# hi")
    ],
    "pallets/flask"
  );

  it("returns every source import for the folder map, without tests", () => {
    expect(graph.imports).toEqual({ files: ["src/flask/app.py", "src/flask/helpers.py"], edges: [[0, 1]] });
  });

  it("hangs a file under its deepest folder", () => {
    const parent = graph.edges.find((e) => e.type !== "dependency" && e.target.includes("helpers"))!.source;
    expect(graph.nodes.find((n) => n.id === parent)?.path).toBe("src/flask");
  });
});
