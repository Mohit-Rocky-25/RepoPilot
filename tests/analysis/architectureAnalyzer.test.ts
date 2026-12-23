import { describe, it, expect } from "vitest";
import { ArchitectureAnalyzer } from "../../packages/analysis/src/architectureAnalyzer";
import type { RepositoryFile } from "@repopilot/core";

describe("Architecture Analyzer", () => {
  const mockFiles: RepositoryFile[] = [
    {
      path: "package.json",
      size: 500,
      type: "blob",
      sha: "sha0",
      isBinary: false
    },
    {
      path: "src/index.ts",
      size: 1000,
      type: "blob",
      sha: "sha1",
      language: "TypeScript",
      isBinary: false
    },
    {
      path: "src/components/Header.tsx",
      size: 800,
      type: "blob",
      sha: "sha2",
      language: "TypeScript",
      isBinary: false
    },
    {
      path: "tests/Header.test.ts",
      size: 400,
      type: "blob",
      sha: "sha3",
      language: "TypeScript",
      isBinary: false
    }
  ];

  const mockManifest = JSON.stringify({
    dependencies: {
      react: "^18.3.0",
      next: "^14.2.0"
    },
    devDependencies: {
      vitest: "^2.0.0"
    }
  });

  it("identifies frameworks, entry points, and primary languages", () => {
    const summary = ArchitectureAnalyzer.analyze(mockFiles, mockManifest);

    expect(summary.primaryLanguage).toBe("TypeScript");
    expect(summary.detectedFrameworks).toContain("React");
    expect(summary.detectedFrameworks).toContain("Next.js");
    expect(summary.entryPoints).toContain("src/index.ts");
    expect(summary.manifestFiles).toContain("package.json");

    expect(summary.dependencies.some((d) => d.name === "react" && !d.isDev)).toBe(true);
    expect(summary.dependencies.some((d) => d.name === "vitest" && d.isDev)).toBe(true);
  });

  it("classifies module directory roles accurately", () => {
    const summary = ArchitectureAnalyzer.analyze(mockFiles, mockManifest);
    const compMod = summary.keyModules.find((m) => m.directory === "src/components");
    expect(compMod).toBeDefined();
    expect(compMod?.description).toContain("Components");
  });

  it("generates deterministic 3D spatial graph with nodes and edges", () => {
    const graph = ArchitectureAnalyzer.generateGraph(mockFiles, "test/repo");
    expect(graph.nodes.length).toBeGreaterThanOrEqual(4);
    expect(graph.edges.length).toBeGreaterThan(0);

    const rootNode = graph.nodes.find((n) => n.id === "node-root");
    expect(rootNode).toBeDefined();
    expect(rootNode?.type).toBe("root");

    const entryNode = graph.nodes.find((n) => n.path === "src/index.ts");
    expect(entryNode).toBeDefined();
    expect(entryNode?.type).toBe("entry");

    const compNode = graph.nodes.find((n) => n.path === "src/components/Header.tsx");
    expect(compNode).toBeDefined();
    expect(compNode?.type).toBe("component");
  });

  it("extracts real dependency edges from import statements", () => {
    const filesWithImports: RepositoryFile[] = [
      {
        path: "src/index.ts",
        size: 500,
        type: "blob",
        sha: "sha1",
        language: "TypeScript",
        isBinary: false,
        content: `import { Header } from "./components/Header";\nconsole.log(Header);`
      },
      {
        path: "src/components/Header.tsx",
        size: 300,
        type: "blob",
        sha: "sha2",
        language: "TypeScript",
        isBinary: false,
        content: `export const Header = () => null;`
      }
    ];

    const graph = ArchitectureAnalyzer.generateGraph(filesWithImports, "test/repo");
    const depEdge = graph.edges.find((e) => e.type === "dependency");

    expect(depEdge).toBeDefined();
    const sourceNode = graph.nodes.find((n) => n.id === depEdge?.source);
    const targetNode = graph.nodes.find((n) => n.id === depEdge?.target);

    expect(sourceNode?.path).toBe("src/index.ts");
    expect(targetNode?.path).toBe("src/components/Header.tsx");
  });

  describe("primary language", () => {
    const files = (counts: Record<string, number>): RepositoryFile[] =>
      Object.entries(counts).flatMap(([language, count]) =>
        Array.from({ length: count }, (_, i) => ({
          path: `${language}/${i}`, size: 10, type: "blob" as const, sha: `${language}${i}`, language, isBinary: false
        }))
      );
    const primary = (counts: Record<string, number>) => ArchitectureAnalyzer.analyze(files(counts)).primaryLanguage;

    it("is the main programming language even when there are more docs, templates and settings", () => {
      expect(primary({ "Plain Text": 110, HTML: 30, YAML: 12, Python: 9 })).toBe("Python");
    });

    it("falls back to what the files are when there is no code", () => {
      expect(primary({ "Plain Text": 4, Markdown: 3 })).toBe("Markdown");
    });

    it("is never plain text", () => {
      expect(primary({ "Plain Text": 4 })).toBe("Unknown");
    });
  });
});
