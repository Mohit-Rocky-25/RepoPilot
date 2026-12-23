"use client";

import React, { useState, useRef } from "react";
import { Code2, Network, Bug, CheckCircle2, FileCode2, GitCommit } from "lucide-react";
import { CodeViewer } from "@/components/ui/CodeViewer";
import { Badge } from "@/components/ui/Badge";
import sample from "@/data/swrSample.json";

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

interface MapNode {
  path: string;
  label: string;
  role: string;
  x: number;
  y: number;
  colorVar: string;
}

// Positions are hand-placed; the files and import lines come from the real commit.
const MAP_NODES: MapNode[] = [
  { path: "src/index/index.ts", label: "index/index", role: "Package entry", x: 75, y: 145, colorVar: "var(--node-entry)" },
  { path: "src/index/use-swr.ts", label: "use-swr", role: "Main hook", x: 215, y: 60, colorVar: "var(--node-core)" },
  { path: "src/index/config.ts", label: "config", role: "Configuration", x: 215, y: 240, colorVar: "var(--node-config)" },
  { path: "src/index/serialize.ts", label: "serialize", role: "Public helper", x: 215, y: 150, colorVar: "var(--node-ui)" },
  { path: "src/_internal/index.ts", label: "_internal", role: "Internal exports", x: 345, y: 205, colorVar: "var(--node-core)" },
  { path: "src/_internal/utils/serialize.ts", label: "utils/serial…", role: "Key serializer", x: 440, y: 105, colorVar: "var(--node-ui)" },
  { path: "src/_internal/utils/web-preset.ts", label: "web-preset", role: "Browser events", x: 440, y: 255, colorVar: "var(--node-ui)" }
];

const importsOf = (path: string) =>
  sample.imports.filter((edge) => edge.source === path).map((edge) => edge.target);

export const InteractivePipelinePreview: React.FC = () => {
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>("code");
  const [activeRange, setActiveRange] = useState<[number, number]>([
    sample.symbols[1].startLine,
    sample.symbols[1].endLine
  ]);
  const [selectedPath, setSelectedPath] = useState<string>("src/index/use-swr.ts");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectedNode = MAP_NODES.find((n) => n.path === selectedPath) ?? MAP_NODES[1];
  const selectedImports = importsOf(selectedNode.path);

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
            {sample.sha.slice(0, 7)}
          </span>
        </div>
        <span className="text-[11px] font-medium text-theme-teal-text shrink-0">
          Real source at this commit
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
                      ? "border-theme-purple text-theme-purple"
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
              code={sample.excerpt.code}
              filePath={sample.excerpt.path}
              language="ts"
              highlightLines={activeRange}
              maxHeight="250px"
              autoScroll="container"
            />
          </div>

          <div className="border-t border-theme-border bg-theme-surface px-3.5 py-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-theme-text-muted">
                Symbols found by Tree-sitter
              </span>
              <span className="text-[11px] font-mono text-theme-text-muted tabular-nums">
                L{activeRange[0]}–L{activeRange[1]}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {sample.symbols.map((sym) => {
                const selected =
                  activeRange[0] === sym.startLine && activeRange[1] === sym.endLine;
                return (
                  <button
                    key={sym.name}
                    type="button"
                    onClick={() => setActiveRange([sym.startLine, sym.endLine])}
                    className={`text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer min-h-[44px] sm:min-h-0 ${
                      selected
                        ? "border-theme-blue bg-theme-blue-surface text-theme-blue-text"
                        : "border-theme-border bg-theme-surface-alt/60 hover:bg-theme-surface-alt text-theme-text"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 font-mono text-xs font-semibold">
                      <span className="truncate">{sym.name}</span>
                      <span className="text-[10px] font-normal text-theme-text-muted shrink-0 tabular-nums">
                        :{sym.startLine}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-theme-text-muted truncate mt-0.5">
                      {sym.preview}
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
              {sample.imports.map((edge) => {
                const fromNode = MAP_NODES.find((n) => n.path === edge.source)!;
                const toNode = MAP_NODES.find((n) => n.path === edge.target)!;
                const connected = edge.source === selectedPath || edge.target === selectedPath;
                return (
                  <line
                    key={`${edge.source}-${edge.target}`}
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
                const isSelected = node.path === selectedPath;
                const isRelated = sample.imports.some(
                  (e) =>
                    (e.source === selectedPath && e.target === node.path) ||
                    (e.target === selectedPath && e.source === node.path)
                );
                return (
                  <g
                    key={node.path}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.path} — ${node.role}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPath(node.path)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedPath(node.path);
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
                      {node.label}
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
                {selectedImports.length > 0 ? (
                  <>
                    Imports:{" "}
                    <span className="font-mono text-theme-text-secondary">
                      {selectedImports.join(", ")}
                    </span>
                  </>
                ) : (
                  "Imports nothing else on this map."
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
                  {sample.trace.error}
                </span>
                <span className="text-[11px] text-theme-text-muted shrink-0">
                  Example trace · {sample.trace.frames.filter((f) => f.vendor).length} vendor skipped
                </span>
              </div>
              <div className="space-y-1 font-mono text-[11.5px]">
                {sample.trace.frames.map((frame) => (
                  <div
                    key={frame.location}
                    className={`flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded ${
                      frame.vendor
                        ? "text-theme-text-muted line-through decoration-theme-border-hover opacity-70"
                        : "bg-theme-surface border border-theme-border text-theme-text"
                    }`}
                  >
                    <span className="truncate">at {frame.fn}</span>
                    <span
                      className={`truncate ${
                        frame.vendor ? "text-theme-text-muted" : "text-theme-blue-text font-medium"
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
                <span className="font-mono text-theme-code-text">Example edit</span>
                <span className="inline-flex items-center gap-1 text-theme-code-string font-medium">
                  <CheckCircle2 className="w-3 h-3" />
                  Applies cleanly to this file
                </span>
              </div>
              <div className="overflow-x-auto py-1.5 font-mono text-[11.5px] leading-relaxed">
                {sample.diff.map((line, i) => (
                  <div
                    key={i}
                    className={`px-3 whitespace-pre ${
                      line.startsWith("@@")
                        ? "text-theme-code-type"
                        : line.startsWith("-")
                          ? "bg-theme-red/20 text-theme-code-text"
                          : line.startsWith("+")
                            ? "bg-theme-green/20 text-theme-code-text"
                            : "text-theme-code-muted"
                    }`}
                  >
                    {line}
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
