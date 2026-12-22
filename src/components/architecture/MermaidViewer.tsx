"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Copy,
  Check,
  Code2,
  Eye,
  Download,
  ExternalLink,
  Layers,
  GitBranch,
  Network,
  Loader2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  ArrowDownUp,
  ArrowLeftRight,
  Activity,
  Image as ImageIcon,
  Sparkles,
  Workflow,
  Box,
  Database,
  PlayCircle
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { ArchitectureSummary, ArchitectureGraph } from "@repopilot/core";
import {
  generateMermaidDiagram,
  type MermaidDiagramType,
  type DiagramOrientation
} from "@/lib/mermaidGenerator";
import { sanitizeSvg } from "@/lib/svgSanitizer";
import { copyTextToClipboard } from "@/lib/clipboard";

interface Props {
  summary: ArchitectureSummary;
  graph?: ArchitectureGraph | null;
  repoFullName: string;
}

declare global {
  interface Window {
    mermaid?: any;
  }
}

const DIAGRAM_TYPES: ReadonlyArray<{
  id: MermaidDiagramType;
  label: string;
  supportsOrientation: boolean;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
}> = [
  { id: "system", label: "System Flow", supportsOrientation: true, icon: Network, accentClass: "text-theme-blue" },
  { id: "hierarchy", label: "Module Tree", supportsOrientation: true, icon: GitBranch, accentClass: "text-theme-purple" },
  { id: "components", label: "Tiered Layers", supportsOrientation: true, icon: Layers, accentClass: "text-theme-red" },
  { id: "dataflow", label: "Data Pipeline", supportsOrientation: true, icon: Activity, accentClass: "text-theme-green" },
  { id: "sequence", label: "Sequence", supportsOrientation: false, icon: Workflow, accentClass: "text-theme-blue" },
  { id: "class", label: "Class Map", supportsOrientation: true, icon: Box, accentClass: "text-theme-purple" },
  { id: "er", label: "ER Schema", supportsOrientation: false, icon: Database, accentClass: "text-theme-warning-text" },
  { id: "state", label: "Lifecycle State", supportsOrientation: false, icon: PlayCircle, accentClass: "text-theme-green" }
];

function extractSvgDimensions(svgMarkup: string): { width: number; height: number } {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
    const svgEl = doc.querySelector("svg");
    if (!svgEl) return { width: 960, height: 600 };

    const viewBox = svgEl.getAttribute("viewBox");
    if (viewBox) {
      const parts = viewBox.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        return { width: Math.ceil(parts[2]), height: Math.ceil(parts[3]) };
      }
    }

    const wAttr = parseFloat(svgEl.getAttribute("width") || "0");
    const hAttr = parseFloat(svgEl.getAttribute("height") || "0");
    if (wAttr > 0 && hAttr > 0) {
      return { width: Math.ceil(wAttr), height: Math.ceil(hAttr) };
    }
  } catch {
    // Fallback below
  }
  return { width: 960, height: 600 };
}

function normalizeRenderedSvg(svgMarkup: string): string {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
    const svgEl = doc.querySelector("svg");
    if (!svgEl) return svgMarkup;

    // Remove constraining max-width / fixed px width so crisp container sizing scales symmetrically without clipping
    svgEl.removeAttribute("style");
    svgEl.setAttribute("width", "100%");
    svgEl.setAttribute("height", "100%");
    svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
    return new XMLSerializer().serializeToString(svgEl);
  } catch {
    return svgMarkup;
  }
}

