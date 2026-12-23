import type {
  RepositoryFile,
  ArchitectureSummary,
  ArchitectureGraph,
  ArchitectureGraphNode,
  ArchitectureGraphEdge
} from "@repopilot/core";
import { resolveImports } from "./importResolver";

const WORKSPACE_MANIFEST_NAMES = new Set([
  "pnpm-workspace.yaml",
  "lerna.json",
  "turbo.json",
  "nx.json",
  "go.work"
]);

function parseCargoToml(
  content: string,
  frameworks: Set<string>,
  addDep: (name: string, version?: string, isDev?: boolean) => void
): void {
  const lines = content.split(/\r?\n/);
  let section = "";

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;

    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim().toLowerCase();
      if (section === "workspace") {
        frameworks.add("Cargo Workspace");
      }
      continue;
    }

    const isProdDeps =
      section === "dependencies" ||
      section === "workspace.dependencies" ||
      (section.endsWith(".dependencies") && !section.endsWith(".dev-dependencies"));
    const isDevDeps = section === "dev-dependencies" || section.endsWith(".dev-dependencies");
    const isBuildDeps = section === "build-dependencies";

    if (!isProdDeps && !isDevDeps && !isBuildDeps) continue;

    const kvMatch = line.match(/^([a-zA-Z0-9_-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;
    const depName = kvMatch[1];
    const rhs = kvMatch[2].trim();

    let version: string | undefined;
    const strVer = rhs.match(/^["']([^"']+)["']/);
    if (strVer) {
      version = strVer[1];
    } else {
      const objVer = rhs.match(/version\s*=\s*["']([^"']+)["']/);
      if (objVer) version = objVer[1];
    }

    addDep(depName, version, isDevDeps || isBuildDeps);

    const lowerName = depName.toLowerCase();
    if (lowerName === "actix-web" || lowerName === "actix") frameworks.add("Actix");
    if (lowerName === "axum") frameworks.add("Axum");
    if (lowerName === "tokio") frameworks.add("Tokio");
    if (lowerName === "rocket") frameworks.add("Rocket");
    if (lowerName === "warp") frameworks.add("Warp");
    if (lowerName === "tonic") frameworks.add("Tonic (gRPC)");
    if (lowerName === "serde") frameworks.add("Serde");
    if (lowerName === "sqlx") frameworks.add("SQLx");
    if (lowerName === "diesel") frameworks.add("Diesel");
    if (lowerName === "tauri") frameworks.add("Tauri");
    if (lowerName === "bevy") frameworks.add("Bevy");
  }
}

function parsePyprojectToml(
  content: string,
  frameworks: Set<string>,
  addDep: (name: string, version?: string, isDev?: boolean) => void
): void {
  const lines = content.split(/\r?\n/);
  let section = "";
  let inPep621DepsArray = false;

  const detectPythonFramework = (name: string) => {
    const lower = name.toLowerCase();
    if (lower === "fastapi") frameworks.add("FastAPI");
    if (lower === "django") frameworks.add("Django");
    if (lower === "flask") frameworks.add("Flask");
    if (lower === "torch" || lower === "pytorch") frameworks.add("PyTorch");
    if (lower === "tensorflow") frameworks.add("TensorFlow");
    if (lower === "sqlalchemy") frameworks.add("SQLAlchemy");
    if (lower === "pydantic") frameworks.add("Pydantic");
    if (lower === "celery") frameworks.add("Celery");
    if (lower === "pytest") frameworks.add("Pytest");
    if (lower === "streamlit") frameworks.add("Streamlit");
    if (lower === "langchain") frameworks.add("LangChain");
  };

  const extractQuotedDeps = (line: string, isDev: boolean) => {
    const quoted = line.match(/["']([^"']+)["']/g) || [];
    for (const item of quoted) {
      const clean = item.slice(1, -1).trim();
      const m = clean.match(/^([a-zA-Z0-9_.-]+)(?:\[[^\]]+\])?\s*([<>=!~].*)?$/);
      if (m) {
        addDep(m[1], m[2]?.trim(), isDev);
        detectPythonFramework(m[1]);
      }
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;

    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim().toLowerCase();
      inPep621DepsArray = false;
      continue;
    }

    if (section === "project" || section === "project.optional-dependencies") {
      const isOptional = section === "project.optional-dependencies";
      if (line.includes("[") && (isOptional || line.startsWith("dependencies"))) {
        inPep621DepsArray = !line.includes("]");
        extractQuotedDeps(line, isOptional);
        continue;
      }
      if (inPep621DepsArray) {
        if (line.includes("]")) inPep621DepsArray = false;
        extractQuotedDeps(line, isOptional);
        continue;
      }
    }

    const isPoetryProd = section === "tool.poetry.dependencies";
    const isPoetryDev =
      section === "tool.poetry.dev-dependencies" ||
      (section.startsWith("tool.poetry.group.") && section.endsWith(".dependencies"));

    if (!isPoetryProd && !isPoetryDev) continue;

    const kvMatch = line.match(/^([a-zA-Z0-9_.-]+)\s*=\s*(.+)$/);
    if (!kvMatch) continue;
    const depName = kvMatch[1];
    if (depName.toLowerCase() === "python") continue;
    const rhs = kvMatch[2].trim();
    const strVer = rhs.match(/^["']([^"']+)["']/);
    const objVer = rhs.match(/version\s*=\s*["']([^"']+)["']/);
    addDep(depName, strVer?.[1] || objVer?.[1], isPoetryDev);
    detectPythonFramework(depName);
  }
}

