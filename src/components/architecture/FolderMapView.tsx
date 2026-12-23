"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, FileCode, Folder, Search } from "lucide-react";
import { buildFolderMap, startFolder, type FolderMapItem } from "@repopilot/analysis";
import type { SourceImports } from "@repopilot/core";

interface Props {
  imports: SourceImports;
  repoName: string;
  buildExploreUrl: (opts: { dir?: string; file?: string }) => string;
}

const BANDS: { id: FolderMapItem["band"]; title: string; hint: string }[] = [
  { id: "top", title: "Starts here", hint: "uses other code, little uses it" },
  { id: "middle", title: "In between", hint: "uses other code and is used by it" },
  { id: "base", title: "Shared", hint: "much of the code depends on it" },
  { id: "alone", title: "On its own", hint: "no imports found to or from it" }
];
/** Drawing every link hides all of them; pointing at a box shows the rest of its links. */
const DEFAULT_LINKS = 12;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export const FolderMapView: React.FC<Props> = ({ imports, repoName, buildExploreUrl }) => {
  const [open, setOpen] = useState(() => startFolder(imports));
  const [selected, setSelected] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const map = useMemo(() => buildFolderMap(imports, open), [imports, open]);

  const boardRef = useRef<HTMLDivElement>(null);
  const boxRefs = useRef(new Map<string, HTMLElement>());
  const [rects, setRects] = useState(new Map<string, { x: number; y: number; w: number; h: number }>());

  const measure = useCallback(() => {
    const board = boardRef.current?.getBoundingClientRect();
    if (!board) return;
    const next = new Map<string, { x: number; y: number; w: number; h: number }>();
    boxRefs.current.forEach((el, path) => {
      const r = el.getBoundingClientRect();
      next.set(path, { x: r.left - board.left, y: r.top - board.top, w: r.width, h: r.height });
    });
    setRects(next);
  }, []);

  useLayoutEffect(measure, [map, measure]);
  useEffect(() => {
    if (!boardRef.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(boardRef.current);
    return () => observer.disconnect();
  }, [measure]);

  const go = (folder: string, file: string | null = null) => {
    setOpen(folder);
    setSelected(file);
    setPointed(null);
    setShowHidden(false);
  };

  const active = pointed ?? selected;
  const bandOf = new Map(map.items.map((i) => [i.path, i.band]));
  const links = active
    ? map.links.filter((l) => l.from === active || l.to === active)
    : map.links.filter((l) => bandOf.get(l.from) !== bandOf.get(l.to)).slice(0, DEFAULT_LINKS);
  const near = new Set(links.flatMap((l) => [l.from, l.to]));

  const detail = useMemo(() => {
    const at = selected ? imports.files.indexOf(selected) : -1;
    if (at < 0) return null;
    return {
      usedBy: imports.edges.filter(([, to]) => to === at).map(([from]) => imports.files[from]),
      uses: imports.edges.filter(([from]) => from === at).map(([, to]) => imports.files[to])
    };
  }, [selected, imports]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? imports.files.filter((f) => f.toLowerCase().includes(q)).slice(0, 8) : [];
  }, [query, imports.files]);

  const segments = map.folder.split("/").filter(Boolean);
  const crumbs = ["", ...segments.map((_, i) => segments.slice(0, i + 1).join("/"))];

  return (
    <div className="border border-theme-border rounded-xl bg-theme-surface shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 border-b border-theme-border">
        <nav aria-label="Folder" className="flex flex-wrap items-center gap-1 text-xs font-mono min-w-0">
          {crumbs.map((path, i) => (
            <React.Fragment key={path || "root"}>
              {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-theme-text-muted" aria-hidden="true" />}
              <button
                type="button"
                onClick={() => go(path)}
                aria-current={i === crumbs.length - 1 ? "location" : undefined}
                className={`min-h-[36px] px-1.5 rounded cursor-pointer hover:underline ${
                  i === crumbs.length - 1 ? "font-semibold text-theme-text" : "text-theme-blue-text"
                }`}
              >
                {i === 0 ? repoName : path.split("/").pop()}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 text-theme-text-muted absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Find a file on the map"
            placeholder="Find a file"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && matches[0]) {
                go(parentOf(matches[0]), matches[0]);
                setQuery("");
              }
            }}
            className="w-full bg-theme-surface-alt border border-theme-border text-theme-text text-base sm:text-xs pl-8 pr-2.5 py-2 rounded-lg focus:outline-none focus:border-theme-blue"
          />
          {matches.length > 0 && (
            <ul className="absolute right-0 left-0 top-full mt-1 bg-theme-surface border border-theme-border rounded-lg shadow-xl z-20 py-1">
              {matches.map((f) => (
                <li key={f}>
                  <button
                    type="button"
                    onClick={() => {
                      go(parentOf(f), f);
                      setQuery("");
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-mono text-theme-text hover:bg-theme-surface-alt break-all cursor-pointer"
                  >
                    {f}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div ref={boardRef} className="relative p-4" data-testid="folder-map">
        <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
          <defs>
            <marker
              id="map-arrow"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerUnits="userSpaceOnUse"
              markerWidth="9"
              markerHeight="9"
              orient="auto-start-reverse"
            >
              <path d="M0 0L8 4L0 8z" fill={active ? "var(--color-blue)" : "var(--color-text-muted)"} />
            </marker>
          </defs>
          {links.map((l) => {
            const a = rects.get(l.from);
            const b = rects.get(l.to);
            if (!a || !b) return null;
            const down = b.y >= a.y + a.h;
            const up = b.y + b.h <= a.y;
            const x1 = a.x + a.w / 2;
            const x2 = b.x + b.w / 2;
            const y1 = up ? a.y : a.y + a.h;
            const y2 = down ? b.y : b.y + b.h;
            const bend = down || up ? (y2 - y1) / 2 : 26;
            return (
              <path
                key={`${l.from} ${l.to}`}
                d={`M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${down || up ? y2 - bend : y2 + bend} ${x2} ${y2}`}
                fill="none"
                stroke={active ? "var(--color-blue)" : "var(--color-text-muted)"}
                strokeOpacity={active ? 0.9 : 0.4}
                strokeWidth={Math.min(4, 1 + Math.log2(l.count))}
                markerEnd="url(#map-arrow)"
              />
            );
          })}
        </svg>

        {BANDS.map(({ id, title, hint }) => {
          const items = map.items.filter((i) => i.band === id);
          if (items.length === 0) return null;
          return (
            <section key={id} aria-label={title} className="mb-8 last:mb-0">
              <h3 className="relative w-fit bg-theme-surface pr-2 text-xs text-theme-text-muted mb-2">
                <span className="font-semibold text-theme-text">{title}</span>: {hint}
              </h3>
              <ul className="flex flex-wrap gap-3">
                {items.map((item) => {
                  const Icon = item.kind === "folder" ? Folder : FileCode;
                  return (
                    <li key={item.path}>
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) boxRefs.current.set(item.path, el);
                          else boxRefs.current.delete(item.path);
                        }}
                        onMouseEnter={() => setPointed(item.path)}
                        onMouseLeave={() => setPointed(null)}
                        onFocus={() => setPointed(item.path)}
                        onBlur={() => setPointed(null)}
                        onClick={() =>
                          item.kind === "folder"
                            ? go(item.path)
                            : setSelected(item.path === selected ? null : item.path)
                        }
                        aria-pressed={item.kind === "file" ? item.path === selected : undefined}
                        className={`relative text-left px-3 py-2 min-h-[44px] rounded-lg border bg-theme-surface cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue ${
                          item.path === active ? "border-theme-blue" : "border-theme-border hover:border-theme-blue"
                        }`}
                      >
                        <span
                          className={
                            active && !near.has(item.path) && item.path !== active ? "block opacity-40" : "block"
                          }
                        >
                          <span className="flex items-center gap-1.5 font-mono text-[13px] font-medium text-theme-text">
                            <Icon className="w-3.5 h-3.5 text-theme-blue shrink-0" aria-hidden="true" />
                            {item.name}
                            {item.kind === "folder" && "/"}
                          </span>
                          <span className="block text-xs text-theme-text-muted mt-0.5">
                            {item.kind === "folder" ? `${plural(item.files, "file")}, ` : ""}used by {item.usedBy}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

        {map.hidden.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={showHidden}
              onClick={() => setShowHidden(!showHidden)}
              className="relative min-h-[36px] text-xs text-theme-blue-text hover:underline cursor-pointer"
            >
              {showHidden ? "Hide" : "Show"} {map.hidden.length} more with fewer links
            </button>
            {showHidden && (
              <ul className="relative flex flex-wrap gap-x-4 gap-y-1 mt-2">
                {map.hidden.map((h) => (
                  <li key={h.path}>
                    <button
                      type="button"
                      onClick={() => (h.kind === "folder" ? go(h.path) : setSelected(h.path))}
                      className="min-h-[28px] font-mono text-xs text-theme-text hover:underline cursor-pointer"
                    >
                      {h.name}
                      {h.kind === "folder" && "/"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-theme-border p-4 text-xs" aria-live="polite">
        {selected && detail ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-[13px] font-semibold text-theme-text break-all">{selected}</h3>
              <Link
                href={buildExploreUrl({ file: selected })}
                className="text-theme-blue-text font-medium hover:underline"
              >
                Read the code
              </Link>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {(
                [
                  ["Used by", detail.usedBy],
                  ["Uses", detail.uses]
                ] as const
              ).map(([label, list]) => (
                <div key={label}>
                  <h4 className="font-semibold text-theme-text mb-1">
                    {label} {list.length}
                  </h4>
                  {list.length === 0 && <p className="text-theme-text-muted">Nothing in this repository</p>}
                  <ul className="max-h-48 overflow-y-auto">
                    {list.map((f) => (
                      <li key={f}>
                        <button
                          type="button"
                          onClick={() => go(parentOf(f), f)}
                          className="text-left py-1 font-mono text-theme-blue-text hover:underline break-all cursor-pointer"
                        >
                          {f}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-theme-text-muted">
            {imports.edges.length > 0
              ? "An arrow points from the code that imports to the code it needs. Open a folder to look inside, or pick a file to see what uses it."
              : "No imports could be read here. Links are available for JavaScript, TypeScript, Python, Go and Rust."}
          </p>
        )}
      </div>
    </div>
  );
};
