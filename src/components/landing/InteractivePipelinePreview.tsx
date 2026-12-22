"use client";

import React, { useState, useRef } from "react";
import { Code2, Network, Bug, CheckCircle2, FileCode2, GitCommit } from "lucide-react";
import { CodeViewer } from "@/components/ui/CodeViewer";
import { Badge } from "@/components/ui/Badge";

type WorkbenchTabId = "code" | "map" | "trace";

interface WorkbenchTab {
  id: WorkbenchTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const WORKBENCH_TABS: WorkbenchTab[] = [
  { id: "code", label: "Code & AST", shortLabel: "Code & AST", icon: Code2 },
  { id: "map", label: "Dependency Map", shortLabel: "Map", icon: Network },
  { id: "trace", label: "Stack Trace & Diff", shortLabel: "Trace & Diff", icon: Bug }
];

const SWR_SAMPLE_CODE = `// vercel/swr · src/core/use-swr.ts (sample excerpt)
export function useSWRHandler<Data = any>(
  _key: Key,
  fetcher: BareFetcher<Data> | null,
  config: FullConfiguration
) {
  const { cache, compare, dedupingInterval } = config
  const [key, fnArg] = serialize(_key)

  const revalidate = async (opts?: RevalidatorOptions) => {
    if (!key || !fetcher || isDocumentVisible() === false) return false
    const startAt = Date.now()
    const newData = await fetcher(fnArg)
    if (!compare(cache.get(key)?.data, newData)) {
      cache.set(key, { data: newData, updatedAt: startAt })
    }
    return true
  }

  const mutate = (data?: Data) => cache.set(key, { data })
  return { data: cache.get(key)?.data, revalidate, mutate }
}`;

interface AstSymbolItem {
  name: string;
  kind: "function" | "const";
  range: [number, number];
  signature: string;
}

const AST_SYMBOLS: AstSymbolItem[] = [
  {
    name: "useSWRHandler",
    kind: "function",
    range: [2, 6],
    signature: "(key, fetcher, config)"
  },
  {
    name: "revalidate",
    kind: "const",
    range: [10, 18],
    signature: "async (opts?) => boolean"
  },
  {
    name: "mutate",
    kind: "const",
    range: [20, 20],
    signature: "(data?) => void"
  }
];

interface MapNode {
  id: string;
  label: string;
  path: string;
  role: string;
  category: "entry" | "core" | "ui" | "config" | "test";
  x: number;
  y: number;
  colorVar: string;
  imports: string[];
}

const MAP_NODES: MapNode[] = [
  {
    id: "index",
    label: "index.ts",
    path: "src/index.ts",
    role: "Entry Point",
    category: "entry",
    x: 78,
    y: 120,
    colorVar: "var(--node-entry)",
    imports: ["src/core/use-swr.ts", "src/utils/config.ts"]
  },
  {
    id: "hook",
    label: "use-swr.ts",
    path: "src/core/use-swr.ts",
    role: "Core Module",
    category: "core",
    x: 245,
    y: 80,
    colorVar: "var(--node-core)",
    imports: ["src/utils/serialize.ts", "src/utils/cache.ts"]
  },
  {
    id: "config",
    label: "config.ts",
    path: "src/utils/config.ts",
    role: "Config",
    category: "config",
    x: 245,
    y: 175,
    colorVar: "var(--node-config)",
    imports: ["src/utils/cache.ts"]
  },
  {
    id: "serialize",
    label: "serialize.ts",
    path: "src/utils/serialize.ts",
    role: "Core Helper",
    category: "ui",
    x: 425,
    y: 62,
    colorVar: "var(--node-ui)",
    imports: []
  },
  {
    id: "cache",
    label: "cache.ts",
    path: "src/utils/cache.ts",
    role: "Cache Store",
    category: "core",
    x: 425,
    y: 145,
    colorVar: "var(--node-core)",
    imports: []
  },
  {
    id: "test",
    label: "use-swr.test.tsx",
    path: "test/use-swr.test.tsx",
    role: "Test Suite",
    category: "test",
    x: 245,
    y: 250,
    colorVar: "var(--node-test)",
    imports: ["src/core/use-swr.ts"]
  }
];

const MAP_EDGES: Array<{ from: string; to: string }> = [
  { from: "index", to: "hook" },
  { from: "index", to: "config" },
  { from: "hook", to: "serialize" },
  { from: "hook", to: "cache" },
  { from: "config", to: "cache" },
  { from: "test", to: "hook" }
];

const TRACE_FRAMES = [
  {
    id: "vendor-1",
    fn: "processTicksAndRejections",
    location: "node:internal/process/task_queues:95:5",
    isVendor: true
  },
  {
    id: "vendor-2",
    fn: "runWithHooks",
    location: "node_modules/react-dom/cjs/react-dom.development.js:15486:18",
    isVendor: true
  },
  {
    id: "app-1",
    fn: "revalidate",
    location: "src/core/use-swr.ts:13:26",
    isVendor: false
  },
  {
    id: "app-2",
    fn: "useSWRHandler",
    location: "src/core/use-swr.ts:2:1",
    isVendor: false
  }
];

const DIFF_LINES = [
  { kind: "meta", text: "@@ -10,6 +10,8 @@ src/core/use-swr.ts" },
  { kind: "ctx", text: "   const revalidate = async (opts?: RevalidatorOptions) => {" },
  { kind: "ctx", text: "     if (!key || !fetcher || isDocumentVisible() === false) return false" },
  { kind: "ctx", text: "     const startAt = Date.now()" },
  { kind: "del", text: "-    const newData = await fetcher(fnArg)" },
  { kind: "add", text: "+    const activeKey = key" },
  { kind: "add", text: "+    const newData = await fetcher(fnArg)" },
  { kind: "add", text: "+    if (activeKey !== key) return false" }
] as const;

export const InteractivePipelinePreview: React.FC = () => {
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>("code");
  const [activeRange, setActiveRange] = useState<[number, number]>([10, 18]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("hook");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectedNode = MAP_NODES.find((n) => n.id === selectedNodeId) ?? MAP_NODES[1];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % WORKBENCH_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + WORKBENCH_TABS.length) % WORKBENCH_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = WORKBENCH_TABS.length - 1;
    else return;

    e.preventDefault();
    const nextTab = WORKBENCH_TABS[nextIdx];
    setActiveTab(nextTab.id);
    tabRefs.current[nextIdx]?.focus();
  };