function parseGoMod(
  content: string,
  frameworks: Set<string>,
  addDep: (name: string, version?: string, isDev?: boolean) => void
): void {
  const lines = content.split(/\r?\n/);
  let inRequireBlock = false;

  const detectGoFramework = (modPath: string) => {
    const lower = modPath.toLowerCase();
    if (lower.includes("gin-gonic/gin")) frameworks.add("Gin");
    if (lower.includes("labstack/echo")) frameworks.add("Echo");
    if (lower.includes("gofiber/fiber")) frameworks.add("Fiber");
    if (lower.includes("go-chi/chi")) frameworks.add("Chi");
    if (lower.includes("gorilla/mux")) frameworks.add("Gorilla Mux");
    if (lower.includes("google.golang.org/grpc")) frameworks.add("gRPC");
    if (lower.includes("gorm.io/gorm")) frameworks.add("GORM");
    if (lower.includes("spf13/cobra")) frameworks.add("Cobra");
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, "").trim();
    if (!line) continue;

    if (inRequireBlock) {
      if (line === ")") {
        inRequireBlock = false;
        continue;
      }
      const m = line.match(/^(\S+)\s+(\S+)/);
      if (m) {
        addDep(m[1], m[2], false);
        detectGoFramework(m[1]);
      }
      continue;
    }

    if (line.startsWith("require (")) {
      inRequireBlock = true;
      continue;
    }

    const single = line.match(/^require\s+(\S+)\s+(\S+)/);
    if (single) {
      addDep(single[1], single[2], false);
      detectGoFramework(single[1]);
    }
  }
}

function parsePackageJson(
  content: string,
  frameworks: Set<string>,
  addDep: (name: string, version?: string, isDev?: boolean) => void
): boolean {
  try {
    const pkg = JSON.parse(content);
    const deps = pkg.dependencies || {};
    const devDeps = pkg.devDependencies || {};

    const allDepKeys = Object.keys(deps).concat(Object.keys(devDeps));

    if (pkg.workspaces) frameworks.add("Monorepo Workspace");
    if (allDepKeys.includes("react")) frameworks.add("React");
    if (allDepKeys.includes("next")) frameworks.add("Next.js");
    if (allDepKeys.includes("vue")) frameworks.add("Vue");
    if (allDepKeys.includes("svelte")) frameworks.add("Svelte");
    if (allDepKeys.includes("express")) frameworks.add("Express");
    if (allDepKeys.includes("fastify")) frameworks.add("Fastify");
    if (allDepKeys.includes("hono")) frameworks.add("Hono");
    if (allDepKeys.includes("@nestjs/core")) frameworks.add("NestJS");
    if (allDepKeys.includes("tailwindcss")) frameworks.add("Tailwind CSS");
    if (allDepKeys.includes("vitest")) frameworks.add("Vitest");
    if (allDepKeys.includes("jest")) frameworks.add("Jest");
    if (allDepKeys.includes("@angular/core")) frameworks.add("Angular");
    if (allDepKeys.includes("prisma") || allDepKeys.includes("@prisma/client")) frameworks.add("Prisma");
    if (allDepKeys.includes("drizzle-orm")) frameworks.add("Drizzle");
    if (allDepKeys.includes("zustand")) frameworks.add("Zustand");
    if (allDepKeys.includes("redux") || allDepKeys.includes("@reduxjs/toolkit")) frameworks.add("Redux");

    for (const [dep, ver] of Object.entries(deps)) {
      addDep(dep, String(ver), false);
    }
    for (const [dep, ver] of Object.entries(devDeps)) {
      addDep(dep, String(ver), true);
    }
    return true;
  } catch {
    return false;
  }
}

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|cs|rb|php|swift|scala|c|cc|cpp|h|hpp|vue|svelte)$/i;

