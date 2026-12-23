"use client";

import React, { useState, useEffect, useMemo, useRef, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  FolderTree,
  Bookmark,
  Folder,
  FileCode,
  ExternalLink,
  Code2,
  AlertCircle,
  Loader2,
  ChevronRight,
  Search,
  FileText,
  ArrowUpRight,
  Download,
  ShieldCheck,
  Share2,
  Check,
  CornerLeftUp,
  FolderOpen,
  Route
} from "lucide-react";
import dynamic from "next/dynamic";
import { useRepository } from "@/context/RepositoryContext";
import { FileTree } from "@/components/explorer/FileTree";
import { SymbolPanel, type SymbolPanelState } from "@/components/explorer/SymbolPanel";
import { InsightPanel, type InsightPanelState } from "@/components/explorer/InsightPanel";
import type { NameClick } from "@/components/ui/CodeViewer";

const CodeViewer = dynamic(
  () => import("@/components/ui/CodeViewer").then((m) => m.CodeViewer),
  {
    ssr: false,
    loading: () => (
      <div className="h-[400px] flex items-center justify-center border border-theme-border rounded-xl bg-theme-surface text-xs font-mono text-theme-text-muted gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-theme-blue" />
        <span>Loading code viewer...</span>
      </div>
    )
  }
);

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { RepositoryFile, IndexedSymbol } from "@repopilot/core";
import { extractSymbols, preloadGrammarForLanguage, onWasmStatusChange, type WasmState } from "@repopilot/indexer";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import { clientFetch } from "@/lib/api";
import { SaveSnapshotModal } from "@/components/modals/SaveSnapshotModal";
import { generateMarkdownReport, downloadMarkdownReport } from "@/lib/reportGenerator";
import { getIndexFromIndexedDB, saveIndexToIndexedDB } from "@/lib/browserIndexCache";
import { copyTextToClipboard } from "@/lib/clipboard";
import { findImpact, findReadingPath, findSymbol, positionOf, type SymbolPosition } from "@/lib/findSymbol";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getParentDirectory(filePath: string): string | null {
  const parts = filePath.split("/");
  if (parts.length <= 1) return null;
  return parts.slice(0, -1).join("/");
}

/** Files whose names can be looked up. */
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kts?|cpp|cc|cxx|hpp|h)$/i;

/** Tells one address of this page from another. */
const placeKey = (params: { get(name: string): string | null }) =>
  ["owner", "repo", "sha", "file", "line"].map((name) => params.get(name) ?? "").join("\0");

