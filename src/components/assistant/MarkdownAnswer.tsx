"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Copy, Check, FileCode, ExternalLink, Network } from "lucide-react";
import type { SourceReference } from "@repopilot/core";

interface MarkdownAnswerProps {
  content: string;
  repoKey: string;
  commitSha?: string;
  onSelectCitation: (citation: SourceReference) => void;
}

const CITE_TAG_REGEX = /(\[[a-zA-Z0-9_\-./]+:\d+(?:-\d+)?(?:#[a-zA-Z0-9_$]+)?\])/g;
const EXPLORE_LINK_REGEX = /(\[\`[^`]+\`\]\(\/explore\?file=[^)]+\))/g;

export const MarkdownAnswer: React.FC<MarkdownAnswerProps> = ({
  content,
  repoKey,
  commitSha = "HEAD",
  onSelectCitation
}) => {
  const [copiedBlockIdx, setCopiedBlockIdx] = useState<number | null>(null);

  const renderInlineTokens = (text: string, keyPrefix: string): React.ReactNode[] => {
    // Split citations first
    const parts = text.split(CITE_TAG_REGEX);
    return parts.map((part, idx) => {
      const citeMatch = /^\[([a-zA-Z0-9_\-./]+):(\d+)(?:-(\d+))?(?:#([a-zA-Z0-9_$]+))?\]$/.exec(
        part
      );
      if (citeMatch) {
        const filePath = citeMatch[1];
        const startLine = parseInt(citeMatch[2], 10);
        const endLine = citeMatch[3] ? parseInt(citeMatch[3], 10) : startLine;
        const symbolName = citeMatch[4];
        return (
          <button
            key={`${keyPrefix}-cite-${idx}`}
            type="button"
            onClick={() =>
              onSelectCitation({
                repoKey,
                commitSha,
                filePath,
                startLine,
                endLine,
                codeSnippet: ""
              })
            }
            className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-theme-blue-surface border border-theme-blue/30 text-theme-blue hover:bg-theme-blue hover:text-white text-[11px] font-mono font-medium transition-colors cursor-pointer align-baseline"
            title={`Preview ${filePath} lines ${startLine}-${endLine}`}
          >
            <FileCode className="w-3 h-3 shrink-0" />
            <span>
              {filePath}:{startLine}
              {endLine !== startLine ? `-${endLine}` : ""}
              {symbolName ? `#${symbolName}` : ""}
            </span>
          </button>
        );
      }

      // Split explore links & inline markdown formatting
      const linkChunks = part.split(EXPLORE_LINK_REGEX);
      return linkChunks.map((chunk, lIdx) => {
        const exploreMatch = /^\[\`([^`]+)\`\]\((\/explore\?file=[^)]+)\)$/.exec(chunk);
        if (exploreMatch) {
          return (
            <Link
              key={`${keyPrefix}-exp-${idx}-${lIdx}`}
              href={exploreMatch[2]}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-theme-blue hover:underline text-[11px] font-mono font-medium"
            >
              <span>{exploreMatch[1]}</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </Link>
          );
        }

        // Bold + inline code + italics (handles nested **`code`** cleanly)
        const inlineParts = chunk.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
        return inlineParts.map((seg, sIdx) => {
          if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) {
            const inner = seg.slice(2, -2);
            if (inner.startsWith("`") && inner.endsWith("`") && inner.length > 2) {
              return (
                <code
                  key={`${keyPrefix}-bc-${idx}-${lIdx}-${sIdx}`}
                  className="px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-theme-blue font-mono font-semibold text-[11px]"
                >
                  {inner.slice(1, -1)}
                </code>
              );
            }
            return (
              <strong
                key={`${keyPrefix}-b-${idx}-${lIdx}-${sIdx}`}
                className="font-semibold text-theme-text"
              >
                {inner}
              </strong>
            );
          }
          if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
            return (
              <code
                key={`${keyPrefix}-c-${idx}-${lIdx}-${sIdx}`}
                className="px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-theme-blue font-mono text-[11px]"
              >
                {seg.slice(1, -1)}
              </code>
            );
          }
          if (seg.startsWith("*") && seg.endsWith("*") && seg.length > 2) {
            return (
              <em
                key={`${keyPrefix}-i-${idx}-${lIdx}-${sIdx}`}
                className="italic text-theme-text-muted"
              >
                {seg.slice(1, -1)}
              </em>
            );
          }
          return (
            <React.Fragment key={`${keyPrefix}-t-${idx}-${lIdx}-${sIdx}`}>{seg}</React.Fragment>
          );
        });
      });
    });
  };

  // Split fenced code blocks cleanly
  const blocks: Array<{ type: "code" | "prose"; lang?: string; text: string }> = [];
  const lines = content.split("\n");
  let inCode = false;
  let codeLang = "";
  let buffer: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inCode && trimmed.startsWith("```")) {
      if (buffer.length > 0) {
        blocks.push({ type: "prose", text: buffer.join("\n") });
        buffer = [];
      }
      inCode = true;
      codeLang = trimmed.slice(3).trim() || "text";
    } else if (inCode && trimmed === "```") {
      blocks.push({ type: "code", lang: codeLang, text: buffer.join("\n") });
      buffer = [];
      inCode = false;
      codeLang = "";
    } else {
      buffer.push(line);
    }
  }
  if (buffer.length > 0) {
    blocks.push({
      type: inCode ? "code" : "prose",
      lang: codeLang || "text",
      text: buffer.join("\n")
    });
  }

  return (
    <div className="space-y-3 text-sm text-theme-text leading-relaxed">
      {blocks.map((block, bIdx) => {
        if (block.type === "code") {
          const isMermaid = block.lang === "mermaid";
          return (
            <div
              key={`code-${bIdx}`}
              className="rounded-lg border border-theme-border bg-theme-code-bg overflow-hidden shadow-xs"
            >
              <div className="flex items-center justify-between px-3 py-1.5 bg-theme-surface-alt border-b border-theme-border text-[11px] font-mono text-theme-text-muted">
                <span className="flex items-center gap-1.5 font-semibold uppercase">
                  {isMermaid && <Network className="w-3.5 h-3.5 text-theme-blue" />}
                  {block.lang || "code"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(block.text);
                    setCopiedBlockIdx(bIdx);
                    setTimeout(() => setCopiedBlockIdx(null), 1800);
                  }}
                  className="inline-flex items-center gap-1 text-theme-blue hover:text-theme-text transition-colors cursor-pointer"
                >
                  {copiedBlockIdx === bIdx ? (
                    <Check className="w-3 h-3 text-theme-green" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedBlockIdx === bIdx ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <pre className="p-3.5 overflow-x-auto text-xs font-mono text-theme-code-text leading-relaxed">
                <code>{block.text}</code>
              </pre>
            </div>
          );
        }

        const proseLines = block.text.split("\n");
        return (
          <div key={`prose-${bIdx}`} className="space-y-1.5">
            {proseLines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1" />;

              if (trimmed.startsWith("### ")) {
                return (
                  <h3
                    key={lIdx}
                    className="text-sm font-bold text-theme-text pt-1.5 flex items-center gap-2"
                  >
                    {renderInlineTokens(trimmed.slice(4), `${bIdx}-${lIdx}`)}
                  </h3>
                );
              }
              if (trimmed.startsWith("#### ")) {
                return (
                  <h4
                    key={lIdx}
                    className="text-xs font-mono font-semibold uppercase tracking-wide text-theme-blue pt-1"
                  >
                    {renderInlineTokens(trimmed.slice(5), `${bIdx}-${lIdx}`)}
                  </h4>
                );
              }
              if (trimmed.startsWith("> ")) {
                return (
                  <blockquote
                    key={lIdx}
                    className="pl-3 py-1.5 pr-3 rounded-r-md border-l-2 border-theme-blue bg-theme-surface-alt text-xs text-theme-text-muted"
                  >
                    {renderInlineTokens(trimmed.slice(2), `${bIdx}-${lIdx}`)}
                  </blockquote>
                );
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 text-xs sm:text-[13px] pl-1">
                    <span className="text-theme-blue font-bold mt-0.5">•</span>
                    <div className="flex-1 break-words">
                      {renderInlineTokens(trimmed.replace(/^[-*]\s+/, ""), `${bIdx}-${lIdx}`)}
                    </div>
                  </div>
                );
              }
              const orderedMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
              if (orderedMatch) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 text-xs sm:text-[13px] pl-1">
                    <span className="font-mono font-semibold text-theme-blue shrink-0">
                      {orderedMatch[1]}
                    </span>
                    <div className="flex-1 break-words">
                      {renderInlineTokens(orderedMatch[2], `${bIdx}-${lIdx}`)}
                    </div>
                  </div>
                );
              }
              return (
                <p
                  key={lIdx}
                  className="text-xs sm:text-[13px] text-theme-text break-words leading-relaxed"
                >
                  {renderInlineTokens(line, `${bIdx}-${lIdx}`)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