function isTestPath(path: string): boolean {
  return (
    /(^|\/)(tests?|__tests__|specs?|e2e|testdata|fixtures?)\//i.test(path) ||
    /(_test\.(go|py)|\.(test|spec)\.[a-z0-9]+)$/i.test(path) ||
    /(^|\/)(test_[^/]+|conftest)\.py$/i.test(path)
  );
}

function isSupportPath(path: string): boolean {
  return isTestPath(path) || /(^|\/)(examples?|demos?|benchmarks?|docs?|scripts)\//i.test(path);
}

/** Go libraries have no main file; the convention is <module>.go at the module root. */
function goPackageFile(file: RepositoryFile, files: RepositoryFile[]): boolean {
  const mod = files.find((f) => f.path === "go.mod")?.content?.match(/^module\s+(\S+)/m)?.[1];
  const name = mod?.replace(/\/v\d+$/, "").split("/").pop();
  return Boolean(name) && file.path === `${name}.go`;
}

const SUPPORTING_LANGUAGES = new Set(["Markdown", "HTML", "CSS", "JSON", "YAML", "TOML", "Dockerfile", "Makefile"]);

export class ArchitectureAnalyzer {
  static analyze(
    files: RepositoryFile[],
    manifestContent?: string,
    extraManifests?: Record<string, string>
  ): ArchitectureSummary {
    const frameworks = new Set<string>();
    const entryPoints: string[] = [];
    const manifestFiles: string[] = [];
    const dependencies: { name: string; version?: string; isDev?: boolean }[] = [];
    const seenDeps = new Map<string, number>();

    const addDep = (name: string, version?: string, isDev?: boolean) => {
      const key = name.toLowerCase();
      const existingIdx = seenDeps.get(key);
      if (existingIdx !== undefined) {
        if (!isDev && dependencies[existingIdx].isDev) {
          dependencies[existingIdx] = { name, version, isDev: false };
        }
        return;
      }
      seenDeps.set(key, dependencies.length);
      dependencies.push({ name, version, isDev });
    };

    const parseManifestText = (fileNameOrPath: string, content: string) => {
      const base = fileNameOrPath.split("/").pop()?.toLowerCase() || "";
      if (base === "package.json") {
        parsePackageJson(content, frameworks, addDep);
        return;
      }
      if (base === "cargo.toml") {
        parseCargoToml(content, frameworks, addDep);
        return;
      }
      if (base === "pyproject.toml") {
        parsePyprojectToml(content, frameworks, addDep);
        return;
      }
      if (base === "go.mod") {
        parseGoMod(content, frameworks, addDep);
        return;
      }
      if (WORKSPACE_MANIFEST_NAMES.has(base)) {
        frameworks.add("Monorepo Workspace");
        return;
      }

      const lower = content.toLowerCase();
      if (base === "requirements.txt") {
        for (const rawLine of content.split(/\r?\n/)) {
          const line = rawLine.replace(/#.*$/, "").trim();
          if (!line || line.startsWith("-")) continue;
          const m = line.match(/^([a-zA-Z0-9_.-]+)(?:\[[^\]]+\])?\s*([<>=!~].*)?$/);
          if (m) addDep(m[1], m[2]?.trim(), false);
        }
      }
      if (lower.includes("flask")) frameworks.add("Flask");
      if (lower.includes("django")) frameworks.add("Django");
      if (lower.includes("fastapi")) frameworks.add("FastAPI");
      if (lower.includes("gin-gonic")) frameworks.add("Gin");
      if (lower.includes("actix")) frameworks.add("Actix");
      if (
        lower.includes("spring-boot") ||
        lower.includes("org.springframework.boot") ||
        lower.includes("spring-framework") ||
        lower.includes("org.springframework")
      ) {
        frameworks.add("Spring Boot");
        frameworks.add("Spring");
      }
    };

    // Tally languages
    const langCounts = new Map<string, number>();
    for (const f of files) {
      if (f.language) {
        langCounts.set(f.language, (langCounts.get(f.language) || 0) + 1);
      }
    }

    // Docs, templates and settings often outnumber the code, so they count only when there is no code.
    const byCount = [...langCounts.entries()]
      .filter(([language]) => language !== "Plain Text")
      .sort((a, b) => b[1] - a[1]);
    const topLang = (byCount.find(([language]) => !SUPPORTING_LANGUAGES.has(language)) ?? byCount[0])?.[0] ?? "Unknown";

    // Identify entry points using comprehensive structural patterns
    const ENTRY_PATTERNS = [
      /^(?:src\/|app\/|pages\/|lib\/|cmd\/[^/]+\/|backend\/|api\/)?(?:index|main|app|server|cli|page|layout|run|manage)\.(?:ts|tsx|js|jsx|mjs|py|go|rs|rb|php|java)$/i,
      /^(?:src\/)?(?:App|Server|Main)\.(?:tsx|jsx|ts|js|java)$/,
      /^(?:.*\/)?[A-Z][a-zA-Z0-9]*Application\.(?:java|kt)$/,
      /^(?:src\/)?(?:lib|main)\.rs$/i,
      /^(?:cmd\/main\.go|main\.go|app\.py|wsgi\.py|asgi\.py|index\.html)$/i
    ];

    for (const file of files) {
      if (ENTRY_PATTERNS.some((pat) => pat.test(file.path))) {
        entryPoints.push(file.path);
      }

      // Check config / manifest files (including workspace & polyglot manifests)
      const baseName = file.path.split("/").pop()?.toLowerCase();
      if (
        baseName === "package.json" ||
        baseName === "tsconfig.json" ||
        baseName === "requirements.txt" ||
        baseName === "pyproject.toml" ||
        baseName === "cargo.toml" ||
        baseName === "go.mod" ||
        baseName === "dockerfile" ||
        baseName === "docker-compose.yml" ||
        baseName === "vite.config.ts" ||
        baseName === "next.config.mjs" ||
        baseName === "next.config.js" ||
        baseName === "pom.xml" ||
        baseName === "build.gradle" ||
        baseName === "build.gradle.kts" ||
        (baseName ? WORKSPACE_MANIFEST_NAMES.has(baseName) : false)
      ) {
        manifestFiles.push(file.path);
        if (baseName && WORKSPACE_MANIFEST_NAMES.has(baseName)) {
          frameworks.add("Monorepo Workspace");
        }
        if (file.content && !extraManifests?.[file.path]) {
          parseManifestText(file.path, file.content);
        }
      }

      // Detect Spring Boot annotations and main() entry points in file content
      if (file.content) {
        if (file.content.includes("@SpringBootApplication")) {
          frameworks.add("Spring Boot");
          frameworks.add("Spring");
          if (!entryPoints.includes(file.path)) {
            entryPoints.push(file.path);
          }
        } else if (
          file.path.endsWith(".java") &&
          (file.content.includes("public static void main") || file.content.includes("static void main("))
        ) {
          if (!entryPoints.includes(file.path)) {
            entryPoints.push(file.path);
          }
        }

        if (baseName === "pom.xml" || baseName === "build.gradle" || baseName === "build.gradle.kts") {
          if (
            file.content.includes("spring-boot") ||
            file.content.includes("org.springframework.boot") ||
            file.content.includes("spring-framework") ||
            file.content.includes("org.springframework")
          ) {
            frameworks.add("Spring Boot");
            frameworks.add("Spring");
          }
        }
      }
    }

    // Fallback: If no conventional entry point was detected, pick root source files
    if (entryPoints.length === 0) {
      // Package entry (src/pkg/__init__.py, lib.rs, src/x/index.ts) beats an arbitrary root file
      const packageEntry = files
        .filter((f) => /(^|\/)(__init__\.py|index\.[jt]sx?|lib\.rs|main\.(go|rs|py))$/.test(f.path) && !isSupportPath(f.path))
        .sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path))[0];
      const repoNameEntry = files.find((f) => goPackageFile(f, files));
      const declaredMain = (files.find((f) => f.path === "package.json")?.content ?? manifestContent)
        ?.match(/"main"\s*:\s*"(?:\.\/)?([^"]+)"/)?.[1];
      const manifestEntry = files.find((f) => f.path === declaredMain);
      const rootSourceFiles = [manifestEntry, packageEntry, repoNameEntry].filter((f): f is RepositoryFile => Boolean(f)).concat(files.filter(
        (f) => !f.path.includes("/") && CODE_FILE.test(f.path) && !isSupportPath(f.path)
      ));
      if (rootSourceFiles.length > 0) {
        entryPoints.push(rootSourceFiles[0].path);
      } else {
        const srcFiles = files.filter(
          (f) => f.path.startsWith("src/") && f.path.split("/").length === 2 && f.language
        );
        if (srcFiles.length > 0) {
          entryPoints.push(srcFiles[0].path);
        }
      }
    }

    // Inspect explicit primary manifestContent (package.json, Cargo.toml, pyproject.toml, go.mod, requirements.txt, etc.)
    if (manifestContent) {
      if (!parsePackageJson(manifestContent, frameworks, addDep)) {
        const trimmed = manifestContent.trim();
        if (/\[\s*(?:package|workspace|dependencies|dev-dependencies)\s*\]/i.test(trimmed)) {
          parseCargoToml(manifestContent, frameworks, addDep);
        }
        if (/\[\s*(?:project|tool\.poetry|build-system)\s*\]/i.test(trimmed)) {
          parsePyprojectToml(manifestContent, frameworks, addDep);
        }
        if (/^module\s+\S+/m.test(trimmed) || /^require\s*[\s(]/m.test(trimmed)) {
          parseGoMod(manifestContent, frameworks, addDep);
        }
        parseManifestText("manifest", manifestContent);
      }
    }

    // Inspect any additional workspace or polyglot manifests supplied by the caller
    if (extraManifests) {
      for (const [mPath, mContent] of Object.entries(extraManifests)) {
        if (mContent) parseManifestText(mPath, mContent);
      }
    }

    // Infer modules from directory hierarchy
    const dirMap = new Map<string, number>();
    for (const f of files) {
      const parts = f.path.split("/");
      if (parts.length > 1) {
        const topDir =
          (parts[0] === "src" || parts[0] === "packages") && parts.length > 2
            ? `${parts[0]}/${parts[1]}`
            : parts[0];
        dirMap.set(topDir, (dirMap.get(topDir) || 0) + 1);
      }
    }

    const keyModules = Array.from(dirMap.entries())
      .filter(([dir]) => !dir.startsWith(".") && !dir.startsWith("node_modules"))
      .map(([dir, count]) => ({
        directory: dir,
        description: getModuleDescription(dir),
        fileCount: count
      }))
      .sort((a, b) => b.fileCount - a.fileCount);

    return {
      primaryLanguage: topLang,
      detectedFrameworks: Array.from(frameworks),
      entryPoints,
      manifestFiles,
      keyModules,
      dependencies: dependencies.slice(0, 50)
    };
  }

  static generateGraph(files: RepositoryFile[], repoName: string): ArchitectureGraph {
    const nodes: ArchitectureGraphNode[] = [];
    const edges: ArchitectureGraphEdge[] = [];
    const nodeMap = new Set<string>();

    const rootId = "node-root";
    nodes.push({
      id: rootId,
      name: repoName || "Repository Root",
      path: "",
      type: "root",
      depth: 0,
      x: 0,
      y: 0,
      z: 0
    });
    nodeMap.add(rootId);

    const classifyType = (path: string): ArchitectureGraphNode["type"] => {
      const p = path.toLowerCase();
      if (
        p.endsWith("index.ts") ||
        p.endsWith("index.js") ||
        p.endsWith("main.ts") ||
        p.endsWith("main.py") ||
        p.endsWith("app/page.tsx") ||
        p.endsWith("main.go") ||
        p.endsWith("main.rs") ||
        p.endsWith("lib.rs")
      ) {
        return "entry";
      }
      if (p.includes("/api/") || p.includes("/routes/") || p.endsWith("route.ts")) {
        return "route";
      }
      if (p.includes("/components/") || p.endsWith("button.tsx") || p.endsWith("card.tsx") || p.endsWith("modal.tsx")) {
        return "component";
      }
      if (isTestPath(p)) {
        return "test";
      }
      const baseName = p.split("/").pop() || p;
      if (
        p.endsWith("package.json") ||
        p.endsWith("tsconfig.json") ||
        p.endsWith("tailwind.config.ts") ||
        p.endsWith(".env.example") ||
        p.endsWith("dockerfile") ||
        p.endsWith("cargo.toml") ||
        p.endsWith("pyproject.toml") ||
        p.endsWith("go.mod") ||
        p.endsWith("pom.xml") ||
        p.endsWith("build.gradle") ||
        p.endsWith("build.gradle.kts") ||
        WORKSPACE_MANIFEST_NAMES.has(baseName)
      ) {
        return "config";
      }
      return "source";
    };

    const dirCounts = new Map<string, number>();
    for (const f of files) {
      const parts = f.path.split("/");
      if (parts.length > 1) {
        const d1 = parts[0];
        dirCounts.set(d1, (dirCounts.get(d1) || 0) + 1);
        if (parts.length > 2 && (d1 === "src" || d1 === "packages" || d1 === "app")) {
          const d2 = `${d1}/${parts[1]}`;
          dirCounts.set(d2, (dirCounts.get(d2) || 0) + 1);
        }
      }
    }

    const keyDirs = Array.from(dirCounts.entries())
      .filter(([d]) => !d.startsWith("."))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 16)
      .map(([d]) => d);

    const dirNodeMap = new Map<string, string>();

    keyDirs.forEach((dir, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(keyDirs.length, 1);
      const radius = 180 + (idx % 2 === 0 ? 30 : -20);
      const dirId = `dir-${dir.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      const depth = dir.split("/").length;

      const node: ArchitectureGraphNode = {
        id: dirId,
        name: dir,
        path: dir,
        type: "dir",
        depth,
        x: Math.round(Math.cos(angle) * radius),
        y: Math.round(Math.sin(angle) * radius),
        z: Math.round((idx % 3 - 1) * 35)
      };

      nodes.push(node);
      nodeMap.add(dirId);
      dirNodeMap.set(dir, dirId);

      const parentDir = dir.includes("/") ? dir.split("/")[0] : null;
      const parentId = parentDir && dirNodeMap.has(parentDir) ? dirNodeMap.get(parentDir)! : rootId;

      edges.push({
        source: parentId,
        target: dirId,
        type: "contains"
      });
    });

    const importEdges = resolveImports(files);
    const importedBy = new Map<string, number>();
    for (const { source, target } of importEdges) {
      if (!isSupportPath(source)) importedBy.set(target, (importedBy.get(target) ?? 0) + 1);
    }

    const scoredFiles = files
      .filter((f) => !f.path.startsWith(".") && !f.path.includes("node_modules/"))
      .map((f) => {
        const type = classifyType(f.path);
        let score = 0;
        if (type === "entry") score = 100;
        else if (type === "config") score = 80;
        else if (type === "route") score = 70;
        else if (type === "component") score = 60;
        else if (type === "test") score = 5;
        else score = CODE_FILE.test(f.path) ? 50 : 2;
        // Files the rest of the code depends on belong on the map; tests and examples come last
        score += Math.min(40, (importedBy.get(f.path) ?? 0) * 8);
        if (isSupportPath(f.path)) score = Math.min(score, 6);
        return { file: f, type, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 80);

    const deepestFirst = Array.from(dirNodeMap).sort((a, b) => b[0].length - a[0].length);
    scoredFiles.forEach(({ file, type }, idx) => {
      const fileId = `file-${file.path.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      if (nodeMap.has(fileId)) return;

      const parts = file.path.split("/");
      const fileName = parts.pop() || file.path;

      let parentNodeId = rootId;
      let parentX = 0;
      let parentY = 0;
      let parentZ = 0;

      for (const [dir, dId] of deepestFirst) {
        if (file.path.startsWith(dir + "/")) {
          parentNodeId = dId;
          const pNode = nodes.find((n) => n.id === dId);
          if (pNode) {
            parentX = pNode.x || 0;
            parentY = pNode.y || 0;
            parentZ = pNode.z || 0;
          }
          break;
        }
      }

      const localAngle = (2 * Math.PI * idx) / 8 + (idx * 0.4);
      const localRadius = parentNodeId === rootId ? 90 + (idx % 4) * 25 : 55 + (idx % 3) * 20;

      let zOffset = (idx % 5 - 2) * 25;
      if (type === "entry") zOffset = 55;
      if (type === "config") zOffset = -45;

      const node: ArchitectureGraphNode = {
        id: fileId,
        name: fileName,
        path: file.path,
        type,
        language: file.language,
        size: file.size,
        depth: parts.length + 1,
        x: Math.round(parentX + Math.cos(localAngle) * localRadius),
        y: Math.round(parentY + Math.sin(localAngle) * localRadius),
        z: Math.round(parentZ + zOffset)
      };

      nodes.push(node);
      nodeMap.add(fileId);

      edges.push({
        source: parentNodeId,
        target: fileId,
        type: type === "entry" ? "entry" : "contains"
      });
    });

    // Real dependency edges from import statements, limited to files shown on the map
    const filePathToId = new Map<string, string>();
    nodes.forEach((n) => {
      if (n.path) filePathToId.set(n.path, n.id);
    });
    for (const { source, target } of importEdges) {
      const sourceId = filePathToId.get(source);
      const targetId = filePathToId.get(target);
      if (sourceId && targetId && !edges.some((e) => e.source === sourceId && e.target === targetId)) {
        edges.push({ source: sourceId, target: targetId, type: "dependency" });
      }
    }

    const sourceFiles = files.map((f) => f.path).filter((p) => CODE_FILE.test(p) && !isSupportPath(p));
    const position = new Map(sourceFiles.map((p, i) => [p, i]));
    const sourceEdges = importEdges
      .map(({ source, target }) => [position.get(source), position.get(target)])
      .filter((e): e is [number, number] => e[0] !== undefined && e[1] !== undefined);

    return { nodes, edges, imports: { files: sourceFiles, edges: sourceEdges } };
  }
}

