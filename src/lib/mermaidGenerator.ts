import type { ArchitectureSummary, ArchitectureGraph } from "@repopilot/core";

export type MermaidDiagramType =
  | "system"
  | "hierarchy"
  | "components"
  | "dataflow"
  | "sequence"
  | "class"
  | "er"
  | "state";

export type DiagramOrientation = "TD" | "LR";
export type DiagramTheme = "light" | "dark";

/**
 * Deterministically generates GitHub-compatible, well-aligned Mermaid diagrams
 * across 8 structural and behavioral diagram types from ArchitectureSummary and ArchitectureGraph.
 */
export function generateMermaidDiagram(
  summary: ArchitectureSummary,
  graph?: ArchitectureGraph | null,
  type: MermaidDiagramType = "system",
  repoFullName: string = "repository",
  orientation?: DiagramOrientation,
  theme: DiagramTheme = "light"
): string {
  switch (type) {
    case "hierarchy":
      return generateHierarchyDiagram(summary, graph, repoFullName, orientation, theme);
    case "components":
      return generateComponentDiagram(summary, graph, repoFullName, orientation, theme);
    case "dataflow":
      return generateDataflowDiagram(summary, graph, repoFullName, orientation, theme);
    case "sequence":
      return generateSequenceDiagram(summary, repoFullName);
    case "class":
      return generateClassDiagram(summary, graph, repoFullName, orientation);
    case "er":
      return generateErDiagram(summary, repoFullName);
    case "state":
      return generateStateDiagram(summary, repoFullName);
    case "system":
    default:
      return generateSystemDiagram(summary, graph, repoFullName, orientation, theme);
  }
}

function sanitizeId(str: string): string {
  const cleaned = str.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "node_" + Math.random().toString(36).substring(2, 6);
}

/**
 * Clean ASCII/typographic labels for SVG <text> compatibility (no multi-byte emojis
 * that distort Mermaid bounding box widths or cause text truncation).
 */
