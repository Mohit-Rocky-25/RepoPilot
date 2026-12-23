"use client";

import React, { useRef, useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Layers,
  Search,
  ExternalLink,
  List,
  Eye,
  Folder,
  FileCode
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import type { ArchitectureGraph, ArchitectureGraphNode, ArchitectureSummary } from "@repopilot/core";

interface Props {
  graph: ArchitectureGraph;
  repoFullName: string;
  summary?: ArchitectureSummary | null;
  owner?: string;
  repo?: string;
  sha?: string;
}

const LIGHT_TYPE_COLORS: Record<ArchitectureGraphNode["type"], string> = {
  root: "#5F6368",
  dir: "#5F6368",
  entry: "#1A73E8",
  route: "#1A73E8",
  component: "#EA4335",
  test: "#9334E6",
  config: "#B06000",
  source: "#5F6368"
};

const DARK_TYPE_COLORS: Record<ArchitectureGraphNode["type"], string> = {
  root: "#F7F8F8",
  dir: "#8A8F98",
  entry: "#5E6AD2",
  route: "#38BDF8",
  component: "#27A644",
  test: "#F59E0B",
  config: "#A855F7",
  source: "#62666D"
};

const TYPE_LABELS: Record<ArchitectureGraphNode["type"], string> = {
  root: "Repository Root",
  dir: "Module Directory",
  entry: "Application Entry Point",
  route: "API Route / Endpoint",
  component: "UI Component",
  test: "Test Suite",
  config: "Config & Manifest",
  source: "Source Code"
};

const NODE_CAP = 50;

// High-contrast SVG cursors visible on both pure white (#FFFFFF) and dark obsidian (#010102) canvas backgrounds
const HIGH_CONTRAST_MOVE_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M5 3l6.5 16 2.5-5.5L19.5 11 5 3z' fill='%23202124' stroke='%23FFFFFF' stroke-width='2' stroke-linejoin='round'/%3E%3C/svg%3E") 4 3, crosshair`;
const HIGH_CONTRAST_GRAB_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='7' fill='%231A73E8' fill-opacity='0.22' stroke='%23FFFFFF' stroke-width='2.5'/%3E%3Ccircle cx='12' cy='12' r='6' fill='none' stroke='%23202124' stroke-width='1.75'/%3E%3Ccircle cx='12' cy='12' r='2.2' fill='%231A73E8'/%3E%3C/svg%3E") 12 12, grabbing`;
const HIGH_CONTRAST_NODE_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M5 3l6.5 16 2.5-5.5L19.5 11 5 3z' fill='%231A73E8' stroke='%23FFFFFF' stroke-width='2' stroke-linejoin='round'/%3E%3C/svg%3E") 4 3, pointer`;

export const ArchitectureMap3D: React.FC<Props> = ({ graph, summary, owner, repo, sha }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const buildExploreUrl = useCallback(
    (opts: { dir?: string; file?: string }) => {
      const params = new URLSearchParams();
      if (owner && repo) {
        params.set("owner", owner);
        params.set("repo", repo);
        if (sha) params.set("sha", sha);
      }
      if (opts.dir) params.set("dir", opts.dir);
      if (opts.file) params.set("file", opts.file);
      return `/explore?${params.toString()}`;
    },
    [owner, repo, sha]
  );

  // Active theme tracking
  const [theme, setTheme] = useState<"light" | "dark">("light");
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

  const typeColors = theme === "dark" ? DARK_TYPE_COLORS : LIGHT_TYPE_COLORS;

  // Default to 2D for repos above 50 relevant modules or nodes, or on mobile screens (< 768px)
  const totalModuleCount = summary?.keyModules?.length || graph.nodes.filter((n) => n.type === "dir").length;
  const shouldDefaultTo2D = totalModuleCount > 50 || graph.nodes.length > 50;
  const [is2DMode, setIs2DMode] = useState(shouldDefaultTo2D);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIs2DMode(true);
    }
  }, []);
  const [yaw, setYaw] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [distance, setDistance] = useState(420);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Node cap & view format
  const [showAllNodes, setShowAllNodes] = useState(false);
  const [viewFormat, setViewFormat] = useState<"canvas" | "text-list">("canvas");

  // Interaction state
  const [hoveredNode, setHoveredNode] = useState<ArchitectureGraphNode | null>(null);
  const [selectedNode, setSelectedNode] = useState<ArchitectureGraphNode | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [filterType, setFilterType] = useState<string>("all");
  const [selectedFolder, setSelectedFolder] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearchResults, setShowSearchResults] = useState(false);

  // Available top-level folders
  const availableFolders = useMemo(() => {
    const folders = new Set<string>();
    graph.nodes.forEach((n) => {
      if (n.path) {
        const top = n.path.split("/")[0];
        if (top && !top.startsWith(".")) {
          folders.add(top);
        }
      }
    });
    return Array.from(folders).sort();
  }, [graph.nodes]);

  const [isDragging, setIsDragging] = useState(false);
  const [dragMode, setDragMode] = useState<"orbit" | "pan">("orbit");
  const dragStartRef = useRef({ x: 0, y: 0, yaw: 0, pitch: 0, panX: 0, panY: 0 });
  const dragDistanceRef = useRef(0);
  const [resizeTick, setResizeTick] = useState(0);

  // Reduced motion preference
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined") {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      setPrefersReducedMotion(mq.matches);
      const listener = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
      mq.addEventListener("change", listener);
      return () => mq.removeEventListener("change", listener);
    }
  }, []);

  // Canvas visibility tracking: pauses rendering when off-screen or tab is hidden
  const [isCanvasVisible, setIsCanvasVisible] = useState(true);

  useEffect(() => {
    const handleVisibility = () => {
      setIsCanvasVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setIsCanvasVisible(entry.isIntersecting && document.visibilityState === "visible");
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Re-render canvas cleanly on container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setResizeTick((t) => t + 1);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Attach native non-passive wheel listener so preventDefault reliably blocks page scroll
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewFormat !== "canvas") return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY * 0.4;
      setDistance((prev) => Math.max(140, Math.min(850, prev + delta)));
    };
    canvas.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onNativeWheel);
  }, [viewFormat]);

  // Global Escape closes selected node drawer even when canvas is unfocused
  useEffect(() => {
    if (!selectedNode) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedNode(null);
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [selectedNode]);

  // Filtered nodes
  const filteredNodes = useMemo(() => {
    return graph.nodes.filter((node) => {
      if (filterType !== "all") {
        if (filterType === "entry" && node.type !== "entry") return false;
        if (filterType === "dir" && node.type !== "dir" && node.type !== "root") return false;
        if (filterType === "route" && node.type !== "route") return false;
        if (filterType === "component" && node.type !== "component") return false;
        if (filterType === "test" && node.type !== "test") return false;
        if (filterType === "config" && node.type !== "config") return false;
      }
      if (selectedFolder !== "all") {
        if (!node.path || (!node.path.startsWith(selectedFolder + "/") && node.path !== selectedFolder)) {
          return false;
        }
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q);
      }
      return true;
    });
  }, [graph.nodes, filterType, selectedFolder, searchQuery]);

  // Capped visible nodes (Rule 3: Cap rendered nodes with a "show more" control)
  const displayNodes = useMemo(() => {
    if (showAllNodes || filteredNodes.length <= NODE_CAP) {
      return filteredNodes;
    }
    const priority: Record<string, number> = {
      root: 0,
      entry: 1,
      dir: 2,
      config: 3,
      route: 4,
      component: 5,
      test: 7,
      source: 2
    };
    return [...filteredNodes]
      .sort((a, b) => (priority[a.type] ?? 9) - (priority[b.type] ?? 9))
      .slice(0, NODE_CAP);
  }, [filteredNodes, showAllNodes]);

  const displayNodeIds = useMemo(() => new Set(displayNodes.map((n) => n.id)), [displayNodes]);

  // Edges between visible nodes
  const visibleEdges = useMemo(() => {
    return graph.edges.filter((e) => displayNodeIds.has(e.source) && displayNodeIds.has(e.target));
  }, [graph.edges, displayNodeIds]);

  // The files other code relies on most keep their names on screen
  const mostImported = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of graph.edges) if (e.type === "dependency") counts.set(e.target, (counts.get(e.target) ?? 0) + 1);
    return new Set(Array.from(counts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id));
  }, [graph.edges]);

  // Map node lookup
  const nodeById = useMemo(() => {
    const map = new Map<string, ArchitectureGraphNode>();
    graph.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph.nodes]);

  // Search to focus on node (switches to 2D planar mode so pan math centers accurately for any node)
  const focusNode = (node: ArchitectureGraphNode) => {
    setSelectedNode(node);
    const targetDistance = Math.min(distance, 380);
    const scale = 500 / targetDistance;
    setIs2DMode(true);
    setYaw(0);
    setPitch(0);
    setDistance(targetDistance);
    setPan({
      x: -(node.x || 0) * scale,
      y: -(node.y || 0) * scale
    });
    setShowSearchResults(false);
  };

  // Reset Camera
  const handleResetCamera = () => {
    setYaw(is2DMode ? 0 : 0.45);
    setPitch(is2DMode ? 0 : 0.38);
    setDistance(420);
    setPan({ x: 0, y: 0 });
  };

  // Toggle 2D / 3D
  const toggle2D = () => {
    if (!is2DMode) {
      setIs2DMode(true);
      setPitch(0);
      setYaw(0);
    } else {
      setIs2DMode(false);
      setPitch(prefersReducedMotion ? 0.2 : 0.38);
      setYaw(prefersReducedMotion ? 0.2 : 0.45);
    }
  };

  // 3D Projection math
  const project3D = useCallback(
    (x: number, y: number, z: number, width: number, height: number) => {
      if (is2DMode) {
        const scale = 500 / distance;
        return {
          screenX: width / 2 + pan.x + x * scale,
          screenY: height / 2 + pan.y + y * scale,
          scale,
          depth: 0,
          visible: true
        };
      }

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const x1 = x * cosY - y * sinY;
      const y1 = x * sinY + y * cosY;
      const z1 = z;

      const x2 = x1;
      const y2 = y1 * cosP - z1 * sinP;
      const z2 = y1 * sinP + z1 * cosP;

      const fov = 450;
      const cameraZ = z2 + distance;

      if (cameraZ <= 10) {
        return { screenX: 0, screenY: 0, scale: 0, depth: cameraZ, visible: false };
      }

      const perspective = fov / cameraZ;
      const screenX = width / 2 + pan.x + x2 * perspective;
      const screenY = height / 2 + pan.y + y2 * perspective;

      return {
        screenX,
        screenY,
        scale: perspective,
        depth: cameraZ,
        visible: true
      };
    },
    [yaw, pitch, distance, pan, is2DMode]
  );

  // Render loop
  useEffect(() => {
    if (viewFormat !== "canvas" || !isCanvasVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    // Cap DPR at 2 to preserve GPU memory on high-density mobile screens
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const isDark = theme === "dark";

    // Theme-Aware Canvas Background
    ctx.fillStyle = isDark ? "#010102" : "#FFFFFF";
    ctx.fillRect(0, 0, width, height);

    // Perspective Grid in 3D Mode
    if (!is2DMode) {
      ctx.strokeStyle = isDark ? "rgba(35, 37, 42, 0.45)" : "rgba(218, 220, 224, 0.65)";
      ctx.lineWidth = 1;
      const gridSize = 240;
      const step = 60;
      for (let g = -gridSize; g <= gridSize; g += step) {
        const p1 = project3D(g, -gridSize, -60, width, height);
        const p2 = project3D(g, gridSize, -60, width, height);
        if (p1.visible && p2.visible) {
          ctx.beginPath();
          ctx.moveTo(p1.screenX, p1.screenY);
          ctx.lineTo(p2.screenX, p2.screenY);
          ctx.stroke();
        }

        const p3 = project3D(-gridSize, g, -60, width, height);
        const p4 = project3D(gridSize, g, -60, width, height);
        if (p3.visible && p4.visible) {
          ctx.beginPath();
          ctx.moveTo(p3.screenX, p3.screenY);
          ctx.lineTo(p4.screenX, p4.screenY);
          ctx.stroke();
        }
      }
    }

    // Project all nodes
    const projectedNodes = displayNodes.map((node) => {
      const proj = project3D(node.x || 0, node.y || 0, node.z || 0, width, height);
      return { node, proj };
    });

    const projMap = new Map<string, (typeof projectedNodes)[0]>();
    projectedNodes.forEach((pn) => projMap.set(pn.node.id, pn));

    // Draw edges
    visibleEdges.forEach((edge) => {
      const src = projMap.get(edge.source);
      const tgt = projMap.get(edge.target);
      if (!src || !tgt || !src.proj.visible || !tgt.proj.visible) return;

      const isHighlighted =
        hoveredNode && (hoveredNode.id === edge.source || hoveredNode.id === edge.target);

      ctx.beginPath();
      ctx.moveTo(src.proj.screenX, src.proj.screenY);
      ctx.lineTo(tgt.proj.screenX, tgt.proj.screenY);

      if (isHighlighted) {
        ctx.strokeStyle = isDark ? "#828FFF" : "#1A73E8";
        ctx.setLineDash([]);
        ctx.lineWidth = 2;
      } else if (edge.type === "dependency") {
        // High-contrast dashed edge for dependency relationships
        ctx.strokeStyle = isDark ? "rgba(52, 211, 153, 0.65)" : "rgba(52, 168, 83, 0.85)";
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.5;
      } else if (edge.type === "entry") {
        ctx.strokeStyle = isDark ? "rgba(94, 106, 210, 0.5)" : "rgba(26, 115, 232, 0.75)";
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
      } else {
        ctx.strokeStyle = isDark ? "rgba(52, 52, 58, 0.4)" : "rgba(218, 220, 224, 0.9)";
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Depth sort nodes
    projectedNodes.sort((a, b) => b.proj.depth - a.proj.depth);

    // Draw nodes
    projectedNodes.forEach(({ node, proj }) => {
      if (!proj.visible) return;

      const isHovered = hoveredNode?.id === node.id;
      const isSelected = selectedNode?.id === node.id;
      const baseRadius = node.type === "root" ? 10 : node.type === "dir" ? 7 : node.type === "entry" ? 7 : 5;
      const radius =
        Math.max(3, baseRadius * Math.min(1.4, Math.max(0.6, proj.scale * 1.1))) *
        (isHovered || isSelected ? 1.3 : 1);

      // Node shadow / glow
      ctx.beginPath();
      ctx.arc(proj.screenX, proj.screenY, radius + 2, 0, Math.PI * 2);
      ctx.fillStyle = isSelected
        ? isDark
          ? "rgba(94, 106, 210, 0.45)"
          : "rgba(26, 115, 232, 0.25)"
        : isHovered
        ? isDark
          ? "rgba(130, 143, 255, 0.35)"
          : "rgba(26, 115, 232, 0.15)"
        : isDark
        ? "rgba(0, 0, 0, 0.5)"
        : "rgba(0, 0, 0, 0.08)";
      ctx.fill();

      // Node circle
      ctx.beginPath();
      ctx.arc(proj.screenX, proj.screenY, radius, 0, Math.PI * 2);
      ctx.fillStyle = typeColors[node.type] || (isDark ? "#8A8F98" : "#5F6368");
      ctx.fill();

      // Node border ring
      ctx.strokeStyle = isSelected
        ? isDark
          ? "#828FFF"
          : "#1A73E8"
        : isHovered
        ? isDark
          ? "#F7F8F8"
          : "#202124"
        : isDark
        ? "#23252A"
        : "#DADCE0";
      ctx.lineWidth = isSelected ? 2.5 : isHovered ? 2 : 1;
      ctx.stroke();

      // Draw label
      const shouldDrawLabel =
        node.type === "root" ||
        node.type === "entry" ||
        node.type === "dir" ||
        mostImported.has(node.id) ||
        isHovered ||
        isSelected ||
        distance < 300;

      if (shouldDrawLabel) {
        ctx.font = isHovered || isSelected ? "bold 11px Roboto Mono, monospace" : "10px Roboto Mono, monospace";
        ctx.fillStyle = isSelected
          ? isDark
            ? "#828FFF"
            : "#1A73E8"
          : isHovered
          ? isDark
            ? "#F7F8F8"
            : "#202124"
          : isDark
          ? "#8A8F98"
          : "#5F6368";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(node.name, proj.screenX, proj.screenY + radius + 4);
      }
    });

    // High-contrast interactive cursor reticle so pointer location stays clear over white & dark backgrounds
    if (pointerPos) {
      const reticleColor = isDark ? "#828FFF" : "#1A73E8";
      const reticleOutline = isDark ? "rgba(1, 1, 2, 0.85)" : "rgba(255, 255, 255, 0.9)";

      // Outer high-contrast halo + crisp ring around cursor
      ctx.save();
      ctx.beginPath();
      ctx.arc(pointerPos.x, pointerPos.y, hoveredNode ? 13 : 9, 0, Math.PI * 2);
      ctx.strokeStyle = reticleOutline;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pointerPos.x, pointerPos.y, hoveredNode ? 13 : 9, 0, Math.PI * 2);
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Subtle crosshair ticks for exact spatial tracking on light canvas
      const arm = hoveredNode ? 18 : 14;
      const gap = hoveredNode ? 10 : 6;
      ctx.strokeStyle = isDark ? "rgba(130, 143, 255, 0.45)" : "rgba(26, 115, 232, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pointerPos.x - arm, pointerPos.y);
      ctx.lineTo(pointerPos.x - gap, pointerPos.y);
      ctx.moveTo(pointerPos.x + gap, pointerPos.y);
      ctx.lineTo(pointerPos.x + arm, pointerPos.y);
      ctx.moveTo(pointerPos.x, pointerPos.y - arm);
      ctx.lineTo(pointerPos.x, pointerPos.y - gap);
      ctx.moveTo(pointerPos.x, pointerPos.y + gap);
      ctx.lineTo(pointerPos.x, pointerPos.y + arm);
      ctx.stroke();
      ctx.restore();
    }
  }, [displayNodes, visibleEdges, mostImported, hoveredNode, selectedNode, pointerPos, distance, is2DMode, project3D, viewFormat, theme, typeColors, isCanvasVisible, resizeTick]);

  // Mouse interaction: Hover & Drag
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (is2DMode || e.button === 2 || e.shiftKey) {
      setDragMode("pan");
    } else {
      setDragMode("orbit");
    }
    dragDistanceRef.current = 0;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      yaw,
      pitch,
      panX: pan.x,
      panY: pan.y
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    setPointerPos({ x: mouseX, y: mouseY });

    if (isDragging) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      dragDistanceRef.current = Math.max(dragDistanceRef.current, Math.hypot(dx, dy));

      if (dragMode === "pan") {
        setPan({
          x: dragStartRef.current.panX + dx,
          y: dragStartRef.current.panY + dy
        });
      } else {
        setYaw(dragStartRef.current.yaw + dx * 0.008);
        if (!is2DMode) {
          const newPitch = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, dragStartRef.current.pitch + dy * 0.008));
          setPitch(newPitch);
        }
      }
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    let closestNode: ArchitectureGraphNode | null = null;
    let minDistance = 16;

    for (const node of displayNodes) {
      const proj = project3D(node.x || 0, node.y || 0, node.z || 0, width, height);
      if (!proj.visible) continue;

      const dist = Math.hypot(proj.screenX - mouseX, proj.screenY - mouseY);
      if (dist < minDistance) {
        minDistance = dist;
        closestNode = node;
      }
    }

    setHoveredNode(closestNode);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleClick = () => {
    if (dragDistanceRef.current < 6 && hoveredNode) {
      setSelectedNode(hoveredNode);
    }
  };

  // Mobile Touch Gestures
  const touchStartRef = useRef<{ x: number; y: number; dist?: number }>({ x: 0, y: 0 });
  const lastTapRef = useRef<number>(0);

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      setIsDragging(true);
      dragStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        yaw,
        pitch,
        panX: pan.x,
        panY: pan.y
      };
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchStartRef.current.dist = Math.hypot(dx, dy);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (e.touches.length === 1 && isDragging) {
      const touch = e.touches[0];
      const dx = touch.clientX - dragStartRef.current.x;
      const dy = touch.clientY - dragStartRef.current.y;

      if (is2DMode) {
        setPan({
          x: dragStartRef.current.panX + dx,
          y: dragStartRef.current.panY + dy
        });
      } else {
        setYaw(dragStartRef.current.yaw + dx * 0.008);
        const newPitch = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, dragStartRef.current.pitch + dy * 0.008));
        setPitch(newPitch);
      }
    } else if (e.touches.length === 2 && touchStartRef.current.dist) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const newDist = Math.hypot(dx, dy);
      const delta = (touchStartRef.current.dist - newDist) * 1.5;
      setDistance((prev) => Math.max(140, Math.min(850, prev + delta)));
      touchStartRef.current.dist = newDist;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    setIsDragging(false);
    const now = Date.now();
    const isDoubleTap = now - lastTapRef.current < 320;
    lastTapRef.current = now;

    if (e.changedTouches.length === 1) {
      const touch = e.changedTouches[0];
      const moveDist = Math.hypot(touch.clientX - touchStartRef.current.x, touch.clientY - touchStartRef.current.y);
      if (moveDist < 10) {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const touchX = touch.clientX - rect.left;
        const touchY = touch.clientY - rect.top;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;

        let closestNode: ArchitectureGraphNode | null = null;
        let minDistance = 36; // Enlarged hit area for mobile fingertips
        for (const node of displayNodes) {
          const proj = project3D(node.x || 0, node.y || 0, node.z || 0, width, height);
          if (!proj.visible) continue;
          const dist = Math.hypot(proj.screenX - touchX, proj.screenY - touchY);
          if (dist < minDistance) {
            minDistance = dist;
            closestNode = node;
          }
        }
        if (closestNode) {
          setSelectedNode(closestNode);
          if (isDoubleTap) {
            // Double-tap to focus on node: switch to 2D, center pan & zoom in
            const focusScale = 500 / 280;
            setIs2DMode(true);
            setYaw(0);
            setPitch(0);
            setPan({ x: -(closestNode.x || 0) * focusScale, y: -(closestNode.y || 0) * focusScale });
            setDistance(280);
          }
        } else if (isDoubleTap) {
          // Double-tap on empty canvas: reset camera view
          setPan({ x: 0, y: 0 });
          setDistance(420);
          setYaw(0);
          setPitch(0);
        }
      }
    }
  };

  // Keyboard navigation for accessibility
  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (!is2DMode) setYaw((y) => y + 0.1);
      else setPan((p) => ({ ...p, x: p.x - 20 }));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (!is2DMode) setYaw((y) => y - 0.1);
      else setPan((p) => ({ ...p, x: p.x + 20 }));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!is2DMode) setPitch((p) => Math.min(Math.PI / 2.2, p + 0.1));
      else setPan((p) => ({ ...p, y: p.y - 20 }));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!is2DMode) setPitch((p) => Math.max(-Math.PI / 2.2, p - 0.1));
      else setPan((p) => ({ ...p, y: p.y + 20 }));
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setDistance((d) => Math.max(140, d - 40));
    } else if (e.key === "-") {
      e.preventDefault();
      setDistance((d) => Math.min(850, d + 40));
    } else if (e.key === "Escape") {
      setSelectedNode(null);
      setHoveredNode(null);
    } else if (e.key === "Enter" && hoveredNode) {
      setSelectedNode(hoveredNode);
    }
  };

  const selectedNodeRelations = useMemo(() => {
    if (!selectedNode) return { incoming: [], outgoing: [] };
    const incoming: ArchitectureGraphNode[] = [];
    const outgoing: ArchitectureGraphNode[] = [];

    graph.edges.forEach((edge) => {
      if (edge.target === selectedNode.id) {
        const srcNode = nodeById.get(edge.source);
        if (srcNode) incoming.push(srcNode);
      }
      if (edge.source === selectedNode.id) {
        const tgtNode = nodeById.get(edge.target);
        if (tgtNode) outgoing.push(tgtNode);
      }
    });

    return { incoming, outgoing };
  }, [selectedNode, graph.edges, nodeById]);

  return (
    <div className="space-y-3" ref={containerRef}>
      {/* Top Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-theme-surface border border-theme-border rounded-xl shadow-xs">
        {/* Search & Filter pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-44 sm:w-56">
            <Search className="w-3.5 h-3.5 text-theme-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search architecture nodes"
              placeholder="Search to focus on node..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowSearchResults(Boolean(e.target.value.trim()));
              }}
              onFocus={() => {
                if (searchQuery.trim()) setShowSearchResults(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filteredNodes.length > 0) {
                  focusNode(filteredNodes[0]);
                } else if (e.key === "Escape") {
                  setShowSearchResults(false);
                }
              }}
              className="w-full bg-theme-surface-alt border border-theme-border text-theme-text font-mono text-base sm:text-xs pl-8 pr-2.5 py-1.5 rounded-lg focus:outline-none focus:border-theme-blue"
            />
            {/* Search to focus suggestions dropdown */}
            {showSearchResults && searchQuery.trim() && (
              <div
                role="listbox"
                aria-label="Matching architecture nodes"
                className="absolute left-0 top-full mt-1 w-64 bg-theme-surface border border-theme-border rounded-lg shadow-xl z-50 max-h-48 overflow-y-auto divide-y divide-theme-border font-mono text-[11px]"
              >
                {filteredNodes.length === 0 ? (
                  <div className="p-2 text-theme-text-muted">No matching nodes.</div>
                ) : (
                  filteredNodes.slice(0, 6).map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      role="option"
                      aria-selected={selectedNode?.id === node.id}
                      onClick={() => focusNode(node)}
                      className="w-full text-left p-2 hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none cursor-pointer flex items-center justify-between group transition-colors"
                    >
                      <span className="text-theme-text group-hover:text-theme-blue-text truncate">{node.name}</span>
                      <span className="text-[10px] text-theme-text-muted shrink-0 ml-2">{TYPE_LABELS[node.type]}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Folder filter dropdown */}
          <select
            aria-label="Filter graph by top-level folder"
            value={selectedFolder}
            onChange={(e) => setSelectedFolder(e.target.value)}
            className="bg-theme-surface-alt border border-theme-border text-theme-text-muted hover:text-theme-text font-mono text-xs px-2.5 py-1.5 rounded-lg focus:outline-none focus:border-theme-blue cursor-pointer"
          >
            <option value="all">All Folders</option>
            {availableFolders.map((f) => (
              <option key={f} value={f}>
                {f}/
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 overflow-x-auto text-xs font-mono">
            {[
              { id: "all", label: "All" },
              { id: "entry", label: "Entry Points" },
              { id: "dir", label: "Modules" },
              { id: "route", label: "API Routes" },
              { id: "component", label: "Components" },
              { id: "test", label: "Tests" },
              { id: "config", label: "Configs" }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={filterType === tab.id}
                onClick={() => setFilterType(tab.id)}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  filterType === tab.id
                    ? "bg-theme-blue text-white font-medium"
                    : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text hover:bg-theme-border/20"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Show more / cap toggle */}
          {filteredNodes.length > NODE_CAP && (
            <button
              onClick={() => setShowAllNodes(!showAllNodes)}
              className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-theme-surface-alt text-theme-blue hover:text-theme-text border border-theme-border hover:border-theme-blue transition-colors cursor-pointer"
            >
              {showAllNodes
                ? `Showing All (${filteredNodes.length} modules)`
                : `Showing 50 of ${filteredNodes.length} modules (Show All)`}
            </button>
          )}
        </div>

        {/* View mode actions */}
        <div className="flex items-center gap-1.5 font-mono text-xs">
          <Button
            variant={viewFormat === "text-list" ? "primary" : "secondary"}
            size="sm"
            onClick={() => setViewFormat(viewFormat === "canvas" ? "text-list" : "canvas")}
            icon={viewFormat === "text-list" ? <Eye className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
            title="Toggle Accessible Text List Alternative"
          >
            {viewFormat === "text-list" ? "Graph View" : "Accessible List"}
          </Button>

          {viewFormat === "canvas" && (
            <>
              <Button
                variant={is2DMode ? "primary" : "secondary"}
                size="sm"
                onClick={toggle2D}
                icon={<Layers className="w-3.5 h-3.5" />}
                title="Toggle between 2D Planar and 3D Perspective map"
              >
                {is2DMode ? "2D Mode" : "3D Mode"}
              </Button>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDistance((d) => Math.max(140, d - 60))}
                icon={<ZoomIn className="w-3.5 h-3.5" />}
                aria-label="Zoom in architecture map"
                title="Zoom In"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDistance((d) => Math.min(850, d + 60))}
                icon={<ZoomOut className="w-3.5 h-3.5" />}
                aria-label="Zoom out architecture map"
                title="Zoom Out"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={handleResetCamera}
                icon={<RotateCcw className="w-3.5 h-3.5" />}
                aria-label="Reset camera view"
                title="Reset Camera View"
              />
            </>
          )}
        </div>
      </div>

      {/* Main Viewport: Canvas OR Accessible Text List Alternative */}
      {viewFormat === "text-list" ? (
        <div
          role="tree"
          aria-label="Repository Architecture Tree Structure"
          className="border border-theme-border rounded-xl bg-theme-surface p-5 h-[520px] overflow-y-auto space-y-3 font-mono text-xs shadow-xs"
        >
          <div className="pb-2 border-b border-theme-border flex items-center justify-between text-theme-text-muted">
            <span>Accessible Hierarchy Tree ({displayNodes.length} nodes)</span>
            <span className="text-[11px]">Navigate with Tab / Enter</span>
          </div>

          <div className="space-y-1.5">
            {displayNodes.map((node) => {
              const isSelected = selectedNode?.id === node.id;
              return (
                <div
                  key={node.id}
                  role="treeitem"
                  aria-selected={isSelected}
                  tabIndex={0}
                  onClick={() => setSelectedNode(node)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      setSelectedNode(node);
                    }
                  }}
                  className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors focus:outline-none focus:ring-1 focus:ring-theme-blue ${
                    isSelected
                      ? "bg-theme-blue/10 border border-theme-blue/40 text-theme-text font-medium"
                      : "bg-theme-surface-alt hover:bg-theme-border/20 border border-theme-border text-theme-text"
                  }`}
                  style={{ paddingLeft: `${Math.max(8, node.depth * 16)}px` }}
                >
                  <div className="flex items-center gap-2 truncate">
                    {node.type === "dir" ? (
                      <Folder className="w-3.5 h-3.5 text-theme-text-muted shrink-0" />
                    ) : (
                      <FileCode className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                    )}
                    <span className="font-medium truncate">{node.name}</span>
                    <span className="text-[10px] text-theme-text-muted truncate">{node.path}</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="neutral" size="sm">
                      {TYPE_LABELS[node.type]}
                    </Badge>
                    {node.path && (
                      <Link
                        href={
                          node.type === "dir"
                            ? buildExploreUrl({ dir: node.path })
                            : buildExploreUrl({ file: node.path })
                        }
                        onClick={(e) => e.stopPropagation()}
                        className="text-[11px] text-theme-blue-text hover:underline"
                      >
                        inspect →
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="relative border border-theme-border rounded-xl overflow-hidden bg-theme-surface h-[520px] shadow-xs">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Interactive architecture graph. Arrow keys pan/orbit, +/- zoom, Enter selects, Esc clears."
            tabIndex={0}
            onKeyDown={handleKeyDown}
            style={{
              cursor: isDragging
                ? HIGH_CONTRAST_GRAB_CURSOR
                : hoveredNode
                ? HIGH_CONTRAST_NODE_CURSOR
                : HIGH_CONTRAST_MOVE_CURSOR
            }}
            className="w-full h-full block focus:outline-none focus:ring-1 focus:ring-theme-blue"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => {
              setPointerPos(null);
              setHoveredNode(null);
              setIsDragging(false);
            }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onClick={handleClick}
            onContextMenu={(e) => e.preventDefault()}
          >
            <p className="text-xs text-theme-text-muted p-4">
              Interactive canvas is not supported in this environment. Please switch to the Accessible List view above.
            </p>
          </canvas>

          {/* Hover Tooltip */}
          {hoveredNode && !selectedNode && (
            <div className="absolute top-3 right-3 p-3 bg-theme-surface border border-theme-border rounded-xl shadow-xl font-mono text-xs space-y-1.5 max-w-xs pointer-events-none animate-fadeIn">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: typeColors[hoveredNode.type] }}
                />
                <span className="font-semibold text-theme-text truncate">
                  {hoveredNode.name}
                </span>
              </div>
              <p className="text-[11px] text-theme-text-muted truncate">
                {hoveredNode.path || "Repository Root"}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <Badge variant="neutral" size="sm">
                  {TYPE_LABELS[hoveredNode.type]}
                </Badge>
                {hoveredNode.language && (
                  <span className="text-[11px] text-theme-text font-medium">
                    {hoveredNode.language}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Selected Node Details Drawer / Mobile Bottom Sheet */}
          {selectedNode && (
            <>
              {/* Mobile backdrop scrim */}
              <div
                aria-hidden="true"
                onClick={() => setSelectedNode(null)}
                className="fixed inset-0 bg-black/40 z-30 sm:hidden"
              />
              <div
                role="dialog"
                aria-label={`${selectedNode.name} node details`}
                className="fixed sm:absolute bottom-16 sm:bottom-auto sm:top-3 left-0 sm:left-auto right-0 sm:right-3 w-full sm:w-80 bg-theme-surface border-t sm:border border-theme-border rounded-t-2xl sm:rounded-xl shadow-2xl font-mono text-xs p-4 space-y-3 max-h-[60vh] sm:max-h-[480px] overflow-y-auto z-40 pb-4"
              >
              {/* Mobile drag handle */}
              <div className="w-10 h-1 bg-theme-border rounded-full mx-auto -mt-1 mb-2 sm:hidden" />
              <div className="flex items-center justify-between border-b border-theme-border pb-2.5">
                <div className="flex items-center gap-2 truncate">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: typeColors[selectedNode.type] }}
                  />
                  <h3 className="font-semibold text-theme-text truncate text-xs">
                    {selectedNode.name}
                  </h3>
                </div>
                <button
                  onClick={() => setSelectedNode(null)}
                  className="flex items-center justify-center min-h-[36px] min-w-[36px] text-theme-text-muted hover:text-theme-text text-sm font-bold cursor-pointer"
                  aria-label="Close details"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] text-theme-text-muted uppercase block">
                  Repository Path
                </span>
                <p className="p-1.5 bg-theme-surface-alt border border-theme-border rounded text-theme-text break-all text-[11px]">
                  {selectedNode.path || "/ (Root)"}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-theme-text-muted block">Type</span>
                  <Badge variant="neutral" size="sm" className="mt-0.5">
                    {TYPE_LABELS[selectedNode.type]}
                  </Badge>
                </div>
                <div>
                  <span className="text-theme-text-muted block">Depth</span>
                  <span className="font-semibold text-theme-text mt-0.5 block">
                    Level {selectedNode.depth}
                  </span>
                </div>
              </div>

              {selectedNodeRelations.incoming.length > 0 && (
                <div className="space-y-1 pt-1">
                  <span className="text-[10px] text-theme-text-muted uppercase block">
                    Incoming Relations ({selectedNodeRelations.incoming.length})
                  </span>
                  <div className="max-h-24 overflow-y-auto divide-y divide-theme-border border border-theme-border rounded bg-theme-surface-alt">
                    {selectedNodeRelations.incoming.slice(0, 10).map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => setSelectedNode(rel)}
                        className="w-full text-left p-1.5 hover:bg-theme-surface focus:bg-theme-surface focus:outline-none cursor-pointer flex items-center justify-between text-[11px]"
                      >
                        <span className="text-theme-text truncate">{rel.name}</span>
                        <span className="text-[10px] text-theme-text-muted shrink-0 ml-2">view</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selectedNodeRelations.outgoing.length > 0 && (
                <div className="space-y-1 pt-1">
                  <span className="text-[10px] text-theme-text-muted uppercase block">
                    Outgoing Relations ({selectedNodeRelations.outgoing.length})
                  </span>
                  <div className="max-h-24 overflow-y-auto divide-y divide-theme-border border border-theme-border rounded bg-theme-surface-alt">
                    {selectedNodeRelations.outgoing.slice(0, 10).map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => setSelectedNode(rel)}
                        className="w-full text-left p-1.5 hover:bg-theme-surface focus:bg-theme-surface focus:outline-none cursor-pointer flex items-center justify-between text-[11px]"
                      >
                        <span className="text-theme-text truncate">{rel.name}</span>
                        <span className="text-[10px] text-theme-text-muted shrink-0 ml-2">view</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Architectural Module Brief (if directory) */}
              {selectedNode.type === "dir" && (
                <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1">
                  <span className="text-[10px] text-theme-text-muted uppercase block font-semibold">
                    Architectural Module Brief
                  </span>
                  <p className="text-theme-text font-sans text-xs leading-relaxed">
                    {summary?.keyModules?.find((m) => m.directory === selectedNode.path)?.description ||
                      "Module directory grouping related implementation targets."}
                  </p>
                  {summary?.keyModules?.find((m) => m.directory === selectedNode.path)?.fileCount !== undefined && (
                    <span className="text-[10px] text-theme-blue block font-mono">
                      {summary.keyModules.find((m) => m.directory === selectedNode.path)?.fileCount} tracked files in this module
                    </span>
                  )}
                </div>
              )}

              {selectedNode.path && (() => {
                const childFiles = graph.nodes.filter(
                  (n) => n.type !== "dir" && n.path && n.path.startsWith(`${selectedNode.path}/`)
                );
                const primaryChild = childFiles.find((c) => c.type === "entry") || childFiles[0];
                const exploreUrl =
                  selectedNode.type === "dir"
                    ? primaryChild
                      ? buildExploreUrl({ dir: selectedNode.path, file: primaryChild.path })
                      : buildExploreUrl({ dir: selectedNode.path })
                    : buildExploreUrl({ file: selectedNode.path });

                return (
                  <div className="space-y-2 pt-1">
                    {childFiles.length > 0 && selectedNode.type === "dir" && (
                      <div className="space-y-1">
                        <span className="text-[10px] text-theme-text-muted uppercase block font-semibold">
                          Files in this Module ({childFiles.length})
                        </span>
                        <div className="max-h-24 overflow-y-auto divide-y divide-theme-border border border-theme-border rounded bg-theme-surface-alt">
                          {childFiles.slice(0, 10).map((child) => (
                            <Link
                              key={child.id}
                              href={buildExploreUrl({ dir: selectedNode.path!, file: child.path! })}
                              className="p-1.5 hover:bg-theme-surface flex items-center justify-between text-[11px] group transition-colors"
                            >
                              <span className="text-theme-text group-hover:text-theme-blue-text truncate">
                                {child.name}
                              </span>
                              <span className="text-[10px] text-theme-text-muted group-hover:text-theme-text shrink-0 ml-2">
                                inspect →
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    <Link
                      href={exploreUrl}
                      className="w-full inline-flex items-center justify-center gap-2 h-8 px-3 rounded-lg bg-theme-blue hover:bg-theme-blue-hover text-white text-xs font-medium transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>
                        {selectedNode.type === "dir" ? "Open Module in Code Explorer →" : "Open in Code Explorer →"}
                      </span>
                    </Link>
                  </div>
                );
              })()}
              </div>
            </>
          )}
        </div>
      )}

      {viewFormat === "canvas" && (
        <p className="px-1 text-xs text-theme-text-muted">
          Drag to {is2DMode ? "move the map" : "turn it; hold Shift to move it"}. Scroll to zoom. The arrow keys work too.
        </p>
      )}

      {/* Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 bg-theme-surface border border-theme-border rounded-xl font-mono text-[11px] text-theme-text-muted shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-theme-text">Nodes:</span>
          {Object.entries(typeColors).map(([type, color]) => (
            <div key={type} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
              <span>{TYPE_LABELS[type as ArchitectureGraphNode["type"]] || type}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t sm:border-t-0 sm:border-l border-theme-border pt-1 sm:pt-0 sm:pl-3">
          <span className="font-semibold text-theme-text">Edges:</span>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-theme-border inline-block" />
            <span>Contains</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-theme-blue inline-block" />
            <span>Entry Path</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t border-dashed border-theme-green inline-block" />
            <span>Import Dependency</span>
          </div>
        </div>
      </div>
    </div>
  );
};