function getModuleDescription(dir: string): string {
  const lower = dir.toLowerCase();
  if (lower.includes("feature")) return "Domain Feature Modules & Workflows";
  if (lower.includes("suite")) return "Integrated Feature Suites";
  if (lower.includes("component")) return "UI Presentational & Interactive Components";
  if (lower.includes("hook")) return "Custom State & Lifecycle Hooks";
  if (lower.includes("api") || lower.includes("route")) return "Server API Endpoints & Route Handlers";
  if (lower.includes("controller") || lower.includes("handler")) return "Request Controllers & Handlers";
  if (lower.includes("service")) return "Business Logic & Service Layer";
  if (lower.includes("model") || lower.includes("entity") || lower.includes("schema") || lower.includes("db") || lower.includes("prisma")) return "Data Models, Schema & Persistence";
  if (lower.includes("ai") || lower.includes("llm") || lower.includes("prompt")) return "AI Models & Intelligence Engine";
  if (lower.includes("store") || lower.includes("state") || lower.includes("redux") || lower.includes("zustand")) return "Global State Management & Stores";
  if (lower.includes("lib") || lower.includes("util")) return "Shared Helper Functions & Utilities";
  if (lower.includes("test") || lower.includes("spec") || lower.includes("__tests__")) return "Automated Test Suites & Fixtures";
  if (lower.includes("doc")) return "Documentation & Guides";
  if (lower.includes("style") || lower.includes("theme")) return "Design System, CSS & Theme Tokens";
  if (lower.includes("package")) return "Modular Packages & Domain Libraries";
  if (lower.includes("core") || lower.includes("engine")) return "Core Domain Logic & Execution Engine";
  if (lower.includes("middleware")) return "Request Interceptors & Security Middleware";
  if (lower.includes("type") || lower.includes("interface")) return "TypeScript Types & Interface Contracts";
  if (lower.includes("config")) return "Build Tooling & Environment Configuration";
  if (lower.includes("script")) return "Automation Scripts & Tooling";
  if (lower.includes("asset") || lower.includes("public")) return "Static Assets & Media";
  return "Modular Subsystem";
}
