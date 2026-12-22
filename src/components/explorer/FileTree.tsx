"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Folder, FolderOpen, FileCode, ChevronRight, ChevronDown, FolderMinus, FolderPlus, X } from "lucide-react";
import type { RepositoryFile } from "@repopilot/core";

interface FileNode {
  name: string;
  path: string;
  type: "tree" | "blob";
  children?: Map<string, FileNode>;
  file?: RepositoryFile;
}

interface FileTreeProps {
  files: RepositoryFile[];
  selectedPath: string | null;
  selectedDirectory?: string | null;
  onSelectFile: (file: RepositoryFile) => void;
  onSelectDirectory?: (dirPath: string) => void;
}

function sortNodes(children: Map<string, FileNode>): FileNode[] {
  return Array.from(children.values()).sort((a, b) => {
    if (a.type !== b.type) return a.type === "tree" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export const FileTree: React.FC<FileTreeProps> = ({
  files,
  selectedPath,
  selectedDirectory,
  onSelectFile,
  onSelectDirectory
}) => {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState("");
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Automatically expand all ancestor folders when selectedPath or selectedDirectory changes
  useEffect(() => {
    const pathToExpand = selectedPath || selectedDirectory;
    if (pathToExpand) {
      const parts = pathToExpand.split("/");
      const ancestors: string[] = [];
      for (let i = 1; i <= parts.length; i++) {
        ancestors.push(parts.slice(0, i).join("/"));
      }
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        ancestors.forEach((a) => next.add(a));
        return next;
      });
    }
  }, [selectedPath, selectedDirectory]);

  // Memoize hierarchical tree build from flat file list
  const { root, matchCount } = useMemo(() => {
    const treeRoot: FileNode = { name: "", path: "", type: "tree", children: new Map() };
    const needle = filterText.trim().toLowerCase();
    let count = 0;

    for (const file of files) {
      if (needle && !file.path.toLowerCase().includes(needle)) {
        continue;
      }
      count += 1;

      const parts = file.path.split("/");
      let current = treeRoot;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isFile = i === parts.length - 1 && file.type === "blob";
        const currentPath = parts.slice(0, i + 1).join("/");

        if (!current.children!.has(part)) {
          current.children!.set(part, {
            name: part,
            path: currentPath,
            type: isFile ? "blob" : "tree",
            children: isFile ? undefined : new Map(),
            file: isFile ? file : undefined
          });
        }
        current = current.children!.get(part)!;
      }
    }

    return { root: treeRoot, matchCount: count };
  }, [files, filterText]);

  const isFiltering = Boolean(filterText.trim());

  // Flat list of currently visible nodes for keyboard roving focus
  const visibleNodes = useMemo(() => {
    const list: Array<{ node: FileNode; depth: number; parentPath: string | null }> = [];
    const walk = (container: FileNode, depth: number, parentPath: string | null) => {
      if (!container.children) return;
      for (const child of sortNodes(container.children)) {
        list.push({ node: child, depth, parentPath });
        if (child.type === "tree" && (expandedFolders.has(child.path) || isFiltering)) {
          walk(child, depth + 1, child.path);
        }
      }
    };
    walk(root, 0, null);
    return list;
  }, [root, expandedFolders, isFiltering]);

  const toggleFolder = useCallback((path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const expandAll = () => {
    const allFolders = new Set<string>();
    for (const file of files) {
      const parts = file.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        allFolders.add(parts.slice(0, i).join("/"));
      }
    }
    setExpandedFolders(allFolders);
  };

  const collapseAll = () => {
    setExpandedFolders(new Set());
  };

  const focusNodePath = useCallback((path: string) => {
    setFocusedPath(path);
    const el = itemRefs.current.get(path);
    if (el) el.focus();
  }, []);

  const handleTreeKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    node: FileNode,
    parentPath: string | null
  ) => {
    const isFolder = node.type === "tree";
    const isExpanded = expandedFolders.has(node.path) || isFiltering;
    const idx = visibleNodes.findIndex((item) => item.node.path === node.path);

    switch (e.key) {
      case "ArrowDown": {
        e.preventDefault();
        if (idx >= 0 && idx < visibleNodes.length - 1) {
          focusNodePath(visibleNodes[idx + 1].node.path);
        }
        break;
      }
      case "ArrowUp": {
        e.preventDefault();
        if (idx > 0) {
          focusNodePath(visibleNodes[idx - 1].node.path);
        }
        break;
      }
      case "ArrowRight": {
        e.preventDefault();
        if (isFolder) {
          if (!isExpanded) {
            toggleFolder(node.path);
          } else if (idx >= 0 && idx < visibleNodes.length - 1 && visibleNodes[idx + 1].parentPath === node.path) {
            focusNodePath(visibleNodes[idx + 1].node.path);
          }
        }
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        if (isFolder && isExpanded && !isFiltering) {
          toggleFolder(node.path);
        } else if (parentPath) {
          focusNodePath(parentPath);
        }
        break;
      }
      case "Home": {
        e.preventDefault();
        if (visibleNodes.length > 0) {
          focusNodePath(visibleNodes[0].node.path);
        }
        break;
      }
      case "End": {
        e.preventDefault();
        if (visibleNodes.length > 0) {
          focusNodePath(visibleNodes[visibleNodes.length - 1].node.path);
        }
        break;
      }
      case "Enter": {
        e.preventDefault();
        if (isFolder) {
          if (onSelectDirectory) {
            onSelectDirectory(node.path);
          } else {
            toggleFolder(node.path);
          }
        } else if (node.file) {
          onSelectFile(node.file);
        }
        break;
      }
      case " ": {
        e.preventDefault();
        if (isFolder) {
          toggleFolder(node.path);
        } else if (node.file) {
          onSelectFile(node.file);
        }
        break;
      }
      default:
        break;
    }
  };

  const activeFocusTarget =
    focusedPath && visibleNodes.some((v) => v.node.path === focusedPath)
      ? focusedPath
      : selectedPath && visibleNodes.some((v) => v.node.path === selectedPath)
      ? selectedPath
      : visibleNodes[0]?.node.path || null;

  const renderNode = (
    node: FileNode,
    depth: number = 0,
    parentPath: string | null = null
  ): React.ReactNode => {
    const isFolder = node.type === "tree";
    const isExpanded = expandedFolders.has(node.path) || isFiltering;
    const isSelected = selectedPath === node.path;
    const isDirSelected = selectedDirectory === node.path;

    if (!node.name) {
      if (!node.children) return null;
      return sortNodes(node.children).map((child) => renderNode(child, 0, null));
    }

    return (
      <div key={node.path} role="none" className="select-none font-mono text-xs">
        <div
          ref={(el) => {
            if (el) itemRefs.current.set(node.path, el);
            else itemRefs.current.delete(node.path);
          }}
          role="treeitem"
          aria-expanded={isFolder ? isExpanded : undefined}
          aria-selected={isFolder ? isDirSelected : isSelected}
          aria-level={depth + 1}
          tabIndex={activeFocusTarget === node.path ? 0 : -1}
          onFocus={() => setFocusedPath(node.path)}
          onKeyDown={(e) => handleTreeKeyDown(e, node, parentPath)}
          onClick={() => {
            setFocusedPath(node.path);
            if (isFolder) {
              if (onSelectDirectory) {
                onSelectDirectory(node.path);
              } else {
                toggleFolder(node.path);
              }
            } else if (node.file) {
              onSelectFile(node.file);
            }
          }}
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          className={`flex items-center justify-between min-h-[44px] sm:min-h-[28px] py-1.5 sm:py-1 pr-2 rounded cursor-pointer transition-colors group focus:outline-none focus:ring-1 focus:ring-theme-blue ${
            isSelected
              ? "bg-theme-blue/10 text-theme-blue-text font-medium border-l-2 border-theme-blue"
              : isDirSelected
              ? "bg-theme-blue/5 text-theme-blue-text font-medium border-l-2 border-theme-blue/60"
              : "text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt"
          }`}
        >
          <div className="flex items-center gap-1 min-w-0">
            {isFolder ? (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFolder(node.path);
                  }}
                  className="p-1 -ml-1 rounded hover:bg-theme-surface text-theme-text-muted hover:text-theme-text shrink-0 cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
                {isExpanded ? (
                  <FolderOpen className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-theme-text-muted shrink-0" />
                )}
              </>
            ) : (
              <>
                <span className="w-5 shrink-0" aria-hidden="true" />
                <FileCode className="w-3.5 h-3.5 text-theme-text-muted group-hover:text-theme-blue shrink-0" />
              </>
            )}
            <span className="truncate">{node.name}</span>
          </div>

          {!isFolder && node.file?.size !== undefined && (
            <span className="text-[10px] text-theme-text-muted shrink-0 ml-2">
              {node.file.size > 1024
                ? `${(node.file.size / 1024).toFixed(1)}k`
                : `${node.file.size}b`}
            </span>
          )}
        </div>

        {isFolder && isExpanded && node.children && (
          <div role="group">
            {sortNodes(node.children).map((child) => renderNode(child, depth + 1, node.path))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-theme-surface border border-theme-border rounded-lg overflow-hidden shadow-xs">
      {/* Search Filter Header with Expand/Collapse buttons */}
      <div className="p-2.5 border-b border-theme-border bg-theme-surface-alt space-y-1.5">
        <div className="relative">
          <input
            type="text"
            aria-label="Filter repository files"
            placeholder="Filter files..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full bg-theme-surface border border-theme-border text-theme-text placeholder:text-theme-text-muted text-base sm:text-xs font-mono rounded pl-2.5 pr-7 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 focus:outline-none focus:border-theme-blue"
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText("")}
              aria-label="Clear file filter"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-theme-text-muted hover:text-theme-text cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono text-theme-text-muted pt-0.5">
          <span>
            {isFiltering ? `${matchCount} / ${files.length} matching` : `${files.length} items`}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={expandAll}
              className="min-h-[36px] sm:min-h-0 px-2 py-1 rounded hover:bg-theme-surface hover:text-theme-text transition-colors flex items-center gap-1 cursor-pointer"
              title="Expand all folders"
            >
              <FolderPlus className="w-3 h-3 text-theme-blue" />
              <span>Expand</span>
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={collapseAll}
              className="min-h-[36px] sm:min-h-0 px-2 py-1 rounded hover:bg-theme-surface hover:text-theme-text transition-colors flex items-center gap-1 cursor-pointer"
              title="Collapse all folders"
            >
              <FolderMinus className="w-3 h-3 text-theme-text-muted" />
              <span>Collapse</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Tree */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {files.length === 0 ? (
          <div className="p-6 text-center text-xs text-theme-text-muted font-mono">
            No files to display.
          </div>
        ) : matchCount === 0 ? (
          <div className="p-6 text-center text-xs text-theme-text-muted font-mono space-y-2">
            <p>No files matching &ldquo;{filterText.trim()}&rdquo;.</p>
            <button
              type="button"
              onClick={() => setFilterText("")}
              className="text-theme-blue-text hover:underline font-medium cursor-pointer"
            >
              Clear filter
            </button>
          </div>
        ) : (
          <div role="tree" aria-label="Repository file tree">
            {renderNode(root)}
          </div>
        )}
      </div>
    </div>
  );
};
