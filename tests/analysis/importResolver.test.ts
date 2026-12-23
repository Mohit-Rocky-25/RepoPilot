import { describe, it, expect } from "vitest";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import type { RepositoryFile } from "@repopilot/core";
import { resolveImports } from "../../packages/analysis/src/importResolver";

const file = (path: string, content = "", language = "Python"): RepositoryFile =>
  ({ path, content, language, type: "blob", size: content.length, sha: "0000000", isBinary: false }) as RepositoryFile;
const pairs = (files: RepositoryFile[]) => resolveImports(files).map((e) => `${e.source}>${e.target}`).sort();

describe("resolveImports", () => {
  it("resolves relative and absolute Python imports in a src layout", () => {
    expect(
      pairs([
        file("src/pkg/__init__.py", "from .app import App"),
        file("src/pkg/app.py", "import os\nfrom . import helpers\nfrom pkg.core.base import (\n  Base,\n)"),
        file("src/pkg/helpers.py"),
        file("src/pkg/core/__init__.py"),
        file("src/pkg/core/base.py", "from ..helpers import x")
      ])
    ).toEqual([
      "src/pkg/__init__.py>src/pkg/app.py",
      "src/pkg/app.py>src/pkg/core/base.py",
      "src/pkg/app.py>src/pkg/helpers.py",
      "src/pkg/core/base.py>src/pkg/helpers.py"
    ]);
  });

  it("resolves Go module imports to the file that declares the used symbol", () => {
    expect(
      pairs([
        file("go.mod", "module github.com/acme/app\n"),
        file("main.go", 'package main\nimport (\n\t"fmt"\n\t"github.com/acme/app/store"\n)\nfunc main() { fmt.Println(store.Open()) }'),
        file("store/open.go", "package store\nfunc Open() int { return 1 }"),
        file("store/close.go", "package store\nfunc Close() {}")
      ])
    ).toEqual(["main.go>store/open.go"]);
  });

  it("resolves Rust mod and use declarations", () => {
    expect(
      pairs([
        file("src/main.rs", "mod walk;\nuse crate::filter::size::SizeFilter;"),
        file("src/walk.rs"),
        file("src/filter/mod.rs", "pub mod size;"),
        file("src/filter/size.rs")
      ])
    ).toEqual(["src/filter/mod.rs>src/filter/size.rs", "src/main.rs>src/filter/size.rs", "src/main.rs>src/walk.rs"]);
  });

  it("resolves TypeScript imports written with a .js extension and ignores packages", () => {
    expect(
      pairs([file("src/a.ts", 'import React from "react";\nexport { b } from "./b.js";'), file("src/b.ts")])
    ).toEqual(["src/a.ts>src/b.ts"]);
  });
});

describe("architecture map priorities", () => {
  it("keeps package source on the map when tests would fill it, and never picks a document as entry", () => {
    const files = [
      file("CHANGES.rst", "", "reStructuredText"),
      file("LICENSE", "", "Plain Text"),
      ...Array.from({ length: 120 }, (_, i) => file(`tests/test_${i}.py`)),
      file("src/pkg/__init__.py", "from .app import App"),
      file("src/pkg/app.py")
    ];
    const graph = ArchitectureAnalyzer.generateGraph(files, "acme/pkg");
    expect(graph.nodes.map((n) => n.path)).toEqual(expect.arrayContaining(["src/pkg/__init__.py", "src/pkg/app.py"]));
    expect(graph.edges.some((e) => e.type === "dependency")).toBe(true);
    expect(ArchitectureAnalyzer.analyze(files).entryPoints).toEqual(["src/pkg/__init__.py"]);
  });
});
