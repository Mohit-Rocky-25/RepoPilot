"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Copy, Check, ZoomIn, ZoomOut } from "lucide-react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { tokenize, type TokenKind } from "@/lib/codeTokens";

export interface CodeViewerProps {
  code: string;
  filePath?: string;
  language?: string;
  highlightLines?: [number, number];
  onLineClick?: (line: number) => void;
  /** Makes the names in the code clickable. */
  onNameClick?: (click: NameClick) => void;
  /** Every place this name appears in the file is marked. */
  activeName?: string;
  maxHeight?: string;
  /** "container" scrolls the code only and never moves the page. */
  autoScroll?: boolean | "container";
}

const TOKEN_CLASS: Record<TokenKind, string> = {
  text: "text-theme-code-text",
  comment: "text-theme-code-comment italic",
  string: "text-theme-code-string",
  keyword: "text-theme-code-keyword font-medium",
  constant: "text-theme-code-number font-medium",
  number: "text-theme-code-number",
  type: "text-theme-code-type font-medium",
  call: "text-theme-code-fn"
};

export interface NameClick {
  name: string;
  /** Both 1-based. */
  line: number;
  column: number;
  /** Ctrl or Cmd was held: go straight to the definition. */
  jump: boolean;
}

const FONT_SIZES = [
  { label: "11px", codeClass: "text-[11px]", lineNumClass: "text-[10px]" },
  { label: "12px", codeClass: "text-xs", lineNumClass: "text-[11px]" },
  { label: "14px", codeClass: "text-sm", lineNumClass: "text-xs" },
  { label: "16px", codeClass: "text-base", lineNumClass: "text-sm" }
];

