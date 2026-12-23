"use client";

import React, { useState, useEffect, useRef } from "react";
import { Copy, Check, ZoomIn, ZoomOut } from "lucide-react";
import { copyTextToClipboard } from "@/lib/clipboard";

export interface CodeViewerProps {
  code: string;
  filePath?: string;
  language?: string;
  highlightLines?: [number, number];
  onLineClick?: (line: number) => void;
  maxHeight?: string;
  /** "container" scrolls the code only and never moves the page. */
  autoScroll?: boolean | "container";
}

const TOKEN_REGEX =
  /(\/\/[^\n]*|\/\*.*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:import|export|from|const|let|var|function|return|if|else|switch|case|break|continue|default|for|while|do|try|catch|finally|throw|new|typeof|instanceof|async|await|yield|class|extends|interface|type|enum|implements|public|private|protected|readonly|static|as|is|in|of|def|elif|except|raise|with|lambda|pass|assert|func|package|struct|map|chan|go|defer|select|range|fn|mut|pub|use|mod|trait|impl|match|loop|crate|where)\b)|(\b(?:true|false|null|undefined|nil|None|True|False)\b)|(\b\d+(?:\.\d+)?\b)|(\b[A-Z][a-zA-Z0-9_]*\b)|([a-zA-Z_$][a-zA-Z0-9_$]*(?=\s*\())/g;

function renderHighlightedTokens(line: string): React.ReactNode {
  if (!line) return " ";

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  TOKEN_REGEX.lastIndex = 0;

  while ((match = TOKEN_REGEX.exec(line)) !== null) {
    const matchIndex = match.index;
    const matchText = match[0];

    if (matchIndex > lastIndex) {
      elements.push(
        <span key={`text-${lastIndex}`} className="text-theme-code-text">
          {line.substring(lastIndex, matchIndex)}
        </span>
      );
    }

    if (match[1]) {
      elements.push(
        <span key={`comm-${matchIndex}`} className="text-theme-code-comment italic">
          {matchText}
        </span>
      );
    } else if (match[2]) {
      elements.push(
        <span key={`str-${matchIndex}`} className="text-theme-code-string">
          {matchText}
        </span>
      );
    } else if (match[3]) {
      elements.push(
        <span key={`kw-${matchIndex}`} className="text-theme-code-keyword font-medium">
          {matchText}
        </span>
      );
    } else if (match[4]) {
      elements.push(
        <span key={`bool-${matchIndex}`} className="text-theme-code-number font-medium">
          {matchText}
        </span>
      );
    } else if (match[5]) {
      elements.push(
        <span key={`num-${matchIndex}`} className="text-theme-code-number">
          {matchText}
        </span>
      );
    } else if (match[6]) {
      elements.push(
        <span key={`type-${matchIndex}`} className="text-theme-code-type font-medium">
          {matchText}
        </span>
      );
    } else if (match[7]) {
      elements.push(
        <span key={`fn-${matchIndex}`} className="text-theme-code-fn">
          {matchText}
        </span>
      );
    }

    lastIndex = TOKEN_REGEX.lastIndex;
  }

  if (lastIndex < line.length) {
    elements.push(
      <span key={`text-${lastIndex}`} className="text-theme-code-text">
        {line.substring(lastIndex)}
      </span>
    );
  }

  return elements;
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
  maxHeight = "500px",
  autoScroll = true
}) => {
  const [copied, setCopied] = useState(false);
  const [fontSizeIndex, setFontSizeIndex] = useState(1);
  const [flashHighlight, setFlashHighlight] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lines = code ? code.split("\n") : [];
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
          <tbody>
            {lines.map((lineContent: string, idx: number) => {
              const lineNum = idx + 1;
              const highlighted = isHighlighted(lineNum);
              return (
                <tr
                  key={lineNum}
                  id={`L${lineNum}`}
                  data-code-line={lineNum}
                  onClick={() => onLineClick?.(lineNum)}
                  className={`group transition-colors ${
                    onLineClick ? "cursor-pointer" : ""
                  } ${
                    highlighted
                      ? flashHighlight
                        ? "bg-theme-code-fn/25 border-l-2 border-theme-code-fn"
                        : "bg-theme-code-fn/15 border-l-2 border-theme-code-fn"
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
                    {renderHighlightedTokens(lineContent)}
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