export const MermaidViewer: React.FC<Props> = ({ summary, graph, repoFullName }) => {
  const [diagramType, setDiagramType] = useState<MermaidDiagramType>("system");
  const [orientation, setOrientation] = useState<DiagramOrientation>("TD");
  const [viewMode, setViewMode] = useState<"visual" | "code">("visual");
  const [copied, setCopied] = useState(false);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [svgContent, setSvgContent] = useState<string>("");
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 600
  });
  const [isRendering, setIsRendering] = useState<boolean>(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [isPanning, setIsPanning] = useState<boolean>(false);

  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const panStartRef = useRef<{ x: number; y: number; left: number; top: number }>({
    x: 0,
    y: 0,
    left: 0,
    top: 0
  });

  const activeMeta = DIAGRAM_TYPES.find((t) => t.id === diagramType) || DIAGRAM_TYPES[0];

  // Sync with active application theme
  useEffect(() => {
    const getTheme = () =>
      document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";

    setTheme(getTheme());

    const handleThemeChange = () => {
      setTheme(getTheme());
    };

    window.addEventListener("repopilot-theme-change", handleThemeChange);

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "attributes" && m.attributeName === "data-theme") {
          setTheme(getTheme());
        }
      }
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"]
    });

    return () => {
      window.removeEventListener("repopilot-theme-change", handleThemeChange);
      observer.disconnect();
    };
  }, []);

  const computeFitZoom = useCallback(
    (dims: { width: number; height: number }) => {
      const measuredWidth =
        scrollContainerRef.current?.clientWidth ||
        rootContainerRef.current?.clientWidth ||
        900;
      const availableW = Math.max(320, measuredWidth - 56);
      const ratio = availableW / Math.max(dims.width, 1);
      // Fit cleanly within card width without exceeding 110% or shrinking below 35%
      return Number(Math.min(1.05, Math.max(0.35, ratio)).toFixed(2));
    },
    []
  );

  // Update orientation default when diagram type changes
  const handleSelectDiagramType = (type: MermaidDiagramType) => {
    setDiagramType(type);
    if (type === "hierarchy" || type === "class") {
      setOrientation("LR");
    } else {
      setOrientation("TD");
    }
  };

  const toggleOrientation = () => {
    if (!activeMeta.supportsOrientation) return;
    setOrientation((prev) => (prev === "TD" ? "LR" : "TD"));
  };

  // Generate Mermaid syntax based on current type, orientation & active theme
  const diagramCode = React.useMemo(() => {
    return generateMermaidDiagram(summary, graph, diagramType, repoFullName, orientation, theme);
  }, [summary, graph, diagramType, repoFullName, orientation, theme]);

  // Dynamically load Mermaid script & re-render cleanly across all 8 diagram types
  useEffect(() => {
    let isMounted = true;

    const renderDiagram = async () => {
      setIsRendering(true);
      setRenderError(null);

      const uniqueId = "mermaid_svg_" + Math.random().toString(36).substring(2, 9);
      try {
        if (!window.mermaid) {
          await new Promise<void>((resolve, reject) => {
            const existingScript = document.getElementById("mermaid-cdn-script");
            if (existingScript) {
              if (window.mermaid) return resolve();
              existingScript.addEventListener("load", () => resolve(), { once: true });
              existingScript.addEventListener("error", () =>
                reject(new Error("Failed to load Mermaid renderer script."))
              , { once: true });
              return;
            }

            const script = document.createElement("script");
            script.id = "mermaid-cdn-script";
            script.src = "https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js";
            script.crossOrigin = "anonymous";
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error("Could not load Mermaid renderer (network/offline). Copy raw Markdown or open in Mermaid Live."));
            document.head.appendChild(script);
          });
        }

        if (!isMounted) return;

        const isDark = theme === "dark";

        window.mermaid.initialize({
          startOnLoad: false,
          theme: "base",
          securityLevel: "strict",
          htmlLabels: false,
          fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, sans-serif",
          flowchart: {
            htmlLabels: false,
            curve: "basis",
            nodeSpacing: 34,
            rankSpacing: 52,
            padding: 14,
            wrappingWidth: 200,
            useMaxWidth: false
          },
          sequence: {
            useMaxWidth: false,
            actorMargin: 56,
            boxMargin: 12,
            messageMargin: 38,
            mirrorActors: false,
            wrap: true
          },
          class: {
            useMaxWidth: false,
            padding: 16
          },
          er: {
            useMaxWidth: false,
            layoutDirection: "TB",
            entityPadding: 14
          },
          state: {
            useMaxWidth: false
          },
          themeVariables: isDark
            ? {
                darkMode: true,
                background: "#08090A",
                fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, sans-serif",
                fontSize: "13px",
                clusterBkg: "#0B0F19",
                clusterBorder: "#334155",
                titleColor: "#F8FAFC",
                lineColor: "#94A3B8",
                edgeLabelBackground: "#0F172A",
                mainBkg: "#0F172A",
                nodeBorder: "#38BDF8",
                nodeTextColor: "#F8FAFC",
                primaryColor: "#1E1B4B",
                primaryTextColor: "#F8FAFC",
                primaryBorderColor: "#818CF8",
                secondaryColor: "#082F49",
                secondaryTextColor: "#F8FAFC",
                secondaryBorderColor: "#38BDF8",
                tertiaryColor: "#064E3B",
                tertiaryTextColor: "#F8FAFC",
                tertiaryBorderColor: "#34D399",
                actorBkg: "#1E1B4B",
                actorBorder: "#818CF8",
                actorTextColor: "#F8FAFC",
                actorLineColor: "#475569",
                signalColor: "#E2E8F0",
                signalTextColor: "#F8FAFC",
                labelBoxBkgColor: "#0F172A",
                labelBoxBorderColor: "#334155",
                labelTextColor: "#E2E8F0",
                noteBkgColor: "#1E293B",
                noteBorderColor: "#475569",
                noteTextColor: "#F8FAFC",
                attributeBackgroundColorOdd: "#0F172A",
                attributeBackgroundColorEven: "#1E293B",
                classText: "#F8FAFC"
              }
            : {
                darkMode: false,
                background: "#FFFFFF",
                fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, sans-serif",
                fontSize: "13px",
                clusterBkg: "#F8FAFC",
                clusterBorder: "#CBD5E1",
                titleColor: "#0F172A",
                lineColor: "#475569",
                edgeLabelBackground: "#FFFFFF",
                mainBkg: "#FFFFFF",
                nodeBorder: "#1D4ED8",
                nodeTextColor: "#0F172A",
                primaryColor: "#EFF6FF",
                primaryTextColor: "#1E3A8A",
                primaryBorderColor: "#1D4ED8",
                secondaryColor: "#ECFDF5",
                secondaryTextColor: "#064E3B",
                secondaryBorderColor: "#059669",
                tertiaryColor: "#F5F3FF",
                tertiaryTextColor: "#4C1D95",
                tertiaryBorderColor: "#7C3AED",
                actorBkg: "#EFF6FF",
                actorBorder: "#1D4ED8",
                actorTextColor: "#1E3A8A",
                actorLineColor: "#94A3B8",
                signalColor: "#334155",
                signalTextColor: "#0F172A",
                labelBoxBkgColor: "#F8FAFC",
                labelBoxBorderColor: "#CBD5E1",
                labelTextColor: "#0F172A",
                noteBkgColor: "#FFFBEB",
                noteBorderColor: "#D97706",
                noteTextColor: "#78350F",
                attributeBackgroundColorOdd: "#FFFFFF",
                attributeBackgroundColorEven: "#F8FAFC",
                classText: "#0F172A"
              }
        });

        const { svg } = await window.mermaid.render(uniqueId, diagramCode);

        if (isMounted) {
          const safeSvg = sanitizeSvg(svg);
          const dims = extractSvgDimensions(safeSvg);
          const responsiveSvg = normalizeRenderedSvg(safeSvg);
          setNaturalSize(dims);
          setSvgContent(responsiveSvg);
          setZoom(computeFitZoom(dims));
          setIsRendering(false);
        }
      } catch (err: any) {
        // Remove orphan error SVG/container nodes injected by Mermaid on syntax/render failure
        if (typeof document !== "undefined") {
          document.getElementById(uniqueId)?.remove();
          document.getElementById(`d${uniqueId}`)?.remove();
        }
        if (isMounted) {
          setRenderError(err?.message || "Failed to compile visual diagram syntax");
          setIsRendering(false);
        }
      }
    };

    renderDiagram();

    return () => {
      isMounted = false;
    };
  }, [diagramCode, theme, computeFitZoom]);

  const copyMarkdown = () => {
    const fullMarkdown = `\`\`\`mermaid\n${diagramCode}\n\`\`\``;
    void copyTextToClipboard(fullMarkdown).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    });
  };

  const copyRawCode = () => {
    void copyTextToClipboard(diagramCode).then((ok) => {
      if (ok) {
        setCopiedRaw(true);
        setTimeout(() => setCopiedRaw(false), 2000);
      }
    });
  };

  const downloadSvg = () => {
    if (!svgContent) return;
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgContent, "image/svg+xml");
      const svgEl = doc.querySelector("svg");
      if (svgEl) {
        svgEl.setAttribute("width", String(naturalSize.width));
        svgEl.setAttribute("height", String(naturalSize.height));
        const serialized = new XMLSerializer().serializeToString(svgEl);
        const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${repoFullName.replace("/", "_")}_${diagramType}_architecture.svg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      // ignore fallback
    }
  };

  const downloadPng = () => {
    if (!svgContent) return;
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgContent, "image/svg+xml");
      const svgEl = doc.querySelector("svg");
      if (!svgEl) return;

      const width = naturalSize.width || 1200;
      const height = naturalSize.height || 800;

      svgEl.setAttribute("width", width.toString());
      svgEl.setAttribute("height", height.toString());

      const serialized = new XMLSerializer().serializeToString(svgEl);
      const svgBlob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
      const blobUrl = URL.createObjectURL(svgBlob);

      const img = new Image();
      img.onload = () => {
        try {
          const scale = 2; // High-DPI 2x export
          const canvas = document.createElement("canvas");
          canvas.width = width * scale;
          canvas.height = height * scale;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = theme === "dark" ? "#08090A" : "#FFFFFF";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const pngUrl = canvas.toDataURL("image/png");
            const link = document.createElement("a");
            link.href = pngUrl;
            link.download = `${repoFullName.replace("/", "_")}_${diagramType}_architecture.png`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
          }
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        setRenderError("Could not rasterize SVG to PNG in this browser.");
      };
      img.src = blobUrl;
    } catch (err) {
      console.error("Failed to export PNG", err);
      setRenderError("Failed to export PNG image.");
    }
  };

  const openMermaidLive = () => {
    try {
      const state = {
        code: diagramCode,
        mermaid: { theme: theme === "dark" ? "dark" : "default" },
        autoSync: true,
        updateDiagram: true
      };
      const jsonStr = JSON.stringify(state);
      const bytes = new TextEncoder().encode(jsonStr);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64 = btoa(binary);
      window.open(`https://mermaid.live/edit#base64:${base64}`, "_blank", "noopener,noreferrer");
    } catch (err) {
      console.error("Failed to open Mermaid Live Editor", err);
    }
  };

  const handleZoomIn = () => setZoom((z) => Math.min(Number((z + 0.15).toFixed(2)), 2.5));
  const handleZoomOut = () => setZoom((z) => Math.max(Number((z - 0.15).toFixed(2)), 0.4));
  const handleZoomFit = () => setZoom(computeFitZoom(naturalSize));
  const handleZoomReset = () => setZoom(1);

  const handlePanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !scrollContainerRef.current) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      left: scrollContainerRef.current.scrollLeft,
      top: scrollContainerRef.current.scrollTop
    };
  };

  const handlePanMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning || !scrollContainerRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    scrollContainerRef.current.scrollLeft = panStartRef.current.left - dx;
    scrollContainerRef.current.scrollTop = panStartRef.current.top - dy;
  };

  const handlePanEnd = () => {
    setIsPanning(false);
  };

  // Keyboard shortcut for escaping fullscreen + body scroll lock
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFullscreen]);

  const scaledWidth = Math.max(240, Math.round(naturalSize.width * zoom));
  const scaledHeight = Math.max(180, Math.round(naturalSize.height * zoom));

  return (
    <div
      ref={rootContainerRef}
      className={`space-y-4 ${
        isFullscreen
          ? "fixed inset-0 z-50 bg-theme-bg/95 backdrop-blur-md p-6 overflow-y-auto"
          : ""
      }`}
    >
      {/* Control Header */}
      <Card className="p-4 bg-theme-surface border border-theme-border space-y-3 shadow-xs">
        {/* All 8 Mermaid Diagram Type Tabs */}
        <div
          role="tablist"
          aria-label="Mermaid diagram types"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-theme-surface-alt border border-theme-border rounded-xl"
        >
          {DIAGRAM_TYPES.map((item) => {
            const Icon = item.icon;
            const selected = diagramType === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleSelectDiagramType(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                  selected
                    ? "bg-theme-surface text-theme-blue border border-theme-border shadow-2xs"
                    : "text-theme-text-muted hover:text-theme-text"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${item.accentClass}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Orientation, Zoom, Fit, Mode & Exports */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Orientation Toggle (Enabled for directional charts) */}
            <button
              type="button"
              onClick={toggleOrientation}
              disabled={!activeMeta.supportsOrientation}
              title={
                activeMeta.supportsOrientation
                  ? `Current layout: ${
                      orientation === "TD" ? "Top-to-Bottom" : "Left-to-Right"
                    }. Click to toggle layout.`
                  : "This diagram type uses Mermaid's fixed native axis"
              }
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-theme-surface-alt border border-theme-border hover:border-theme-blue/50 text-xs font-mono text-theme-text-muted hover:text-theme-text disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              {activeMeta.supportsOrientation ? (
                orientation === "TD" ? (
                  <>
                    <ArrowDownUp className="w-3.5 h-3.5 text-theme-blue" />
                    <span>Layout: TD</span>
                  </>
                ) : (
                  <>
                    <ArrowLeftRight className="w-3.5 h-3.5 text-theme-green" />
                    <span>Layout: LR</span>
                  </>
                )
              ) : (
                <>
                  <Workflow className="w-3.5 h-3.5 text-theme-text-muted" />
                  <span>Native Flow</span>
                </>
              )}
            </button>

            {/* Zoom & Fit controls */}
            {viewMode === "visual" && (
              <div className="flex items-center p-0.5 bg-theme-surface-alt border border-theme-border rounded-md text-xs font-mono">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={zoom <= 0.4}
                  aria-label="Zoom out diagram"
                  title="Zoom Out"
                  className="p-1.5 rounded hover:bg-theme-surface text-theme-text-muted hover:text-theme-text disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomFit}
                  aria-label="Fit diagram to viewport width"
                  title="Fit diagram width to viewport"
                  className="px-2 py-0.5 rounded text-[11px] font-mono text-theme-blue-text hover:bg-theme-surface transition-colors cursor-pointer"
                >
                  Fit
                </button>
                <button
                  type="button"
                  onClick={handleZoomReset}
                  aria-label="Reset diagram zoom to 100%"
                  title="Reset Zoom to 100%"
                  className="px-2 py-0.5 rounded text-[11px] font-mono text-theme-text-muted hover:text-theme-text hover:bg-theme-surface transition-colors cursor-pointer"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={zoom >= 2.5}
                  aria-label="Zoom in diagram"
                  title="Zoom In"
                  className="p-1.5 rounded hover:bg-theme-surface text-theme-text-muted hover:text-theme-text disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Fullscreen Toggle */}
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              aria-label={isFullscreen ? "Exit fullscreen" : "Expand diagram to fullscreen"}
              aria-pressed={isFullscreen}
              title={isFullscreen ? "Exit Fullscreen (Esc)" : "Expand Diagram to Fullscreen"}
              className="p-1.5 rounded-md bg-theme-surface-alt border border-theme-border hover:border-theme-blue/50 text-theme-text-muted hover:text-theme-text transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>

            {/* Visual vs Code Toggle */}
            <div className="flex items-center p-0.5 bg-theme-surface-alt border border-theme-border rounded-md text-xs font-mono">
              <button
                type="button"
                aria-pressed={viewMode === "visual"}
                onClick={() => setViewMode("visual")}
                className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "visual"
                    ? "bg-theme-surface text-theme-text font-medium border border-theme-border shadow-2xs"
                    : "text-theme-text-muted hover:text-theme-text"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Diagram</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "code"}
                onClick={() => setViewMode("code")}
                className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "code"
                    ? "bg-theme-surface text-theme-text font-medium border border-theme-border shadow-2xs"
                    : "text-theme-text-muted hover:text-theme-text"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Markdown</span>
              </button>
            </div>
          </div>

          {/* Export Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={downloadSvg}
              disabled={!svgContent || isRendering}
              icon={<Download className="w-3.5 h-3.5 text-theme-blue" />}
              title="Download vector SVG format"
            >
              SVG
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={downloadPng}
              disabled={!svgContent || isRendering}
              icon={<ImageIcon className="w-3.5 h-3.5 text-theme-green" />}
              title="Download high-resolution 2x PNG"
            >
              PNG
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={openMermaidLive}
              icon={<ExternalLink className="w-3.5 h-3.5 text-theme-purple" />}
              title="Open and edit inside the official Mermaid Live Editor"
            >
              Mermaid Live
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={copyMarkdown}
              icon={
                copied ? (
                  <Check className="w-3.5 h-3.5 text-theme-green" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )
              }
            >
              {copied ? "Copied for GitHub!" : "Copy for GitHub"}
            </Button>
          </div>
        </div>
      </Card>

      {/* Diagram Statistics Strip */}
      <div className="px-4 py-2.5 rounded-lg bg-theme-surface-alt border border-theme-border flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-2 text-theme-text-muted">
          <span className="text-theme-text font-semibold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-theme-green animate-pulse" />
            {repoFullName}
          </span>
          <span>·</span>
          <span className="text-theme-blue-text">{summary.primaryLanguage || "Language undetected"}</span>
          {summary.detectedFrameworks && summary.detectedFrameworks.length > 0 && (
            <>
              <span>·</span>
              <span className="text-theme-purple">
                {summary.detectedFrameworks.slice(0, 3).join(", ")}
              </span>
            </>
          )}
          <span>·</span>
          <span>{summary.keyModules.length} Modules</span>
          <span>·</span>
          <span>{summary.entryPoints.length} Entrypoints</span>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="neutral" size="sm">
            {activeMeta.label.toUpperCase()}
            {activeMeta.supportsOrientation ? ` (${orientation})` : ""}
          </Badge>
          <button
            type="button"
            onClick={copyRawCode}
            className="text-[11px] text-theme-blue hover:text-theme-text transition-colors cursor-pointer flex items-center gap-1"
            title="Copy raw Mermaid code without markdown backticks"
          >
            {copiedRaw ? (
              <Check className="w-3 h-3 text-theme-green" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span>{copiedRaw ? "Copied Raw!" : "Copy Raw"}</span>
          </button>
        </div>
      </div>

      {/* GitHub README Helper Banner */}
      <div className="p-3.5 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-theme-text-muted">
          <Sparkles className="w-4 h-4 text-theme-blue shrink-0" />
          <span>
            <strong>GitHub Ready:</strong> Drag to pan inside large diagrams or paste{" "}
            <code className="text-theme-blue">```mermaid</code> blocks into{" "}
            <code className="text-theme-text bg-theme-surface px-1 py-0.5 rounded border border-theme-border">
              README.md
            </code>
            .
          </span>
        </div>
        <a
          href="https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams"
          target="_blank"
          rel="noreferrer"
          className="text-theme-blue hover:underline text-[11px] shrink-0 inline-flex items-center gap-1"
        >
          <span>GitHub Docs</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {/* Main Content Canvas */}
      <Card
        className={`bg-theme-surface border border-theme-border rounded-xl overflow-hidden flex flex-col justify-center relative shadow-xs ${
          isFullscreen ? "min-h-[calc(100vh-220px)]" : "min-h-[580px]"
        }`}
      >
        {viewMode === "visual" ? (
          <div className="w-full h-full flex flex-col">
            {isRendering ? (
              <div className="flex flex-col items-center justify-center py-24 gap-3 text-xs font-mono text-theme-text-muted">
                <Loader2 className="w-7 h-7 animate-spin text-theme-blue" />
                <span className="text-theme-text font-medium">
                  Rendering {activeMeta.label} diagram...
                </span>
                <span className="text-[11px] text-theme-text-muted">
                  Aligning nodes, verifying edges, and sanitizing SVG vectors
                </span>
              </div>
            ) : renderError ? (
              <div className="space-y-4 text-center py-12 px-6 max-w-lg mx-auto">
                <p className="text-xs font-mono text-theme-warning-text">
                  Visual renderer fallback active: {renderError}
                </p>
                <div className="p-4 bg-theme-code-bg border border-theme-border rounded-lg text-left text-xs font-mono text-theme-code-text max-h-56 overflow-auto">
                  <pre>{diagramCode}</pre>
                </div>
                <div className="flex justify-center gap-3">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={copyMarkdown}
                    icon={<Copy className="w-3.5 h-3.5" />}
                  >
                    Copy Mermaid Markdown
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={openMermaidLive}
                    icon={<ExternalLink className="w-3.5 h-3.5" />}
                  >
                    Open in Mermaid Live
                  </Button>
                </div>
              </div>
            ) : (
              <div
                ref={scrollContainerRef}
                onMouseDown={handlePanStart}
                onMouseMove={handlePanMove}
                onMouseUp={handlePanEnd}
                onMouseLeave={handlePanEnd}
                className={`w-full overflow-auto p-6 flex select-none ${
                  isPanning ? "cursor-grabbing" : "cursor-grab"
                } ${isFullscreen ? "max-h-[calc(100vh-240px)] min-h-[540px]" : "max-h-[760px] min-h-[540px]"}`}
              >
                <div
                  style={{
                    width: `${scaledWidth}px`,
                    height: `${scaledHeight}px`
                  }}
                  className="mermaid-viewport m-auto shrink-0 transition-[width,height] duration-150 ease-out"
                  dangerouslySetInnerHTML={{ __html: svgContent }}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 space-y-3 font-mono text-xs">
            <div className="flex items-center justify-between text-theme-text-muted pb-2 border-b border-theme-border">
              <span className="text-theme-text font-semibold">
                Mermaid Markdown Source ({activeMeta.label})
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={openMermaidLive}
                  className="text-theme-purple hover:text-theme-text flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Mermaid Live</span>
                </button>
                <button
                  type="button"
                  onClick={copyMarkdown}
                  className="text-theme-blue hover:text-theme-text flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-theme-green" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? "Copied!" : "Copy Markdown"}</span>
                </button>
              </div>
            </div>
            <pre className="p-4 rounded-lg bg-theme-code-bg border border-theme-border text-theme-code-text overflow-x-auto leading-relaxed">
              <code>{`\`\`\`mermaid\n${diagramCode}\n\`\`\``}</code>
            </pre>
          </div>
        )}
      </Card>
    </div>
  );
};