function sanitizeLabel(str: string): string {
  if (!str) return "module";
  return str
    .replace(/["[\](){}<>#`]/g, " ")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeDiagramToken(str: string, fallback = "Module"): string {
  const cleaned = sanitizeLabel(str).replace(/[:;|\\]/g, " ").trim();
  return cleaned || fallback;
}

function truncateText(str: string, max = 38): string {
  const clean = sanitizeLabel(str);
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 3).trimEnd() + "...";
}

interface ThemePalette {
  entry: string;
  route: string;
  core: string;
  data: string;
  util: string;
  external: string;
  storage: string;
  highlight: string;
  subgraphs: {
    indigo: string;
    emerald: string;
    sky: string;
    rose: string;
    slate: string;
  };
  linkStroke: string;
}

function getThemePalette(theme: DiagramTheme): ThemePalette {
  if (theme === "dark") {
    return {
      entry: "fill:#1E1B4B,stroke:#818CF8,stroke-width:2px,color:#F8FAFC,font-weight:600",
      route: "fill:#082F49,stroke:#38BDF8,stroke-width:2px,color:#F8FAFC,font-weight:600",
      core: "fill:#064E3B,stroke:#34D399,stroke-width:2px,color:#F8FAFC,font-weight:600",
      data: "fill:#451A03,stroke:#FBBF24,stroke-width:2px,color:#F8FAFC,font-weight:600",
      util: "fill:#2E1065,stroke:#C084FC,stroke-width:2px,color:#F8FAFC,font-weight:600",
      external: "fill:#4C0519,stroke:#FB7185,stroke-width:2px,color:#F8FAFC,font-weight:600",
      storage: "fill:#18181B,stroke:#94A3B8,stroke-width:2px,color:#F8FAFC,font-weight:600",
      highlight: "fill:#312E81,stroke:#A5B4FC,stroke-width:2.5px,color:#FFFFFF,font-weight:700",
      subgraphs: {
        indigo: "fill:#0B0F19,stroke:#3730A3,stroke-width:1.5px,color:#C7D2FE",
        emerald: "fill:#051712,stroke:#047857,stroke-width:1.5px,color:#A7F3D0",
        sky: "fill:#091524,stroke:#0369A1,stroke-width:1.5px,color:#BAE6FD",
        rose: "fill:#1A0810,stroke:#9F1239,stroke-width:1.5px,color:#FECDD3",
        slate: "fill:#111318,stroke:#334155,stroke-width:1.5px,color:#E2E8F0"
      },
      linkStroke: "#64748B"
    };
  }

  return {
    entry: "fill:#EFF6FF,stroke:#1D4ED8,stroke-width:2px,color:#1E3A8A,font-weight:600",
    route: "fill:#F0F9FF,stroke:#0284C7,stroke-width:2px,color:#0C4A6E,font-weight:600",
    core: "fill:#ECFDF5,stroke:#059669,stroke-width:2px,color:#064E3B,font-weight:600",
    data: "fill:#FFFBEB,stroke:#D97706,stroke-width:2px,color:#78350F,font-weight:600",
    util: "fill:#F5F3FF,stroke:#7C3AED,stroke-width:2px,color:#4C1D95,font-weight:600",
    external: "fill:#FFF1F2,stroke:#E11D48,stroke-width:2px,color:#881337,font-weight:600",
    storage: "fill:#F8FAFC,stroke:#475569,stroke-width:2px,color:#0F172A,font-weight:600",
    highlight: "fill:#E0E7FF,stroke:#4338CA,stroke-width:2.5px,color:#312E81,font-weight:700",
    subgraphs: {
      indigo: "fill:#F8FAFC,stroke:#C7D2FE,stroke-width:1.5px,color:#1E3A8A",
      emerald: "fill:#F6FEF9,stroke:#A7F3D0,stroke-width:1.5px,color:#065F46",
      sky: "fill:#F5FAFF,stroke:#BAE6FD,stroke-width:1.5px,color:#075985",
      rose: "fill:#FFF8F9,stroke:#FECDD3,stroke-width:1.5px,color:#9F1239",
      slate: "fill:#F8FAFC,stroke:#CBD5E1,stroke-width:1.5px,color:#1E293B"
    },
    linkStroke: "#64748B"
  };
}

function getClassDefs(palette: ThemePalette): string[] {
  return [
    `  classDef entry ${palette.entry};`,
    `  classDef route ${palette.route};`,
    `  classDef core ${palette.core};`,
    `  classDef data ${palette.data};`,
    `  classDef util ${palette.util};`,
    `  classDef external ${palette.external};`,
    `  classDef storage ${palette.storage};`,
    `  classDef highlight ${palette.highlight};`
  ];
}

function resolveModuleClass(dir: string, idx: number): string {
  const lower = dir.toLowerCase();
  if (/routes|api|pages|app|controllers|handlers/.test(lower)) return "route";
  if (/lib|utils|helpers|tools|scripts/.test(lower)) return "util";
  if (/models|db|store|state|data|schemas/.test(lower)) return "data";
  return idx % 2 === 1 ? "route" : "core";
}

/**
 * Extract cross-module edges mapped onto summary.keyModules directories when ArchitectureGraph provides dependency edges.
 */
function extractModuleLinks(
  modules: ArchitectureSummary["keyModules"],
  graph?: ArchitectureGraph | null
): Array<{ sourceIdx: number; targetIdx: number }> {
  if (!graph || modules.length < 2) return [];
  const nodePathById = new Map<string, string>();
  for (const n of graph.nodes) {
    if (n.path) nodePathById.set(n.id, n.path);
  }

  const findModuleIndex = (filePath: string): number => {
    let bestIdx = -1;
    let bestLen = -1;
    for (let i = 0; i < modules.length; i++) {
      const dir = modules[i].directory.replace(/\/+$/, "");
      if (filePath === dir || filePath.startsWith(dir + "/")) {
        if (dir.length > bestLen) {
          bestLen = dir.length;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  };

  const pairs = new Map<string, { sourceIdx: number; targetIdx: number }>();
  for (const edge of graph.edges) {
    if (edge.type !== "dependency" && edge.type !== "entry") continue;
    const srcPath = nodePathById.get(edge.source);
    const tgtPath = nodePathById.get(edge.target);
    if (!srcPath || !tgtPath) continue;
    const srcIdx = findModuleIndex(srcPath);
    const tgtIdx = findModuleIndex(tgtPath);
    if (srcIdx >= 0 && tgtIdx >= 0 && srcIdx !== tgtIdx) {
      const key = `${srcIdx}->${tgtIdx}`;
      if (!pairs.has(key)) pairs.set(key, { sourceIdx: srcIdx, targetIdx: tgtIdx });
    }
  }
  return Array.from(pairs.values()).slice(0, 6);
}

/**
 * 1. System Architecture Diagram (flowchart TD / LR)
 */
function generateSystemDiagram(
  summary: ArchitectureSummary,
  graph?: ArchitectureGraph | null,
  repoFullName: string = "repository",
  orientation: DiagramOrientation = "TD",
  theme: DiagramTheme = "light"
): string {
  const dir = orientation === "LR" ? "LR" : "TD";
  const innerDir = dir === "TD" ? "LR" : "TB";
  const palette = getThemePalette(theme);
  const lines: string[] = [];

  lines.push(`flowchart ${dir}`);
  lines.push(`  %% System Architecture for ${sanitizeLabel(repoFullName)}`);
  lines.push(...getClassDefs(palette));
  lines.push("");

  // Subgraph 1: Entry Points
  const entryPoints =
    summary.entryPoints && summary.entryPoints.length > 0
      ? summary.entryPoints.slice(0, 4)
      : [summary.primaryLanguage ? `main.${summary.primaryLanguage.toLowerCase().slice(0, 2)}` : "index.ts"];

  lines.push('  subgraph EntryPoints["Entry Points & Boot Targets"]');
  lines.push(`    direction ${innerDir}`);
  entryPoints.forEach((ep) => {
    const id = "ep_" + sanitizeId(ep);
    lines.push(`    ${id}(["Entry<br/>${truncateText(ep, 24)}"]):::entry`);
  });
  lines.push("  end");
  lines.push(`  style EntryPoints ${palette.subgraphs.indigo};`);
  lines.push("");

  // Subgraph 2: Core Modules (capped at 5 so horizontal rank fits cleanly inside viewport)
  const modules =
    summary.keyModules && summary.keyModules.length > 0
      ? summary.keyModules.slice(0, 5)
      : [{ directory: "src", description: "Application Source", fileCount: 1 }];

  lines.push('  subgraph CoreModules["Core Modules & Subsystems"]');
  lines.push(`    direction ${innerDir}`);
  const modIds: string[] = [];
  modules.forEach((mod, idx) => {
    const id = "mod_" + sanitizeId(mod.directory);
    modIds.push(id);
    const cls = resolveModuleClass(mod.directory, idx);
    const role = truncateText(mod.description || "Module", 20);
    lines.push(`    ${id}["${truncateText(mod.directory, 22)}/<br/>${mod.fileCount} files - ${role}"]:::${cls}`);
  });
  lines.push("  end");
  lines.push(`  style CoreModules ${palette.subgraphs.emerald};`);
  lines.push("");

  // Subgraph 3: Tech Stack & Configuration
  lines.push('  subgraph TechStack["Runtime, Frameworks & Manifests"]');
  lines.push(`    direction ${innerDir}`);
  const langId = "lang_" + sanitizeId(summary.primaryLanguage || "code");
  lines.push(`    ${langId}(["Language<br/>${truncateText(summary.primaryLanguage || "TypeScript", 20)}"]):::data`);

  const fwIds: string[] = [];
  if (summary.detectedFrameworks && summary.detectedFrameworks.length > 0) {
    summary.detectedFrameworks.slice(0, 2).forEach((fw) => {
      const id = "fw_" + sanitizeId(fw);
      fwIds.push(id);
      lines.push(`    ${id}[["Framework<br/>${truncateText(fw, 20)}"]]:::data`);
    });
  }

  const mfIds: string[] = [];
  if (summary.manifestFiles && summary.manifestFiles.length > 0) {
    summary.manifestFiles.slice(0, 2).forEach((mf) => {
      const id = "mf_" + sanitizeId(mf);
      mfIds.push(id);
      lines.push(`    ${id}[("Manifest<br/>${truncateText(mf, 22)}")]:::util`);
    });
  }
  lines.push("  end");
  lines.push(`  style TechStack ${palette.subgraphs.sky};`);
  lines.push("");

  // Subgraph 4: External Dependencies
  const topDeps = summary.dependencies && summary.dependencies.length > 0 ? summary.dependencies.slice(0, 4) : [];
  if (topDeps.length > 0) {
    lines.push('  subgraph Dependencies["External Dependencies"]');
    lines.push(`    direction ${innerDir}`);
    topDeps.forEach((dep) => {
      const depId = "dep_" + sanitizeId(dep.name);
      lines.push(`    ${depId}["${truncateText(dep.name, 20)}<br/>${dep.isDev ? "dev tool" : "runtime pkg"}"]:::external`);
    });
    lines.push("  end");
    lines.push(`  style Dependencies ${palette.subgraphs.rose};`);
    lines.push("");
  }

  // Interconnect Entry Points -> Core Modules
  if (entryPoints.length > 0 && modIds.length > 0) {
    const primaryEpId = "ep_" + sanitizeId(entryPoints[0]);
    modIds.slice(0, Math.min(modIds.length, 3)).forEach((modId) => {
      lines.push(`  ${primaryEpId} -->|mounts| ${modId}`);
    });
    if (entryPoints.length > 1 && modIds.length > 3) {
      const secEpId = "ep_" + sanitizeId(entryPoints[1]);
      lines.push(`  ${secEpId} -->|routes| ${modIds[3]}`);
    }
  }

  // Real cross-module edges when available
  const modLinks = extractModuleLinks(modules, graph);
  modLinks.forEach((lnk) => {
    lines.push(`  ${modIds[lnk.sourceIdx]} -->|imports| ${modIds[lnk.targetIdx]}`);
  });

  // Connect Core Modules -> Tech Stack & Dependencies
  if (modIds.length > 0) {
    lines.push(`  ${modIds[0]} -.->|runtime| ${langId}`);
    if (fwIds.length > 0) {
      lines.push(`  ${modIds[0]} -.->|framework| ${fwIds[0]}`);
    }
    if (mfIds.length > 0) {
      const targetMod = modIds[Math.min(1, modIds.length - 1)];
      lines.push(`  ${targetMod} -.->|config| ${mfIds[0]}`);
    }
    if (topDeps.length > 0) {
      lines.push(`  ${modIds[0]} -.->|uses| dep_${sanitizeId(topDeps[0].name)}`);
    }
  }

  lines.push("");
  lines.push(`  linkStyle default stroke:${palette.linkStroke},stroke-width:1.5px;`);
  return lines.join("\n");
}

/**
 * 2. Modular Directory Hierarchy (flowchart LR / TD)
 */
function generateHierarchyDiagram(
  summary: ArchitectureSummary,
  graph?: ArchitectureGraph | null,
  repoFullName: string = "repository",
  orientation: DiagramOrientation = "LR",
  theme: DiagramTheme = "light"
): string {
  const dir = orientation === "TD" ? "TD" : "LR";
  const palette = getThemePalette(theme);
  const lines: string[] = [];

  lines.push(`flowchart ${dir}`);
  lines.push(`  %% Modular Directory Hierarchy for ${sanitizeLabel(repoFullName)}`);
  lines.push(...getClassDefs(palette));
  lines.push("");

  const rootId = "root_" + sanitizeId(repoFullName);
  lines.push(`  ${rootId}(["Repository<br/>${sanitizeLabel(repoFullName)}"]):::highlight`);
  lines.push("");

  const modules =
    summary.keyModules && summary.keyModules.length > 0
      ? summary.keyModules.slice(0, 10)
      : [{ directory: "src", description: "Application Core", fileCount: 1 }];

  lines.push('  subgraph ModulesTree["Module Subsystems"]');
  modules.forEach((mod, idx) => {
    const modId = sanitizeId(mod.directory);
    const cls = resolveModuleClass(mod.directory, idx);
    const desc = truncateText(mod.description || "Module", 28);
    lines.push(`    ${modId}["${sanitizeLabel(mod.directory)}/<br/>${desc} - ${mod.fileCount} files"]:::${cls}`);
  });
  lines.push("  end");
  lines.push(`  style ModulesTree ${palette.subgraphs.slate};`);
  lines.push("");

  modules.forEach((mod) => {
    const modId = sanitizeId(mod.directory);
    lines.push(`  ${rootId} -->|contains| ${modId}`);
  });

  const modLinks = extractModuleLinks(modules, graph);
  modLinks.forEach((lnk) => {
    const srcId = sanitizeId(modules[lnk.sourceIdx].directory);
    const tgtId = sanitizeId(modules[lnk.targetIdx].directory);
    lines.push(`  ${srcId} -.->|depends on| ${tgtId}`);
  });

  lines.push("");
  lines.push(`  linkStyle default stroke:${palette.linkStroke},stroke-width:1.5px;`);
  return lines.join("\n");
}

/**
 * 3. Tiered Component Architecture Diagram (flowchart TD / LR)
 */
function generateComponentDiagram(
  summary: ArchitectureSummary,
  graph?: ArchitectureGraph | null,
  repoFullName: string = "repository",
  orientation: DiagramOrientation = "TD",
  theme: DiagramTheme = "light"
): string {
  const dir = orientation === "LR" ? "LR" : "TD";
  const innerDir = dir === "TD" ? "LR" : "TB";
  const palette = getThemePalette(theme);
  const lines: string[] = [];

  lines.push(`flowchart ${dir}`);
  lines.push(`  %% Tiered Component Architecture for ${sanitizeLabel(repoFullName)}`);
  lines.push(...getClassDefs(palette));
  lines.push("");

  // Tier 1: Presentation / Interface
  lines.push('  subgraph ClientTier["Presentation & Interface Tier"]');
  lines.push(`    direction ${innerDir}`);
  const presentationCandidates =
    graph?.nodes
      .filter((n) => n.type === "component" || n.type === "entry" || n.type === "route")
      .slice(0, 5) || [];

  const uiIds: string[] = [];
  if (presentationCandidates.length > 0) {
    presentationCandidates.forEach((n) => {
      const id = "ui_" + sanitizeId(n.id);
      uiIds.push(id);
      const roleTag = n.type === "entry" ? "Entry" : n.type === "route" ? "Route" : "UI";
      lines.push(`    ${id}(["${roleTag}<br/>${truncateText(n.name, 26)}"]):::entry`);
    });
  } else if (summary.entryPoints && summary.entryPoints.length > 0) {
    summary.entryPoints.slice(0, 5).forEach((ep) => {
      const id = "ui_" + sanitizeId(ep);
      uiIds.push(id);
      lines.push(`    ${id}(["Entry<br/>${truncateText(ep, 28)}"]):::entry`);
    });
  } else {
    uiIds.push("ui_main");
    lines.push(`    ui_main(["Interface<br/>${truncateText(repoFullName, 26)}"]):::entry`);
  }
  lines.push("  end");
  lines.push(`  style ClientTier ${palette.subgraphs.indigo};`);
  lines.push("");

  // Tier 2: Domain / Business Logic
  lines.push('  subgraph DomainTier["Domain Logic & Core Modules"]');
  lines.push(`    direction ${innerDir}`);
  const domainModules =
    summary.keyModules && summary.keyModules.length > 0
      ? summary.keyModules.slice(0, 5)
      : [{ directory: "core", description: "Business Logic Subsystem", fileCount: 1 }];

  const domainIds: string[] = [];
  domainModules.forEach((m) => {
    const id = "domain_" + sanitizeId(m.directory);
    domainIds.push(id);
    lines.push(
      `    ${id}[["${sanitizeLabel(m.directory)}<br/>${truncateText(m.description, 26)}"]]:::core`
    );
  });
  lines.push("  end");
  lines.push(`  style DomainTier ${palette.subgraphs.emerald};`);
  lines.push("");

  // Tier 3: Infrastructure & Dependencies
  lines.push('  subgraph InfraTier["Infrastructure, Config & Runtime"]');
  lines.push(`    direction ${innerDir}`);
  const infraIds: string[] = [];
  const topDeps = summary.dependencies && summary.dependencies.length > 0 ? summary.dependencies.slice(0, 4) : [];

  topDeps.forEach((dep) => {
    const id = "dep_" + sanitizeId(dep.name);
    infraIds.push(id);
    lines.push(`    ${id}["${sanitizeLabel(dep.name)}<br/>${dep.isDev ? "dev tool" : "runtime"}"]:::data`);
  });

  if (summary.manifestFiles && summary.manifestFiles.length > 0) {
    const mfId = "mf_" + sanitizeId(summary.manifestFiles[0]);
    infraIds.push(mfId);
    lines.push(`    ${mfId}[("Config<br/>${sanitizeLabel(summary.manifestFiles[0])}")]:::util`);
  } else {
    const langId = "env_" + sanitizeId(summary.primaryLanguage || "runtime");
    infraIds.push(langId);
    lines.push(`    ${langId}(["Runtime<br/>${sanitizeLabel(summary.primaryLanguage || "Standard Library")}"]):::data`);
  }
  lines.push("  end");
  lines.push(`  style InfraTier ${palette.subgraphs.sky};`);
  lines.push("");

  // Preserve tier connections AND link concrete layer delegates cleanly
  lines.push("  ClientTier --> DomainTier");
  lines.push("  DomainTier --> InfraTier");
  if (uiIds.length > 0 && domainIds.length > 0) {
    lines.push(`  ${uiIds[0]} -.->|calls| ${domainIds[0]}`);
  }
  if (domainIds.length > 0 && infraIds.length > 0) {
    lines.push(`  ${domainIds[0]} -.->|relies on| ${infraIds[0]}`);
  }

  lines.push("");
  lines.push(`  linkStyle default stroke:${palette.linkStroke},stroke-width:1.5px;`);
  return lines.join("\n");
}

/**
 * 4. End-to-End Data & Execution Flow Diagram (flowchart TD / LR)
 */
function generateDataflowDiagram(
  summary: ArchitectureSummary,
  graph?: ArchitectureGraph | null,
  repoFullName: string = "repository",
  orientation: DiagramOrientation = "TD",
  theme: DiagramTheme = "light"
): string {
  const dir = orientation === "LR" ? "LR" : "TD";
  const innerDir = dir === "TD" ? "LR" : "TB";
  const palette = getThemePalette(theme);
  const lines: string[] = [];

  lines.push(`flowchart ${dir}`);
  lines.push(`  %% Execution & Data Pipeline for ${sanitizeLabel(repoFullName)}`);
  lines.push(...getClassDefs(palette));
  lines.push("");

  const ep = summary.entryPoints && summary.entryPoints.length > 0 ? summary.entryPoints[0] : "main";
  const routeMod =
    summary.keyModules.find((m) => /api|route|app|page/i.test(m.directory))?.directory ||
    summary.keyModules[0]?.directory ||
    "router";
  const mainModule = summary.keyModules[0]?.directory || "core";
  const secondModule = summary.keyModules[1]?.directory || "validators";
  const mf = summary.manifestFiles && summary.manifestFiles.length > 0 ? summary.manifestFiles[0] : "config";
  const lang = summary.primaryLanguage || "TypeScript";
  const uiTarget =
    graph?.nodes.find((n) => n.type === "component" || n.type === "route")?.name || "Client Response";

  lines.push('  subgraph IngestPipeline["1. Input & Request Routing"]');
  lines.push(`    direction ${innerDir}`);
  lines.push(`    df_entry(["Entrypoint<br/>${truncateText(ep, 26)}"]):::entry`);
  lines.push(`    df_router[["Router / Dispatcher<br/>${truncateText(routeMod, 26)}"]]:::route`);
  lines.push("    df_entry -->|routes| df_router");
  lines.push("  end");
  lines.push(`  style IngestPipeline ${palette.subgraphs.indigo};`);
  lines.push("");

  lines.push('  subgraph ProcessingPipeline["2. Validation & Core Execution"]');
  lines.push(`    direction ${innerDir}`);
  lines.push(`    df_validator[["Input & Schema Check<br/>${truncateText(secondModule, 26)}"]]:::highlight`);
  lines.push(`    df_core[["Domain Engine<br/>${truncateText(mainModule, 26)}"]]:::core`);
  lines.push("    df_validator -->|validated input| df_core");
  lines.push("  end");
  lines.push(`  style ProcessingPipeline ${palette.subgraphs.emerald};`);
  lines.push("");

  lines.push('  subgraph StatePipeline["3. Config, Dependencies & Runtime"]');
  lines.push(`    direction ${innerDir}`);
  lines.push(`    df_storage[("Config Manifest<br/>${truncateText(mf, 24)}")]:::storage`);
  lines.push(`    df_runtime(["Runtime<br/>${sanitizeLabel(lang)}"]):::data`);
  lines.push("    df_storage <-->|loads| df_runtime");
  lines.push("  end");
  lines.push(`  style StatePipeline ${palette.subgraphs.slate};`);
  lines.push("");

  lines.push('  subgraph OutputPipeline["4. Output & Presentation"]');
  lines.push(`    df_output(["Rendered View / Output<br/>${truncateText(uiTarget, 26)}"]):::entry`);
  lines.push("  end");
  lines.push(`  style OutputPipeline ${palette.subgraphs.sky};`);
  lines.push("");

  lines.push("  df_router -->|passes payload| df_validator");
  lines.push("  df_core -->|reads state| df_storage");
  lines.push("  df_core -->|returns result| df_output");
  lines.push("");
  lines.push(`  linkStyle default stroke:${palette.linkStroke},stroke-width:1.5px;`);
  return lines.join("\n");
}

/**
 * 5. Sequence Diagram (sequenceDiagram) — Traces request execution across repo participants
 */
function generateSequenceDiagram(
  summary: ArchitectureSummary,
  repoFullName: string = "repository"
): string {
  const entry = truncateText(summary.entryPoints[0] || "index", 24);
  const modA = truncateText(summary.keyModules[0]?.directory || "core", 24);
  const modB = truncateText(summary.keyModules[1]?.directory || "services", 24);
  const fw = sanitizeDiagramToken(summary.detectedFrameworks[0] || summary.primaryLanguage || "Runtime");
  const dep = sanitizeDiagramToken(summary.dependencies[0]?.name || summary.manifestFiles[0] || "Config");

  return [
    "sequenceDiagram",
    "  autonumber",
    `  title Execution Flow - ${sanitizeDiagramToken(repoFullName)}`,
    "  actor Caller as Client / Caller",
    `  participant Entry as ${sanitizeDiagramToken(entry, "Entry")}`,
    `  participant LayerA as ${sanitizeDiagramToken(modA, "ModuleA")}`,
    `  participant LayerB as ${sanitizeDiagramToken(modB, "ModuleB")}`,
    `  participant Deps as ${fw} / ${dep}`,
    "",
    "  Caller->>+Entry: Invoke request or command",
    `  Entry->>+LayerA: Boot via ${fw}`,
    "  LayerA->>+Deps: Load config and dependencies",
    "  Deps-->>-LayerA: Resolved settings",
    "  alt Valid request",
    "    LayerA->>+LayerB: Execute domain logic",
    "    LayerB-->>-LayerA: Computed result",
    "    LayerA-->>Entry: Formatted payload",
    "    Entry-->>Caller: Return response",
    "  else Validation or runtime error",
    "    LayerA-->>Entry: Return structured error",
    "    Entry-->>Caller: Surface error details",
    "  end",
    "  deactivate LayerA",
    "  deactivate Entry"
  ].join("\n");
}

/**
 * 6. Class & Module Relationships (classDiagram)
 */
function generateClassDiagram(
  summary: ArchitectureSummary,
  graph?: ArchitectureGraph | null,
  repoFullName: string = "repository",
  orientation: DiagramOrientation = "TD"
): string {
  const dir = orientation === "LR" ? "LR" : "TB";
  const repoCls = "Repo_" + sanitizeId(repoFullName);
  const entry = summary.entryPoints[0] || "main";
  const modules =
    summary.keyModules && summary.keyModules.length > 0
      ? summary.keyModules.slice(0, 6)
      : [{ directory: "src", description: "Source Root", fileCount: 1 }];
  const topDeps = summary.dependencies.slice(0, 3);

  const safeLang = sanitizeId(summary.primaryLanguage || "TypeScript");
  const safeEntry = sanitizeId(entry);

  const lines: string[] = [
    "classDiagram",
    `  direction ${dir}`,
    `  class ${repoCls} {`,
    `    +String language_${safeLang}`,
    `    +String entrypoint_${safeEntry}`,
    `    +Int moduleCount_${modules.length}`,
    "    +boot() void",
    "  }"
  ];

  modules.forEach((mod) => {
    const clsName = "Mod_" + sanitizeId(mod.directory);
    const roleTag = sanitizeId(truncateText(mod.description || "module", 24));
    lines.push(`  class ${clsName} {`);
    lines.push(`    +String path_${sanitizeId(mod.directory)}`);
    lines.push(`    +String role_${roleTag}`);
    lines.push(`    +Int fileCount_${mod.fileCount}`);
    lines.push("    +execute() Result");
    lines.push("  }");
    lines.push(`  ${repoCls} *-- ${clsName} : contains`);
  });

  if (summary.detectedFrameworks.length > 0) {
    const fwName = "Fw_" + sanitizeId(summary.detectedFrameworks[0]);
    lines.push(`  class ${fwName} {`);
    lines.push("    <<framework>>");
    lines.push(`    +String runtime_${sanitizeId(summary.detectedFrameworks[0])}`);
    lines.push("  }");
    lines.push(`  Mod_${sanitizeId(modules[0].directory)} ..> ${fwName} : powered_by`);
  }

  topDeps.forEach((dep) => {
    const depCls = "Dep_" + sanitizeId(dep.name);
    lines.push(`  class ${depCls} {`);
    lines.push("    <<dependency>>");
    lines.push(`    +String package_${sanitizeId(dep.name)}`);
    lines.push("  }");
    lines.push(`  Mod_${sanitizeId(modules[0].directory)} ..> ${depCls} : imports`);
  });

  const modLinks = extractModuleLinks(modules, graph);
  modLinks.forEach((lnk) => {
    lines.push(
      `  Mod_${sanitizeId(modules[lnk.sourceIdx].directory)} --> Mod_${sanitizeId(
        modules[lnk.targetIdx].directory
      )} : depends`
    );
  });

  return lines.join("\n");
}

/**
 * 7. Entity Relationship Diagram (erDiagram) — Repository Structure & Artifacts Schema
 */
function generateErDiagram(
  summary: ArchitectureSummary,
  repoFullName: string = "repository"
): string {
  const safeRepo = sanitizeDiagramToken(repoFullName);
  const safeLang = sanitizeDiagramToken(summary.primaryLanguage || "TypeScript");
  const entry = sanitizeDiagramToken(summary.entryPoints[0] || "main");
  const mf = sanitizeDiagramToken(summary.manifestFiles[0] || "manifest");
  const fw = sanitizeDiagramToken(summary.detectedFrameworks[0] || "Standard");

  return [
    "erDiagram",
    `  REPOSITORY ||--|{ ENTRY_POINT : "boots via"`,
    `  REPOSITORY ||--|{ MODULE_DIR : "organizes"`,
    `  REPOSITORY ||--|{ MANIFEST : "configured by"`,
    `  MODULE_DIR }o--o{ MODULE_DIR : "imports"`,
    `  MODULE_DIR }o--o{ DEPENDENCY : "consumes"`,
    `  FRAMEWORK ||--o{ MODULE_DIR : "structures"`,
    "",
    "  REPOSITORY {",
    `    string name "${safeRepo}"`,
    `    string language "${safeLang}"`,
    `    int module_count "${summary.keyModules.length}"`,
    "  }",
    "  ENTRY_POINT {",
    `    string primary_file "${truncateText(entry, 28)}"`,
    `    int total_entries "${summary.entryPoints.length}"`,
    "  }",
    "  MODULE_DIR {",
    `    string directory "${sanitizeDiagramToken(summary.keyModules[0]?.directory || "src")}"`,
    `    int file_count "${summary.keyModules[0]?.fileCount || 1}"`,
    "  }",
    "  FRAMEWORK {",
    `    string detected "${fw}"`,
    "  }",
    "  DEPENDENCY {",
    `    string package "${sanitizeDiagramToken(summary.dependencies[0]?.name || "stdlib")}"`,
    `    int total_deps "${summary.dependencies.length}"`,
    "  }",
    "  MANIFEST {",
    `    string file "${mf}"`,
    "  }"
  ].join("\n");
}

/**
 * 8. State Diagram (stateDiagram-v2) — Bootstrap & Runtime Lifecycle
 */
function generateStateDiagram(
  summary: ArchitectureSummary,
  repoFullName: string = "repository"
): string {
  const mf = sanitizeDiagramToken(summary.manifestFiles[0] || "manifest");
  const fw = sanitizeDiagramToken(summary.detectedFrameworks[0] || summary.primaryLanguage || "Runtime");
  const ep = truncateText(summary.entryPoints[0] || "main", 26);

  return [
    "stateDiagram-v2",
    `  %% Runtime & Analysis Lifecycle for ${sanitizeDiagramToken(repoFullName)}`,
    "  [*] --> LoadConfig",
    `  LoadConfig --> InitFramework : Read ${mf}`,
    `  InitFramework --> MountEntrypoint : Initialize ${fw}`,
    `  MountEntrypoint --> ActiveRuntime : Boot ${sanitizeDiagramToken(ep, "main")}`,
    "",
    "  state ActiveRuntime {",
    "    [*] --> Idle",
    "    Idle --> HandleInput : Receive input",
    "    HandleInput --> DomainExecution : Validate & dispatch",
    "    DomainExecution --> EmitResult : Produce output",
    "    EmitResult --> Idle : Complete",
    "  }",
    "",
    "  ActiveRuntime --> ErrorBoundary : Uncaught exception",
    "  ErrorBoundary --> Idle : Recover / Log trace",
    "  ActiveRuntime --> [*] : Shutdown"
  ].join("\n");
}