  return (
    <div className="border border-theme-border rounded-xl bg-theme-surface shadow-sm overflow-hidden text-left">
      {/* Slim IDE Frame Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-theme-surface-alt border-b border-theme-border text-xs">
        <div className="flex items-center gap-2 min-w-0 font-mono">
          <FileCode2 className="w-3.5 h-3.5 text-theme-teal-text shrink-0" />
          <span className="font-semibold text-theme-text truncate">vercel/swr</span>
          <span className="text-theme-text-muted hidden sm:inline-flex items-center gap-1 tabular-nums">
            <GitCommit className="w-3 h-3" />
            5d80486
          </span>
        </div>
        <span className="text-[11px] font-medium text-theme-teal-text shrink-0">
          Illustrative fixture · read-only
        </span>
      </div>

      {/* Accessible Tablist (selection follows focus; underline indicator uses border) */}
      <div
        role="tablist"
        aria-label="RepoPilot workbench preview"
        className="flex items-center overflow-x-auto border-b border-theme-border bg-theme-surface px-2"
      >
        {WORKBENCH_TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`workbench-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`relative shrink-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2.5 min-h-[44px] sm:min-h-0 text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-blue border-b-2 ${
                isSelected
                  ? tab.id === "map"
                    ? "border-theme-teal text-theme-teal-text"
                    : tab.id === "trace"
                      ? "border-theme-yellow text-theme-warning-text"
                      : "border-theme-blue text-theme-blue-text"
                  : "border-transparent text-theme-text-muted hover:text-theme-text"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">{tab.shortLabel}</span>
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panel: Code & AST */}
      {activeTab === "code" && (
        <div
          role="tabpanel"
          aria-labelledby="workbench-tab-code"
          tabIndex={0}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-blue"
        >
          <div className="p-3 bg-theme-bg/50">
            <CodeViewer
              code={SWR_SAMPLE_CODE}
              filePath="src/core/use-swr.ts"
              language="ts"
              highlightLines={activeRange}
              maxHeight="250px"
              autoScroll={false}
            />
          </div>

          <div className="border-t border-theme-border bg-theme-surface px-3.5 py-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-theme-text-muted">
                Extracted AST symbols (Tree-sitter WASM)
              </span>
              <span className="text-[11px] font-mono text-theme-text-muted tabular-nums">
                L{activeRange[0]}–L{activeRange[1]}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {AST_SYMBOLS.map((sym) => {
                const selected =
                  activeRange[0] === sym.range[0] && activeRange[1] === sym.range[1];
                return (
                  <button
                    key={sym.name}
                    type="button"
                    onClick={() => setActiveRange(sym.range)}
                    className={`text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer min-h-[44px] sm:min-h-0 ${
                      selected
                        ? "border-theme-blue bg-theme-blue-surface text-theme-blue-text"
                        : "border-theme-border bg-theme-surface-alt/60 hover:bg-theme-surface-alt text-theme-text"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 font-mono text-xs font-semibold">
                      <span className="truncate">{sym.name}</span>
                      <span className="text-[10px] font-normal text-theme-text-muted shrink-0 tabular-nums">
                        :{sym.range[0]}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-theme-text-muted truncate mt-0.5">
                      {sym.signature}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab Panel: Dependency Map */}
      {activeTab === "map" && (
        <div
          role="tabpanel"
          aria-labelledby="workbench-tab-map"
          tabIndex={0}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-blue"
        >
          <div className="p-3 bg-theme-bg">
            <svg
              viewBox="0 0 510 290"
              className="w-full h-auto block rounded-lg border border-theme-border bg-theme-surface"
              role="img"
              aria-label="Interactive module dependency graph for vercel/swr"
            >
              {MAP_EDGES.map((edge) => {
                const fromNode = MAP_NODES.find((n) => n.id === edge.from)!;
                const toNode = MAP_NODES.find((n) => n.id === edge.to)!;
                const connected =
                  edge.from === selectedNodeId || edge.to === selectedNodeId;
                return (
                  <line
                    key={`${edge.from}-${edge.to}`}
                    x1={fromNode.x}
                    y1={fromNode.y}
                    x2={toNode.x}
                    y2={toNode.y}
                    stroke={connected ? "var(--color-blue)" : "var(--color-border)"}
                    strokeWidth={connected ? 2.25 : 1.25}
                    strokeOpacity={connected ? 1 : 0.85}
                  />
                );
              })}

              {MAP_NODES.map((node) => {
                const isSelected = node.id === selectedNodeId;
                const isRelated = MAP_EDGES.some(
                  (e) =>
                    (e.from === selectedNodeId && e.to === node.id) ||
                    (e.to === selectedNodeId && e.from === node.id)
                );
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.path} — ${node.role}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedNodeId(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedNodeId(node.id);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <rect
                      x={node.x - 56}
                      y={node.y - 20}
                      width={112}
                      height={40}
                      rx={8}
                      fill={isSelected ? "var(--color-blue-surface)" : "var(--color-surface)"}
                      stroke={
                        isSelected
                          ? "var(--color-blue)"
                          : isRelated
                            ? node.colorVar
                            : "var(--color-border)"
                      }
                      strokeWidth={isSelected ? 2 : 1.25}
                    />
                    <circle cx={node.x - 42} cy={node.y} r={5} fill={node.colorVar} />
                    <text
                      x={node.x - 31}
                      y={node.y + 4}
                      fontSize="11"
                      fontFamily="var(--font-mono), monospace"
                      fill="var(--color-text)"
                      fontWeight={isSelected ? "700" : "500"}
                    >
                      {node.label.length > 13 ? `${node.label.slice(0, 12)}…` : node.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="border-t border-theme-border bg-theme-surface px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-semibold text-theme-text">
                  {selectedNode.path}
                </span>
                <Badge variant="neutral" size="sm">
                  {selectedNode.role}
                </Badge>
              </div>
              <p className="text-[11.5px] text-theme-text-muted mt-1">
                {selectedNode.imports.length > 0 ? (
                  <>
                    Imports:{" "}
                    <span className="font-mono text-theme-text-secondary">
                      {selectedNode.imports.join(", ")}
                    </span>
                  </>
                ) : (
                  "Leaf utility module — no internal imports."
                )}
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-[11px] text-theme-text-muted shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-theme-blue" />
                Entry
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-theme-green" />
                Core
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-theme-purple" />
                Test
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Tab Panel: Stack Trace & Diff */}
      {activeTab === "trace" && (
        <div
          role="tabpanel"
          aria-labelledby="workbench-tab-trace"
          tabIndex={0}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-blue"
        >
          <div className="p-3.5 space-y-3">
            <div className="rounded-lg border border-theme-border bg-theme-surface-alt/50 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-theme-danger-text font-mono">
                  TypeError: Cannot read properties of undefined (reading &apos;data&apos;)
                </span>
                <span className="text-[11px] text-theme-text-muted shrink-0">
                  2 vendor skipped
                </span>
              </div>
              <div className="space-y-1 font-mono text-[11.5px]">
                {TRACE_FRAMES.map((frame) => (
                  <div
                    key={frame.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded ${
                      frame.isVendor
                        ? "text-theme-text-muted line-through decoration-theme-border-hover opacity-70"
                        : "bg-theme-surface border border-theme-border text-theme-text"
                    }`}
                  >
                    <span className="truncate">at {frame.fn}</span>
                    <span
                      className={`truncate ${
                        frame.isVendor ? "text-theme-text-muted" : "text-theme-blue-text font-medium"
                      }`}
                    >
                      {frame.location}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-theme-code-border bg-theme-code-bg overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-theme-code-header-bg border-b border-theme-code-border text-[11px]">
                <span className="font-mono text-theme-code-text">Candidate unified diff</span>
                <span className="inline-flex items-center gap-1 text-theme-code-string font-medium">
                  <CheckCircle2 className="w-3 h-3" />
                  Verified in memory
                </span>
              </div>
              <div className="overflow-x-auto py-1.5 font-mono text-[11.5px] leading-relaxed">
                {DIFF_LINES.map((line, i) => (
                  <div
                    key={i}
                    className={`px-3 whitespace-pre ${
                      line.kind === "meta"
                        ? "text-theme-code-type"
                        : line.kind === "del"
                          ? "bg-theme-red/20 text-theme-code-text"
                          : line.kind === "add"
                            ? "bg-theme-green/20 text-theme-code-text"
                            : "text-theme-code-muted"
                    }`}
                  >
                    {line.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