function ExploreContent() {
  const searchParams = useSearchParams();
  const fileParam = searchParams.get("file");
  const dirParam = searchParams.get("dir");
  const shaParam = searchParams.get("sha");
  const [cacheHit, setCacheHit] = useState<"indexeddb" | "server" | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [wasmState, setWasmState] = useState<WasmState>({ status: "idle", language: null });
  const initialLine = searchParams.get("line") ? parseInt(searchParams.get("line")!, 10) : undefined;
  const ownerParam = searchParams.get("owner");
  const repoParam = searchParams.get("repo");

  const { currentRepo, setCurrentRepo, files, setFiles, updateFileContent, setIsImportModalOpen, saveRecentRepo } = useRepository();

  const [selectedFile, setSelectedFile] = useState<RepositoryFile | null>(null);
  const [selectedDirectory, setSelectedDirectory] = useState<string | null>(dirParam || null);
  const [viewMode, setViewMode] = useState<"code" | "directory">(dirParam && !fileParam ? "directory" : "code");
  const [fileContent, setFileContent] = useState<string>("");
  const [symbols, setSymbols] = useState<IndexedSymbol[]>([]);
  const [loadingContent, setLoadingContent] = useState(false);
  const [loadingTree, setLoadingTree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirSearchQuery, setDirSearchQuery] = useState("");
  const [showAllSymbols, setShowAllSymbols] = useState(false);
  const [symbolPanel, setSymbolPanel] = useState<SymbolPanelState | null>(null);
  const [insightPanel, setInsightPanel] = useState<InsightPanelState | null>(null);
  const [highlightRange, setHighlightRange] = useState<[number, number] | undefined>(
    initialLine ? [initialLine, initialLine] : undefined
  );
  const [activeMobileTab, setActiveMobileTab] = useState<"tree" | "code">(
    fileParam || dirParam ? "code" : "tree"
  );
  const [skippedReport, setSkippedReport] = useState<{
    totalSkipped: number;
    tooLarge: number;
    binary: number;
    ignoredDirectory: number;
    overFileCap: number;
  } | null>(null);
  const [subfolderInput, setSubfolderInput] = useState("");
  const [filteringSubfolder, setFilteringSubfolder] = useState(false);
  const [subfolderNotice, setSubfolderNotice] = useState<string | null>(null);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [exportingAudit, setExportingAudit] = useState(false);

  // If query params specify owner & repo, auto-connect if different from currentRepo
  useEffect(() => {
    if (ownerParam && repoParam) {
      if (
        !currentRepo ||
        currentRepo.owner !== ownerParam ||
        currentRepo.repo !== repoParam ||
        (shaParam && currentRepo.selectedRevision !== shaParam)
      ) {
        saveRecentRepo({
          owner: ownerParam,
          repo: repoParam,
          fullName: `${ownerParam}/${repoParam}`,
          url: `https://github.com/${ownerParam}/${repoParam}`,
          defaultBranch: "main",
          selectedRevision: shaParam || undefined,
          stars: 0,
          forks: 0,
          openIssuesCount: 0
        });
      }
    }
  }, [ownerParam, repoParam, shaParam, currentRepo, saveRecentRepo]);

  // Load tree if repo is active but files are not in memory yet
  useEffect(() => {
    if (currentRepo && !currentRepo.isLocal && files.length === 0) {
      setLoadingTree(true);
      const effectiveSha = shaParam || currentRepo.selectedRevision;

      const fetchFromApi = (shaToFetch?: string) => {
        clientFetch("/api/github/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: currentRepo.url,
            sha: shaToFetch
          })
        })
          .then(async (res) => {
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              if (res.status === 429) {
                const wait = Number(data.retryAfter) || Number(res.headers.get("Retry-After")) || 20;
                throw new Error(
                  `Rate limit reached while loading uncached repo. Wait ${wait}s and click Retry below (cached repos load instantly).`
                );
              }
              throw new Error(data.error || `Failed to load repository tree (HTTP ${res.status}).`);
            }
            return data;
          })
          .then((data) => {
            setError(null);
            if (Array.isArray(data.tree)) {
              setFiles(data.tree);
              const commitSha = data.revision?.commitSha || data.repository?.selectedRevision;
              if (commitSha) {
                saveIndexToIndexedDB(currentRepo.owner, currentRepo.repo, commitSha, {
                  repository: data.repository || currentRepo,
                  tree: data.tree,
                  skippedReport: data.skippedReport
                });
              }
            }
            if (data.repository) {
              setCurrentRepo(data.repository);
            }
            if (data.skippedReport) {
              setSkippedReport(data.skippedReport);
            }
            if (data.cached) {
              setCacheHit("server");
            }
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : "Failed to load file tree.");
          })
          .finally(() => setLoadingTree(false));
      };

      if (effectiveSha) {
        getIndexFromIndexedDB(currentRepo.owner, currentRepo.repo, effectiveSha).then((cached) => {
          if (cached && cached.tree && cached.tree.length > 0) {
            setFiles(cached.tree);
            if (cached.repository) setCurrentRepo(cached.repository);
            if (cached.skippedReport) setSkippedReport(cached.skippedReport);
            setCacheHit("indexeddb");
            setLoadingTree(false);
          } else {
            fetchFromApi(effectiveSha);
          }
        });
      } else {
        fetchFromApi();
      }
    }
  }, [currentRepo, files.length, shaParam, setCurrentRepo, setFiles]);

  // Track WASM parser preloading status
  useEffect(() => {
    return onWasmStatusChange((state) => {
      setWasmState(state);
    });
  }, []);

  // Preload grammar when files arrive
  useEffect(() => {
    if (files.length > 0) {
      const languageCounts: Record<string, number> = {};
      for (const file of files) {
        if (file.language) {
          languageCounts[file.language] = (languageCounts[file.language] || 0) + 1;
        }
      }
      let topLang: string | null = null;
      let maxCount = 0;
      for (const [lang, count] of Object.entries(languageCounts)) {
        if (count > maxCount) {
          maxCount = count;
          topLang = lang;
        }
      }
      if (topLang) {
        preloadGrammarForLanguage(topLang).catch(() => {});
      }
    }
  }, [files]);

  // Handle file selection from URL query param
  const exploreStateRef = useRef({ selectedFile, selectedDirectory });
  exploreStateRef.current = { selectedFile, selectedDirectory };
  const loadFileRef = useRef<(file: RepositoryFile, line?: number) => Promise<void>>(async () => {});
  /** The address whose file is on screen, so it is opened once and not again when `files` changes. */
  const shownRef = useRef("");
  /** The line the reader was last on, which Back returns to. */
  const lineRef = useRef<number | undefined>(undefined);
  const loadCount = useRef(0);
  const lookupCount = useRef(0);

  useEffect(() => {
    if (fileParam && files.length > 0) {
      const cleanParam = fileParam.trim();
      const targetFile =
        files.find((f) => f.path === cleanParam) ||
        files.find((f) => f.path.toLowerCase() === cleanParam.toLowerCase()) ||
        (cleanParam.toLowerCase().includes("readme") ? findReadmeFile(files) : undefined);

      if (targetFile && shownRef.current !== placeKey(searchParams)) {
        shownRef.current = placeKey(searchParams);
        void loadFileRef.current(targetFile, initialLine);
      }
    } else if (dirParam && files.length > 0 && !exploreStateRef.current.selectedFile) {
      setSelectedDirectory(dirParam);
      setViewMode("directory");
    } else if (files.length > 0 && !exploreStateRef.current.selectedFile && !exploreStateRef.current.selectedDirectory) {
      const readme = findReadmeFile(files);
      if (readme) {
        void loadFileRef.current(readme);
      } else {
        const firstCode = files.find((f) => !f.isBinary && f.type === "blob");
        if (firstCode) void loadFileRef.current(firstCode);
      }
    }
  }, [fileParam, dirParam, files, searchParams, initialLine]);

  const loadFile = async (file: RepositoryFile, line?: number) => {
    const load = ++loadCount.current;
    lineRef.current = line;
    setSelectedFile(file);
    const parentDir = getParentDirectory(file.path);
    if (parentDir) {
      setSelectedDirectory(parentDir);
    }
    setViewMode("code");
    setActiveMobileTab("code");
    setHighlightRange(line ? [line, line] : undefined);
    setShowAllSymbols(false);
    setError(null);

    if (file.content) {
      setLoadingContent(false);
      setFileContent(file.content);
      extractSymbolsForFile(file.path, file.content, file.language);
      return;
    }

    if (currentRepo?.isLocal) {
      setFileContent(
        "// Local file content is held in browser memory only.\n// Re-open the local folder via Connect Repository if this session was reloaded."
      );
      setSymbols([]);
      return;
    }

    if (!currentRepo) return;

    setLoadingContent(true);
    try {
      const commitSha =
        currentRepo.selectedRevision ||
        shaParam ||
        currentRepo.defaultBranch ||
        "HEAD";

      const blobParam =
        file.sha && file.sha.trim() !== "" ? `&blobSha=${encodeURIComponent(file.sha.trim())}` : "";

      const res = await clientFetch(
        `/api/github/file?owner=${encodeURIComponent(currentRepo.owner)}&repo=${encodeURIComponent(
          currentRepo.repo
        )}&path=${encodeURIComponent(file.path)}&sha=${encodeURIComponent(commitSha)}${blobParam}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed to load file content (HTTP ${res.status})`);
      if (load !== loadCount.current) return;

      setFileContent(data.content);
      updateFileContent(file.path, data.content);
      extractSymbolsForFile(file.path, data.content, file.language);
    } catch (err) {
      if (load === loadCount.current) setError(err instanceof Error ? err.message : "Failed to fetch file content");
    } finally {
      if (load === loadCount.current) setLoadingContent(false);
    }
  };
  loadFileRef.current = loadFile;

  const addressOf = (path: string, line?: number) => {
    const params = new URLSearchParams();
    if (currentRepo && !currentRepo.isLocal) {
      params.set("owner", currentRepo.owner);
      params.set("repo", currentRepo.repo);
      const sha = currentRepo.selectedRevision || shaParam;
      if (sha) params.set("sha", sha);
    }
    params.set("file", path);
    if (line) params.set("line", String(line));
    return params;
  };

  /** Opens a file and gives it its own address, so Back returns to the file and line before it. */
  const handleFileSelect = (file: RepositoryFile, line?: number) => {
    const next = addressOf(file.path, line);
    if (selectedFile) window.history.replaceState(null, "", `/explore?${addressOf(selectedFile.path, lineRef.current)}`);
    if (`?${next}` !== window.location.search) window.history.pushState(null, "", `/explore?${next}`);
    shownRef.current = placeKey(next);
    void loadFile(file, line);
  };

  const openPlace = (place: { filePath: string; line?: number }) => {
    const file = files.find((f) => f.path === place.filePath);
    if (file) handleFileSelect(file, place.line);
  };

  const localContents = useMemo(
    () => (currentRepo?.isLocal ? new Map(files.flatMap((f) => (f.content ? [[f.path, f.content] as const] : []))) : undefined),
    [currentRepo?.isLocal, files]
  );

  const lookUp = async (name: string, position: SymbolPosition, jump = false) => {
    if (!currentRepo) return;
    const lookup = ++lookupCount.current;
    setInsightPanel(null);
    setSymbolPanel({ name, status: "loading" });
    try {
      const result = await findSymbol(currentRepo, position, localContents);
      if (lookup !== lookupCount.current) return;
      setSymbolPanel({ name, status: "done", result });
      const [definition] = result?.definitions ?? [];
      const isHere = definition?.filePath === position.file && definition.line === position.line;
      if (jump && result?.certain && definition && !isHere) openPlaceRef.current(definition);
    } catch (err) {
      if (lookup !== lookupCount.current) return;
      setSymbolPanel({ name, status: "error", message: err instanceof Error ? err.message : "This name could not be looked up." });
    }
  };
  // The lookup takes a moment, and the reader may have moved on by the time it answers
  const openPlaceRef = useRef(openPlace);
  openPlaceRef.current = openPlace;

  const handleNameClick = ({ name, line, column, jump }: NameClick) => {
    if (!selectedFile) return;
    lineRef.current = line;
    void lookUp(name, { file: selectedFile.path, line, column }, jump);
  };

  useEffect(() => {
    lookupCount.current++;
    setSymbolPanel(null);
    setInsightPanel(null);
  }, [currentRepo?.fullName]);

  const closePanel = () => {
    lookupCount.current++;
    setSymbolPanel(null);
    setInsightPanel(null);
  };

  const showInsight = async (kind: InsightPanelState["kind"]) => {
    if (!currentRepo) return;
    const file = kind === "impact" ? selectedFile?.path : undefined;
    const lookup = ++lookupCount.current;
    setSymbolPanel(null);
    setInsightPanel({ kind, file, status: "loading" });
    if (selectedFile) setViewMode("code");
    try {
      const done: InsightPanelState = file
        ? { kind, file, status: "done", impact: await findImpact(currentRepo, file, localContents) }
        : { kind, status: "done", path: await findReadingPath(currentRepo, localContents) };
      if (lookup !== lookupCount.current) return;
      setInsightPanel(done);
      const first = done.status === "done" ? done.path?.steps[0] : undefined;
      if (first) openPlaceRef.current({ filePath: first.filePath });
    } catch (err) {
      if (lookup !== lookupCount.current) return;
      setInsightPanel({ kind, file, status: "error", message: err instanceof Error ? err.message : "The repository could not be read." });
    }
  };

  const handleDirectorySelect = (dirPath: string) => {
    setSelectedDirectory(dirPath);
    setViewMode("directory");
    setDirSearchQuery("");
  };

  const extractSymbolsForFile = (filePath: string, content: string, language?: string) => {
    try {
      Promise.resolve(extractSymbols(filePath, content, language))
        .then((syms) => setSymbols(syms))
        .catch(() => setSymbols([]));
    } catch {
      setSymbols([]);
    }
  };

  const handleSymbolClick = (sym: IndexedSymbol) => {
    setHighlightRange([sym.startLine, sym.endLine]);
    lineRef.current = sym.startLine;
    const position = positionOf(fileContent, sym.filePath, sym.startLine, sym.name);
    if (position) void lookUp(sym.name, position);
  };

  const handleShareAnalysis = () => {
    if (!currentRepo) return;
    const url = new URL("/explore", window.location.origin);
    if (selectedFile) {
      url.search = addressOf(selectedFile.path, highlightRange?.[0]).toString();
    } else {
      url.searchParams.set("owner", currentRepo.owner);
      url.searchParams.set("repo", currentRepo.repo);
      if (currentRepo.selectedRevision) url.searchParams.set("sha", currentRepo.selectedRevision);
    }
    void copyTextToClipboard(url.toString()).then((ok) => {
      if (ok) {
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
      }
    });
  };

  const handleExportAudit = async () => {
    if (!currentRepo) return;
    setExportingAudit(true);
    try {
      const manifestFile = files.find(
        (f) =>
          f.path === "package.json" ||
          f.path === "requirements.txt" ||
          f.path === "go.mod" ||
          f.path === "Cargo.toml" ||
          f.path === "pyproject.toml"
      );
      let manifestContent = manifestFile?.content;
      if (manifestFile && !manifestContent && !currentRepo.isLocal) {
        const commitSha =
          currentRepo.selectedRevision ||
          shaParam ||
          currentRepo.defaultBranch ||
          "HEAD";
        const blobParam =
          manifestFile.sha && manifestFile.sha.trim() !== ""
            ? `&blobSha=${encodeURIComponent(manifestFile.sha.trim())}`
            : "";
        try {
          const res = await clientFetch(
            `/api/github/file?owner=${encodeURIComponent(currentRepo.owner)}&repo=${encodeURIComponent(
              currentRepo.repo
            )}&path=${encodeURIComponent(manifestFile.path)}&sha=${encodeURIComponent(commitSha)}${blobParam}`
          );
          if (res.ok) {
            const data = await res.json();
            if (typeof data.content === "string") {
              manifestContent = data.content;
              updateFileContent(manifestFile.path, data.content);
            }
          }
        } catch {
          // Proceed with tree-only audit if manifest fetch fails
        }
      }
      const summary = ArchitectureAnalyzer.analyze(files, manifestContent);
      const markdown = generateMarkdownReport(currentRepo, summary, files);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadMarkdownReport(`repopilot-audit-${currentRepo.repo}-${dateStr}.md`, markdown);
    } finally {
      setExportingAudit(false);
    }
  };

  const handleSubfolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentRepo || currentRepo.isLocal) return;
    setFilteringSubfolder(true);
    setSubfolderNotice(null);
    setError(null);
    try {
      const cleanSub = subfolderInput.trim();
      const res = await clientFetch("/api/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: currentRepo.url,
          sha: currentRepo.selectedRevision,
          subfolder: cleanSub || undefined
        })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(d.error || `Sub-folder ingest failed (HTTP ${res.status}).`);
      }
      if (Array.isArray(d.tree)) {
        setSelectedFile(null);
        setFileContent("");
        setSymbols([]);
        setSelectedDirectory(cleanSub || null);
        setFiles(d.tree);
        if (d.tree.length === 0) {
          setSubfolderNotice(
            cleanSub
              ? `No files matched sub-folder "${cleanSub}". Clear the field and submit to restore the full tree.`
              : "Repository returned 0 indexed files."
          );
        }
      }
      if (d.skippedReport) setSkippedReport(d.skippedReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to ingest sub-folder.");
    } finally {
      setFilteringSubfolder(false);
    }
  };

  const [dirViewType, setDirViewType] = useState<"hierarchical" | "flat">("hierarchical");
  const [dirSortBy, setDirSortBy] = useState<"name-asc" | "name-desc" | "size-desc" | "size-asc">("name-asc");

  // Active directory path ("" represents repository root)
  const activeDirectoryPath = selectedDirectory || "";

  // Parent directory of activeDirectoryPath ("" for root, null if already at root)
  const parentDirectoryPath = useMemo(() => {
    if (!activeDirectoryPath) return null;
    const lastSlash = activeDirectoryPath.lastIndexOf("/");
    if (lastSlash === -1) return ""; // Parent is root
    return activeDirectoryPath.slice(0, lastSlash);
  }, [activeDirectoryPath]);

  // All files under current directory (recursive)
  const currentDirFiles = useMemo(() => {
    if (!activeDirectoryPath) return files;
    const prefix = activeDirectoryPath + "/";
    return files.filter((f) => f.path === activeDirectoryPath || f.path.startsWith(prefix));
  }, [files, activeDirectoryPath]);

  // Hierarchical breakdown: Direct subfolders and Direct files in activeDirectoryPath
  const { directSubfolders, directFiles } = useMemo(() => {
    const prefix = activeDirectoryPath ? activeDirectoryPath + "/" : "";
    const foldersMap = new Map<string, { totalFiles: number; totalBytes: number }>();
    const fileList: RepositoryFile[] = [];

    for (const file of files) {
      if (activeDirectoryPath && !file.path.startsWith(prefix)) {
        continue;
      }
      const relative = activeDirectoryPath ? file.path.slice(prefix.length) : file.path;
      const slashIndex = relative.indexOf("/");

      if (slashIndex === -1) {
        fileList.push(file);
      } else {
        const folderName = relative.slice(0, slashIndex);
        const existing = foldersMap.get(folderName) || { totalFiles: 0, totalBytes: 0 };
        existing.totalFiles += 1;
        existing.totalBytes += (file.size || 0);
        foldersMap.set(folderName, existing);
      }
    }

    const folderList = Array.from(foldersMap.entries()).map(([name, data]) => ({
      name,
      fullPath: activeDirectoryPath ? `${activeDirectoryPath}/${name}` : name,
      totalFiles: data.totalFiles,
      totalBytes: data.totalBytes
    }));

    return { directSubfolders: folderList, directFiles: fileList };
  }, [files, activeDirectoryPath]);

  // Sorted and filtered hierarchical subfolders
  const filteredSubfolders = useMemo(() => {
    let list = [...directSubfolders];
    if (dirSearchQuery.trim()) {
      const q = dirSearchQuery.toLowerCase();
      list = list.filter((folder) => folder.name.toLowerCase().includes(q) || folder.fullPath.toLowerCase().includes(q));
    }
    list.sort((a, b) => {
      if (dirSortBy === "name-desc") return b.name.localeCompare(a.name);
      if (dirSortBy === "size-desc") return b.totalBytes - a.totalBytes;
      if (dirSortBy === "size-asc") return a.totalBytes - b.totalBytes;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [directSubfolders, dirSearchQuery, dirSortBy]);

  // Sorted and filtered direct files
  const filteredDirectFiles = useMemo(() => {
    let list = [...directFiles];
    if (dirSearchQuery.trim()) {
      const q = dirSearchQuery.toLowerCase();
      list = list.filter((file) => file.path.toLowerCase().includes(q));
    }
    list.sort((a, b) => {
      const nameA = a.path.split("/").pop() || a.path;
      const nameB = b.path.split("/").pop() || b.path;
      if (dirSortBy === "name-desc") return nameB.localeCompare(nameA);
      if (dirSortBy === "size-desc") return (b.size || 0) - (a.size || 0);
      if (dirSortBy === "size-asc") return (a.size || 0) - (b.size || 0);
      return nameA.localeCompare(nameB);
    });
    return list;
  }, [directFiles, dirSearchQuery, dirSortBy]);

  // Flat (all nested files) filtered list
  const filteredFlatFiles = useMemo(() => {
    let list = [...currentDirFiles];
    if (dirSearchQuery.trim()) {
      const q = dirSearchQuery.toLowerCase();
      list = list.filter((f) => f.path.toLowerCase().includes(q));
    }
    list.sort((a, b) => {
      const nameA = a.path.split("/").pop() || a.path;
      const nameB = b.path.split("/").pop() || b.path;
      if (dirSortBy === "name-desc") return nameB.localeCompare(nameA);
      if (dirSortBy === "size-desc") return (b.size || 0) - (a.size || 0);
      if (dirSortBy === "size-asc") return (a.size || 0) - (b.size || 0);
      return nameA.localeCompare(nameB);
    });
    return list;
  }, [currentDirFiles, dirSearchQuery, dirSortBy]);

  const dirLanguages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of currentDirFiles) {
      if (f.language) {
        counts.set(f.language, (counts.get(f.language) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [currentDirFiles]);

  const breadcrumbSegments = useMemo(() => {
    const segments: { label: string; fullPath: string; isFolder: boolean }[] = [];
    const activePath = viewMode === "directory" ? selectedDirectory : (selectedFile?.path || selectedDirectory);
    if (!activePath) return segments;

    const parts = activePath.split("/");
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      const isFolder = viewMode === "directory" ? true : (!selectedFile ? true : !isLast);
      segments.push({
        label: parts[i],
        fullPath: parts.slice(0, i + 1).join("/"),
        isFolder
      });
    }
    return segments;
  }, [selectedFile, selectedDirectory, viewMode]);

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto my-12 space-y-4 bg-theme-surface border-theme-border">
        <div className="w-12 h-12 rounded-xl bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto shadow-xs">
          <FolderTree className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-theme-text">No Repository Active</h1>
          <p className="text-xs text-theme-text-muted mt-1.5 leading-relaxed max-w-md mx-auto">
            Import a public GitHub repository or open a local folder to browse its file structure, inspect code line-by-line, and extract AST symbols with heuristic fallback.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center h-10 px-4 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-theme-text text-sm font-medium transition-colors"
          >
            Go Home
          </Link>
          <Button variant="primary" size="md" onClick={() => setIsImportModalOpen(true)}>
            Connect Repository
          </Button>
        </div>
      </Card>
    );
  }

  return (
    // On a phone the panel covers the lower half, so the page needs that much more to scroll
    <div className={`space-y-3 ${symbolPanel || insightPanel ? "max-md:pb-[45dvh]" : ""}`}>
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2.5 border-b border-theme-border gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <FolderTree className="w-4 h-4 text-theme-blue" />
          <h1 className="text-sm font-semibold text-theme-text font-mono">
            {currentRepo.owner}/{currentRepo.repo}
          </h1>
          {currentRepo.isLocal && (
            <Badge variant="success" size="sm">
              Local
            </Badge>
          )}
          <span className="text-xs text-theme-text-muted">·</span>
          <span className="text-xs font-mono text-theme-text-muted">
            {files.length} indexed files
          </span>
          <span className="text-xs text-theme-text-muted">·</span>
          <Link
            href={
              currentRepo.isLocal
                ? "/architecture"
                : `/architecture?owner=${encodeURIComponent(currentRepo.owner)}&repo=${encodeURIComponent(currentRepo.repo)}${currentRepo.selectedRevision ? `&sha=${encodeURIComponent(currentRepo.selectedRevision)}` : ""}`
            }
            className="text-xs font-medium text-theme-teal-text hover:underline flex items-center gap-1"
          >
            <span>2D/3D Map</span>
            <ArrowUpRight className="w-3 h-3" />
          </Link>
          <Link
            href="/assistant"
            className="text-xs font-medium text-theme-blue-text hover:underline flex items-center gap-1"
          >
            <span>Ask AI</span>
          </Link>
          <Link
            href="/debugging"
            className="text-xs font-medium text-theme-warning-text hover:underline flex items-center gap-1"
          >
            <span>Debug</span>
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Route className="w-3.5 h-3.5 text-theme-blue" />}
            onClick={() => void showInsight("path")}
          >
            Where to start
          </Button>

          <Button
            variant="ghost"
            size="sm"
            isLoading={exportingAudit}
            icon={<Download className="w-3.5 h-3.5 text-theme-blue" />}
            onClick={() => void handleExportAudit()}
            title="Download complete Markdown audit report"
          >
            Export Audit (.md)
          </Button>

          <Button
            variant="secondary"
            size="sm"
            icon={<Bookmark className="w-3.5 h-3.5 text-theme-blue" />}
            onClick={() => setIsSaveModalOpen(true)}
            title="Save workspace snapshot to local history"
          >
            Save Snapshot
          </Button>

          <Button
            variant="ghost"
            size="sm"
            icon={shareCopied ? <Check className="w-3.5 h-3.5 text-theme-green" /> : <Share2 className="w-3.5 h-3.5 text-theme-blue" />}
            onClick={handleShareAnalysis}
            title="Share pinned link to this analysis"
          >
            {shareCopied ? "Copied Link!" : "Share Analysis"}
          </Button>

          {selectedFile && !currentRepo.isLocal && (
            <a
              href={`${currentRepo.url}/blob/${currentRepo.selectedRevision || currentRepo.defaultBranch}/${selectedFile.path}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-mono text-theme-text-muted hover:text-theme-blue-text flex items-center gap-1 transition-colors"
            >
              <span>View on GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          {currentRepo.isLocal && (
            <span className="text-xs font-mono text-theme-green-text flex items-center gap-1 px-2 py-0.5 rounded bg-theme-green-surface border border-theme-green/30">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Local Memory</span>
            </span>
          )}
        </div>
      </div>

      {currentRepo.isLocal && files.length === 0 && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-theme-warning-surface border border-theme-yellow/30 text-xs font-mono text-theme-warning-text flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            This local repository is no longer cached in memory. Re-open the local folder to inspect its files.
          </span>
          <Button variant="secondary" size="sm" onClick={() => setIsImportModalOpen(true)}>
            Re-open Folder
          </Button>
        </div>
      )}

      {/* Skipped-Files Ingestion Report & Subfolder Picker */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 bg-theme-surface border border-theme-border rounded-lg text-xs shadow-xs">
        <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
          <span className="font-semibold text-theme-text">Ingestion Report:</span>
          <span className="text-theme-green-text font-medium">{files.length} indexed</span>
          {cacheHit && (
            <Badge variant="neutral" size="sm">
              {cacheHit === "indexeddb" ? "Browser Cache" : "Server Cache"}
            </Badge>
          )}
          <span className="text-theme-text-muted">·</span>
          <span className="text-theme-warning-text font-medium">
            {skippedReport ? skippedReport.totalSkipped : 0} skipped
          </span>
          <span className="text-theme-text-muted">
            ({skippedReport ? skippedReport.ignoredDirectory : 0} ignored dirs,{" "}
            {skippedReport ? skippedReport.binary : 0} binary,{" "}
            {skippedReport ? skippedReport.tooLarge : 0} over 512 KB,{" "}
            {skippedReport ? skippedReport.overFileCap : 0} over 1,500 cap)
          </span>

          {/* Tree-Sitter WASM Progress Indicator on slow networks */}
          {wasmState.status === "warming" && (
            <span className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-theme-blue-surface text-theme-blue-text font-medium text-[11px] animate-pulse">
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
              <span>Loading {wasmState.language || "AST"} WASM...</span>
            </span>
          )}
        </div>
        {!currentRepo.isLocal && (
          <form onSubmit={(e) => void handleSubfolderSubmit(e)} className="flex flex-wrap items-center gap-2">
            <label htmlFor="explore-subfolder-input" className="sr-only">
              Sub-folder path to ingest
            </label>
            <input
              id="explore-subfolder-input"
              type="text"
              placeholder="Pick sub-folder (e.g. packages/core)..."
              value={subfolderInput}
              onChange={(e) => setSubfolderInput(e.target.value)}
              className="bg-theme-surface-alt border border-theme-border rounded px-2.5 py-1 text-base sm:text-xs text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-blue font-mono min-w-[200px]"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={filteringSubfolder}
            >
              {filteringSubfolder ? <Loader2 className="w-3 h-3 animate-spin" /> : "Ingest Sub-folder"}
            </Button>
          </form>
        )}
      </div>

      {subfolderNotice && (
        <div
          role="status"
          className="px-3 py-2 rounded-lg bg-theme-warning-surface border border-theme-yellow/30 text-xs font-mono text-theme-warning-text"
        >
          {subfolderNotice}
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="flex md:hidden items-center p-1 rounded-lg bg-theme-surface-alt border border-theme-border gap-1 mb-2">
        <button
          onClick={() => setActiveMobileTab("tree")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-mono rounded-md transition-all ${
            activeMobileTab === "tree"
              ? "bg-theme-blue text-white font-semibold shadow-xs"
              : "text-theme-text-muted hover:text-theme-text"
          }`}
        >
          <FolderTree className="w-3.5 h-3.5" />
          <span>Files ({files.length})</span>
        </button>
        <button
          onClick={() => setActiveMobileTab("code")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-mono rounded-md transition-all ${
            activeMobileTab === "code"
              ? "bg-theme-blue text-white font-semibold shadow-xs"
              : "text-theme-text-muted hover:text-theme-text"
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>Viewer ({selectedFile?.path ? selectedFile.path.split("/").pop() : selectedDirectory || "Overview"})</span>
        </button>
      </div>

      {/* Explorer Dual-Pane Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:grid-rows-[minmax(0,1fr)] md:h-[calc(100dvh-210px)] min-h-[480px]">
        {/* Left Pane: File Tree */}
        <div className={`md:col-span-4 lg:col-span-3 h-full ${activeMobileTab === "tree" ? "block" : "hidden md:block"}`}>
          {loadingTree ? (
            <div className="h-full flex items-center justify-center border border-theme-border rounded-xl bg-theme-surface text-xs font-mono text-theme-text-muted gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-theme-blue" />
              <span>Fetching repository tree...</span>
            </div>
          ) : (
            <FileTree
              files={files}
              selectedPath={selectedFile?.path || null}
              selectedDirectory={selectedDirectory}
              onSelectFile={(file) => handleFileSelect(file)}
              onSelectDirectory={handleDirectorySelect}
            />
          )}
        </div>

        {/* Right Pane: Breadcrumbs + Mode Switcher + Content */}
        <div className={`md:col-span-8 lg:col-span-9 h-full flex flex-col space-y-2 overflow-hidden ${activeMobileTab === "code" ? "flex" : "hidden md:flex"}`}>
          {/* Breadcrumb Navigation Bar & Mode Switcher */}
          <div className="flex items-center justify-between px-3 py-2 bg-theme-surface border border-theme-border rounded-lg text-xs font-mono shrink-0 shadow-xs">
            {/* Clickable Breadcrumbs & Directions */}
            <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-theme-text-muted min-w-0">
              <button
                onClick={() => {
                  if (viewMode === "directory") {
                    handleDirectorySelect("");
                  } else {
                    setSelectedDirectory(null);
                    if (files.length > 0) {
                      const readme = findReadmeFile(files);
                      if (readme) {
                        handleFileSelect(readme);
                      }
                    }
                  }
                }}
                className={`hover:text-theme-text transition-colors shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  !selectedDirectory && (viewMode === "directory" || !selectedFile)
                    ? "text-theme-text font-bold"
                    : "text-theme-text-muted font-medium"
                }`}
                title="Go to repository root"
              >
                <Folder className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                <span>{currentRepo.repo}</span>
              </button>

              {breadcrumbSegments.map((seg, idx) => {
                const isLast = idx === breadcrumbSegments.length - 1;
                return (
                  <React.Fragment key={seg.fullPath}>
                    <ChevronRight className="w-3 h-3 text-theme-border shrink-0" />
                    <button
                      onClick={() => {
                        if (seg.isFolder) {
                          handleDirectorySelect(seg.fullPath);
                        } else {
                          const target = files.find((f) => f.path === seg.fullPath);
                          if (target) handleFileSelect(target);
                        }
                      }}
                      className={`truncate transition-colors cursor-pointer ${
                        isLast
                          ? "text-theme-text font-bold"
                          : "text-theme-text-muted hover:text-theme-blue font-medium"
                      }`}
                      title={seg.fullPath}
                    >
                      {seg.label}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>

            {/* View Mode Toggle (Directory vs Code) */}
            {files.length > 0 && (
              <div className="flex items-center gap-1 shrink-0 ml-3">
                <button
                  onClick={() => setViewMode("directory")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    viewMode === "directory"
                      ? "bg-theme-blue text-white shadow-xs font-semibold"
                      : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
                  }`}
                  title="View directory folders & files"
                >
                  <Folder className="w-3 h-3" />
                  <span>Directory ({currentDirFiles.length})</span>
                </button>
                <button
                  onClick={() => {
                    if (!selectedFile) {
                      const r = findReadmeFile(files) || files.find((f) => !f.isBinary && f.type === "blob");
                      if (r) handleFileSelect(r);
                    }
                    setViewMode("code");
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    viewMode === "code"
                      ? "bg-theme-blue text-white shadow-xs font-semibold"
                      : "bg-theme-surface-alt text-theme-text-muted hover:text-theme-text border border-theme-border"
                  }`}
                  title="View source code"
                >
                  <Code2 className="w-3 h-3" />
                  <span>Code {selectedFile ? `(${selectedFile.path.split("/").pop()})` : ""}</span>
                </button>
              </div>
            )}
          </div>

          {/* Mode 1: Perfected Directory & Sub-module Overview */}
          {viewMode === "directory" ? (
            <div className="flex-1 flex flex-col space-y-3 overflow-hidden bg-theme-surface border border-theme-border rounded-xl p-4 shadow-xs">
              {/* Directory Header Banner */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-theme-border gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-theme-blue shadow-xs shrink-0">
                    <FolderOpen className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-theme-text font-mono truncate max-w-md">
                        {activeDirectoryPath ? `/${activeDirectoryPath}` : `Root Directory (/)`}
                      </h2>
                      <Badge variant="neutral" size="sm" className="text-[10px] font-mono">
                        {dirViewType === "hierarchical" ? `${directSubfolders.length} folders, ${directFiles.length} files` : `${currentDirFiles.length} files`}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono text-theme-text-muted mt-0.5">
                      <span>{currentDirFiles.length} total files in this branch</span>
                      <span>·</span>
                      <span>{formatFileSize(currentDirFiles.reduce((acc, f) => acc + (f.size || 0), 0))}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {parentDirectoryPath !== null && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<CornerLeftUp className="w-3.5 h-3.5" />}
                      onClick={() => handleDirectorySelect(parentDirectoryPath)}
                    >
                      Up to {parentDirectoryPath ? `/${parentDirectoryPath.split("/").pop()}` : "Root"}
                    </Button>
                  )}
                  {findReadmeFile(currentDirFiles) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<FileText className="w-3.5 h-3.5 text-theme-blue" />}
                      onClick={() => {
                        const r = findReadmeFile(currentDirFiles);
                        if (r) handleFileSelect(r);
                      }}
                    >
                      View README
                    </Button>
                  )}
                  {selectedFile && (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Code2 className="w-3.5 h-3.5" />}
                      onClick={() => setViewMode("code")}
                    >
                      Inspect {selectedFile.path.split("/").pop()} →
                    </Button>
                  )}
                </div>
              </div>

              {/* Language Tags in this directory */}
              {dirLanguages.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-mono pb-1">
                  <span className="text-[11px] text-theme-text-muted uppercase font-semibold shrink-0">
                    Languages:
                  </span>
                  {dirLanguages.slice(0, 8).map(([lang, count]) => (
                    <Badge key={lang} variant="neutral" size="sm" className="text-[10px]">
                      {lang} ({count})
                    </Badge>
                  ))}
                </div>
              )}

              {/* In-folder Search & Arrangement Toolbar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                {/* Search Box */}
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-theme-text-muted" />
                  <input
                    type="text"
                    aria-label="Filter items in current directory"
                    placeholder={`Filter items in ${activeDirectoryPath ? `/${activeDirectoryPath}` : "root"}...`}
                    value={dirSearchQuery}
                    onChange={(e) => setDirSearchQuery(e.target.value)}
                    className="w-full bg-theme-surface-alt border border-theme-border rounded-lg pl-9 pr-3 py-1.5 text-base sm:text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-blue"
                  />
                </div>

                {/* Arrangement Controls: Hierarchy vs Flat & Sort By */}
                <div className="flex items-center gap-1.5 shrink-0 text-xs font-mono">
                  {/* View Style Toggle */}
                  <div className="flex items-center rounded-lg border border-theme-border bg-theme-surface-alt p-0.5">
                    <button
                      type="button"
                      aria-pressed={dirViewType === "hierarchical"}
                      onClick={() => setDirViewType("hierarchical")}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                        dirViewType === "hierarchical"
                          ? "bg-theme-surface text-theme-text shadow-xs border border-theme-border font-semibold"
                          : "text-theme-text-muted hover:text-theme-text"
                      }`}
                      title="Show direct folders and files"
                    >
                      Folders &amp; Files
                    </button>
                    <button
                      type="button"
                      aria-pressed={dirViewType === "flat"}
                      onClick={() => setDirViewType("flat")}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                        dirViewType === "flat"
                          ? "bg-theme-surface text-theme-text shadow-xs border border-theme-border font-semibold"
                          : "text-theme-text-muted hover:text-theme-text"
                      }`}
                      title="Show all nested files in this tree"
                    >
                      All Files ({currentDirFiles.length})
                    </button>
                  </div>

                  {/* Sort By Selector */}
                  <select
                    aria-label="Sort directory items"
                    value={dirSortBy}
                    onChange={(e) => setDirSortBy(e.target.value as any)}
                    className="bg-theme-surface-alt border border-theme-border rounded-lg px-2 py-1.5 text-[11px] font-mono text-theme-text focus:outline-none focus:border-theme-blue cursor-pointer"
                  >
                    <option value="name-asc">Sort: Name (A-Z)</option>
                    <option value="name-desc">Sort: Name (Z-A)</option>
                    <option value="size-desc">Sort: Size (Largest)</option>
                    <option value="size-asc">Sort: Size (Smallest)</option>
                  </select>
                </div>
              </div>

              {/* Directory Items Table */}
              <div className="flex-1 overflow-y-auto border border-theme-border rounded-lg bg-theme-surface">
                {dirViewType === "hierarchical" ? (
                  /* Hierarchical View: Folders First, then Direct Files */
                  (filteredSubfolders.length === 0 && filteredDirectFiles.length === 0) ? (
                    <div className="p-8 text-center text-xs font-mono text-theme-text-muted space-y-2">
                      <p>
                        {dirSearchQuery.trim()
                          ? `No files or folders found matching "${dirSearchQuery}" in this directory.`
                          : "This directory is empty."}
                      </p>
                      {dirSearchQuery.trim() && (
                        <button
                          type="button"
                          onClick={() => setDirSearchQuery("")}
                          className="text-theme-blue-text hover:underline cursor-pointer"
                        >
                          Clear search
                        </button>
                      )}
                    </div>
                  ) : (
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="bg-theme-surface-alt text-theme-text-muted text-[11px] border-b border-theme-border sticky top-0 z-10">
                        <tr>
                          <th className="py-2 px-3 font-medium">Name</th>
                          <th className="py-2 px-3 font-medium hidden sm:table-cell">Type / Language</th>
                          <th className="py-2 px-3 font-medium text-right hidden sm:table-cell">Items / Size</th>
                          <th className="py-2 px-3 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-theme-border">
                        {/* Parent Directory Link */}
                        {parentDirectoryPath !== null && !dirSearchQuery && (
                          <tr
                            tabIndex={0}
                            onClick={() => handleDirectorySelect(parentDirectoryPath)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleDirectorySelect(parentDirectoryPath);
                              }
                            }}
                            className="hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none cursor-pointer transition-colors bg-theme-surface-alt/40"
                          >
                            <td className="py-2.5 px-3" colSpan={3}>
                              <div className="flex items-center gap-2 text-theme-blue-text font-semibold">
                                <CornerLeftUp className="w-4 h-4 shrink-0" />
                                <span>.. (Go up to {parentDirectoryPath ? `/${parentDirectoryPath}` : "Root"})</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <span className="text-[11px] text-theme-blue-text font-medium hover:underline">
                                Up ↑
                              </span>
                            </td>
                          </tr>
                        )}

                        {/* Subdirectories Rows */}
                        {filteredSubfolders.map((folder) => (
                          <tr
                            key={folder.fullPath}
                            tabIndex={0}
                            onClick={() => handleDirectorySelect(folder.fullPath)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleDirectorySelect(folder.fullPath);
                              }
                            }}
                            className="hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none cursor-pointer transition-colors group"
                          >
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2">
                                <Folder className="w-4 h-4 text-theme-blue shrink-0 group-hover:scale-105 transition-transform" />
                                <span className="font-semibold text-theme-text group-hover:text-theme-blue-text transition-colors">
                                  {folder.name}
                                </span>
                                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-theme-blue/10 text-theme-blue-text border border-theme-blue/20">
                                  Folder
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-theme-text-muted hidden sm:table-cell">
                              Directory
                            </td>
                            <td className="py-2.5 px-3 text-theme-text-muted text-right hidden sm:table-cell">
                              <span>{folder.totalFiles} items</span>
                              <span className="text-theme-text-subtle ml-1.5">({formatFileSize(folder.totalBytes)})</span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDirectorySelect(folder.fullPath);
                                }}
                                className="text-[11px] text-theme-blue hover:underline font-semibold cursor-pointer inline-flex items-center gap-1"
                              >
                                <span>Open</span>
                                <span>→</span>
                              </button>
                            </td>
                          </tr>
                        ))}

                        {/* Direct Files Rows */}
                        {filteredDirectFiles.map((file) => {
                          const fileName = file.path.split("/").pop() || file.path;
                          const isCurrent = selectedFile?.path === file.path;
                          return (
                            <tr
                              key={file.path}
                              tabIndex={0}
                              onClick={() => handleFileSelect(file)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  handleFileSelect(file);
                                }
                              }}
                              className={`hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none cursor-pointer transition-colors group ${
                                isCurrent ? "bg-theme-blue/10" : ""
                              }`}
                            >
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <FileCode className="w-4 h-4 text-theme-text-muted group-hover:text-theme-blue shrink-0 transition-colors" />
                                  <span className={`font-medium ${isCurrent ? "text-theme-blue font-semibold" : "text-theme-text group-hover:text-theme-blue transition-colors"}`}>
                                    {fileName}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-theme-text-muted hidden sm:table-cell">
                                <span className="px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-[10px]">
                                  {file.language || "Plain Text"}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-theme-text-muted text-right hidden sm:table-cell">
                                {formatFileSize(file.size || 0)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFileSelect(file);
                                  }}
                                  className="text-[11px] text-theme-blue hover:underline font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <span>Inspect</span>
                                  <span>→</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )
                ) : (
                  /* Flat View: All Files in Tree */
                  filteredFlatFiles.length === 0 ? (
                    <div className="p-8 text-center text-xs font-mono text-theme-text-muted">
                      No files found matching &quot;{dirSearchQuery}&quot;.
                    </div>
                  ) : (
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="bg-theme-surface-alt text-theme-text-muted text-[11px] border-b border-theme-border sticky top-0 z-10">
                        <tr>
                          <th className="py-2 px-3 font-medium">Relative Path</th>
                          <th className="py-2 px-3 font-medium hidden sm:table-cell">Language</th>
                          <th className="py-2 px-3 font-medium text-right hidden sm:table-cell">Size</th>
                          <th className="py-2 px-3 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-theme-border">
                        {filteredFlatFiles.map((file) => {
                          const isCurrent = selectedFile?.path === file.path;
                          return (
                            <tr
                              key={file.path}
                              tabIndex={0}
                              onClick={() => handleFileSelect(file)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  handleFileSelect(file);
                                }
                              }}
                              className={`hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none cursor-pointer transition-colors group ${
                                isCurrent ? "bg-theme-blue/10" : ""
                              }`}
                            >
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <FileCode className="w-4 h-4 text-theme-text-muted group-hover:text-theme-blue shrink-0 transition-colors" />
                                  <span className={`font-medium ${isCurrent ? "text-theme-blue font-semibold" : "text-theme-text group-hover:text-theme-blue transition-colors"}`}>
                                    {file.path}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-theme-text-muted hidden sm:table-cell">
                                <span className="px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-[10px]">
                                  {file.language || "Plain Text"}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-theme-text-muted text-right hidden sm:table-cell">
                                {formatFileSize(file.size || 0)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFileSelect(file);
                                  }}
                                  className="text-[11px] text-theme-blue hover:underline font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <span>Inspect</span>
                                  <span>→</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )
                )}
              </div>
            </div>
          ) : (
            /* Mode 2: Code Viewer View */
            <div className="flex-1 flex flex-col space-y-2 overflow-hidden">
              {/* Symbols Definitions Quick Bar */}
              {symbols.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto py-1 px-3 bg-theme-surface border border-theme-border rounded-lg text-xs shrink-0 select-none shadow-xs">
                  <span className="text-[10px] font-mono text-theme-text-muted uppercase shrink-0 flex items-center gap-1 font-semibold">
                    <Code2 className="w-3 h-3 text-theme-blue" />
                    Symbols:
                  </span>
                  {(showAllSymbols ? symbols : symbols.slice(0, 15)).map((sym) => (
                    <button
                      key={sym.id}
                      onClick={() => handleSymbolClick(sym)}
                      className="px-2 py-0.5 rounded-[4px] bg-theme-surface-alt hover:bg-theme-surface border border-theme-border hover:border-theme-blue/40 text-[11px] font-mono text-theme-text-muted hover:text-theme-blue shrink-0 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      title={`${sym.signature || sym.name} (lines ${sym.startLine}-${sym.endLine}) [${sym.confidence || "heuristic"}]`}
                    >
                      <span className="text-theme-text-muted">{sym.kind[0]}</span>
                      <span>{sym.name}</span>
                      <span
                        className={`text-[9px] px-1 py-0.5 rounded font-sans uppercase font-medium ${
                          sym.confidence === "ast"
                            ? "bg-theme-blue/10 text-theme-blue-text border border-theme-blue/20"
                            : "bg-theme-surface border border-theme-border text-theme-text-muted"
                        }`}
                      >
                        {sym.confidence === "ast" ? "AST" : "heuristic"}
                      </span>
                    </button>
                  ))}
                  {symbols.length > 15 && !showAllSymbols && (
                    <button
                      type="button"
                      onClick={() => setShowAllSymbols(true)}
                      className="px-2 py-0.5 text-[11px] text-theme-blue-text hover:underline shrink-0 cursor-pointer"
                    >
                      Show {symbols.length - 15} more
                    </button>
                  )}
                </div>
              )}

              {selectedFile && !symbolPanel && !insightPanel && CODE_FILE.test(selectedFile.path) && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 shrink-0">
                  <p className="text-xs text-theme-text-muted">
                    Select a name in the code to see where it is defined and used.
                    <span className="hidden md:inline"> Ctrl or ⌘ + click goes to the definition.</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => void showInsight("impact")}
                    className="min-h-[40px] md:min-h-0 text-xs font-medium text-theme-blue-text hover:underline cursor-pointer"
                  >
                    What depends on this file?
                  </button>
                </div>
              )}

              {/* Main Code View Box */}
              <div className="flex-1 min-h-0 flex flex-col xl:flex-row gap-2">
                <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
                  {loadingContent ? (
                    <div className="h-full flex items-center justify-center border border-theme-border rounded-xl bg-theme-surface text-xs font-mono text-theme-text-muted gap-2 shadow-xs">
                      <Loader2 className="w-4 h-4 animate-spin text-theme-blue" />
                      <span>Loading file content...</span>
                    </div>
                  ) : error ? (
                    <div
                      role="alert"
                      className="h-full flex items-center justify-center border border-theme-red/30 rounded-xl bg-theme-danger-surface p-6 text-center text-xs font-mono text-theme-danger-text shadow-xs"
                    >
                      <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
                      <span>{error}</span>
                    </div>
                  ) : selectedFile ? (
                    <CodeViewer
                      code={fileContent}
                      filePath={selectedFile.path}
                      language={selectedFile.language}
                      highlightLines={highlightRange}
                      onNameClick={CODE_FILE.test(selectedFile.path) ? handleNameClick : undefined}
                      activeName={symbolPanel?.name}
                      maxHeight="100%"
                    />
                  ) : (
                    /* Welcoming Empty State */
                    <div className="h-full flex flex-col items-center justify-center border border-theme-border rounded-xl bg-theme-surface p-8 text-center space-y-4 shadow-xs">
                      <div className="w-12 h-12 rounded-xl bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-theme-blue shadow-xs">
                        <FileCode className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-theme-text font-mono">
                          Select a file or module
                        </h3>
                        <p className="text-xs text-theme-text-muted max-w-sm mt-1 leading-relaxed font-mono">
                          Browse the folder tree on the left, inspect code with AST symbol navigation, or open modules from the 2D/3D architecture graph.
                        </p>
                      </div>
                      {files.length > 0 && (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                          {findReadmeFile(files) && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                const r = findReadmeFile(files);
                                if (r) handleFileSelect(r);
                              }}
                            >
                              View README
                            </Button>
                          )}
                          <Link
                            href="/architecture"
                            className="inline-flex items-center justify-center h-8 px-3 rounded-lg bg-theme-blue hover:bg-theme-blue-hover text-white text-xs font-medium transition-colors"
                          >
                            Explore 2D/3D Architecture
                          </Link>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {symbolPanel && (
                  <SymbolPanel state={symbolPanel} currentFile={selectedFile?.path} onOpen={openPlace} onClose={closePanel} />
                )}
                {insightPanel && (
                  <InsightPanel
                    state={insightPanel}
                    currentFile={selectedFile?.path}
                    onOpen={(filePath) => openPlace({ filePath })}
                    onClose={closePanel}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <SaveSnapshotModal
        isOpen={isSaveModalOpen}
        onClose={() => setIsSaveModalOpen(false)}
        activeFile={selectedFile?.path}
        activeLine={highlightRange ? highlightRange[0] : undefined}
      />
    </div>
  );
}

function findReadmeFile(fileList: RepositoryFile[]): RepositoryFile | undefined {
  if (!fileList || fileList.length === 0) return undefined;
  return (
    fileList.find((f) => f.path.toLowerCase() === "readme.md") ||
    fileList.find((f) => {
      const p = f.path.toLowerCase();
      return p === "readme" || p === "readme.txt" || p.startsWith("readme.");
    }) ||
    fileList.find((f) => {
      const base = f.path.split("/").pop()?.toLowerCase();
      return base === "readme.md" || base === "readme" || base?.startsWith("readme.");
    }) ||
    fileList.find((f) => f.path.toLowerCase().includes("readme"))
  );
}

export default function ExplorePage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs font-mono text-theme-text-muted">
          Loading Code Explorer...
        </div>
      }
    >
      <ExploreContent />
    </Suspense>
  );
}