export const CodeViewer: React.FC<CodeViewerProps> = ({
  code,
  filePath,
  language,
  highlightLines,
  onLineClick,
  onNameClick,
  activeName,
  maxHeight = "500px",
  autoScroll = true
}) => {
  const [copied, setCopied] = useState(false);
  const [fontSizeIndex, setFontSizeIndex] = useState(1);
  const [flashHighlight, setFlashHighlight] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => (code ? code.split("\n").map((line) => tokenize(line, filePath)) : []), [code, filePath]);
  const fillContainer = maxHeight === "100%";

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const isHighlighted = (lineNum: number) => {
    if (!highlightLines) return false;
    return lineNum >= highlightLines[0] && lineNum <= highlightLines[1];
  };

  useEffect(() => {
    if (!autoScroll || !highlightLines || !highlightLines[0]) return;
    const targetLine = highlightLines[0];
    const rowEl = containerRef.current?.querySelector<HTMLElement>(
      `[data-code-line="${targetLine}"]`
    );
    if (rowEl && autoScroll === "container") {
      const box = containerRef.current!;
      const offset = rowEl.getBoundingClientRect().top - box.getBoundingClientRect().top;
      box.scrollTo({ top: box.scrollTop + offset - 40, behavior: "smooth" });
      return;
    }
    if (rowEl && typeof rowEl.scrollIntoView === "function") {
      rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashHighlight(true);
      const timer = window.setTimeout(() => setFlashHighlight(false), 1800);
      return () => window.clearTimeout(timer);
    }
  }, [autoScroll, highlightLines, code]);

  const handleCodeClick = (event: React.MouseEvent) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-name-column]");
    // Selecting text to copy it is not asking about a name
    if (!onNameClick || !target || window.getSelection()?.toString()) return;
    // On a phone the answer covers the lower half of the screen
    if (window.matchMedia("(max-width: 767px)").matches) {
      window.requestAnimationFrame(() => target.closest("tr")?.scrollIntoView({ behavior: "smooth", block: "center" }));
    }
    onNameClick({
      name: target.textContent ?? "",
      line: Number(target.closest<HTMLElement>("[data-code-line]")?.dataset.codeLine),
      column: Number(target.dataset.nameColumn),
      jump: event.ctrlKey || event.metaKey
    });
  };

  const currentFont = FONT_SIZES[fontSizeIndex];

  return (
    <div
      className={`w-full bg-theme-code-bg border border-theme-code-border rounded-lg overflow-hidden font-mono shadow-sm ${
        fillContainer ? "h-full flex flex-col" : ""
      }`}
    >
      {/* Matching dark header bar */}
      <div className="flex flex-wrap items-center justify-between px-3 sm:px-4 py-2 bg-theme-code-header-bg border-b border-theme-code-border text-theme-code-muted gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 truncate">
          <span className="font-medium text-theme-code-text truncate text-xs">
            {filePath || "Code Snippet"}
          </span>
          {language && (
            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-theme-code-bg border border-theme-code-border text-theme-code-muted shrink-0">
              {language}
            </span>
          )}
          <span className="text-theme-code-muted text-[11px] hidden sm:inline shrink-0 tabular-nums">
            {lines.length} lines
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-theme-code-bg border border-theme-code-border rounded-md px-1 py-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFontSizeIndex((prev) => Math.max(0, prev - 1))}
              disabled={fontSizeIndex === 0}
              aria-label="Decrease font size"
              title="Decrease font size"
              className="flex items-center justify-center min-w-[34px] min-h-[34px] sm:min-w-[28px] sm:min-h-[28px] rounded text-theme-code-muted hover:text-theme-code-text disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="text-[10px] text-theme-code-muted select-none w-7 text-center tabular-nums">
              {currentFont.label}
            </span>
            <button
              type="button"
              onClick={() =>
                setFontSizeIndex((prev) => Math.min(FONT_SIZES.length - 1, prev + 1))
              }
              disabled={fontSizeIndex === FONT_SIZES.length - 1}
              aria-label="Increase font size"
              title="Increase font size"
              className="flex items-center justify-center min-w-[34px] min-h-[34px] sm:min-w-[28px] sm:min-h-[28px] rounded text-theme-code-muted hover:text-theme-code-text disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 text-[11px] text-theme-code-muted hover:text-theme-code-text px-2.5 py-1 min-h-[36px] sm:min-h-0 rounded-md hover:bg-theme-code-bg transition-colors cursor-pointer"
            title="Copy code"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-theme-code-string" />
                <span className="text-theme-code-string font-medium">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Code viewport with sticky line numbers */}
      <div
        ref={containerRef}
        role="region"
        aria-label={filePath ? `Code viewer for ${filePath}` : "Code viewer"}
        tabIndex={0}
        className={`overflow-x-auto overflow-y-auto select-text code-scroll-container focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-code-fn ${
          fillContainer ? "flex-1 min-h-0" : ""
        }`}
        style={fillContainer ? undefined : { maxHeight }}
      >
        <table className="w-full border-collapse min-w-max">
          <tbody onClick={onNameClick ? handleCodeClick : undefined}>
            {lines.map((tokens, idx) => {
              const lineNum = idx + 1;
              const highlighted = isHighlighted(lineNum);
              return (
                <tr
                  key={lineNum}
                  id={`L${lineNum}`}
                  data-code-line={lineNum}
                  onClick={() => onLineClick?.(lineNum)}
                  className={`group transition-colors ${activeName ? "max-md:scroll-mb-[50dvh]" : ""} ${
                    onLineClick ? "cursor-pointer" : ""
                  } ${
                    highlighted
                      ? flashHighlight
                        ? "bg-theme-code-mark border-l-2 border-theme-code-fn"
                        : "bg-theme-code-line border-l-2 border-theme-code-fn"
                      : "hover:bg-white/5 border-l-2 border-transparent"
                  }`}
                >
                  <td
                    className={`sticky left-0 bg-theme-code-bg z-10 w-12 py-0.5 pr-3 pl-3 text-right select-none text-theme-code-muted group-hover:text-theme-code-text ${currentFont.lineNumClass} align-top font-mono border-r border-theme-code-border tabular-nums`}
                  >
                    {lineNum}
                  </td>
                  <td
                    className={`py-0.5 pr-4 pl-3 whitespace-pre font-mono leading-relaxed ${currentFont.codeClass}`}
                  >
                    {tokens.length === 0
                      ? " "
                      : tokens.map((t) => (
                          <span
                            key={t.column}
                            data-name-column={t.name && onNameClick ? t.column : undefined}
                            className={`${TOKEN_CLASS[t.kind]}${
                              t.name && onNameClick ? " cursor-pointer hover:underline underline-offset-2" : ""
                            }${t.name && t.text === activeName ? " bg-theme-code-mark rounded-[2px]" : ""}`}
                          >
                            {t.text}
                          </span>
                        ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
