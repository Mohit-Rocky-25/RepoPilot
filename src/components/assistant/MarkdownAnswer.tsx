"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Copy, Check, FileCode, ExternalLink, Network } from "lucide-react";
import type { SourceReference } from "@repopilot/core";
import { copyTextToClipboard } from "@/lib/clipboard";

interface MarkdownAnswerProps {
  content: string;
  repoKey: string;
  commitSha?: string;
  onSelectCitation: (citation: SourceReference) => void;
}

// Supports Next.js route segments like `[...nextauth]`, `(marketing)`, `@modal`, and `[[...slug]]`
const CITE_TAG_SOURCE =
  "\\[((?:\\[[^\\]\\r\\n]+\\]|[^\\s[\\]:])+)\\:(\\d+)(?:-(\\d+))?(?:#([a-zA-Z0-9_$]+))?\\]";
const CITE_TAG_SPLIT_REGEX = new RegExp(
  `(\\[(?:\\[[^\\]\\r\\n]+\\]|[^\\s[\\]:])+:\\d+(?:-\\d+)?(?:#[a-zA-Z0-9_$]+)?\\])`,
  "g"
);
const CITE_TAG_MATCH_REGEX = new RegExp(`^${CITE_TAG_SOURCE}$`);
const MARKDOWN_LINK_SPLIT_REGEX = /(\[[^\]\r\n]+\]\((?:\/(?!\/|\\)[^)\s]*|https:\/\/[^)\s]+)\))/g;
const MARKDOWN_LINK_MATCH_REGEX = /^\[([^\]\r\n]+)\]\(((?:\/(?!\/|\\)[^)\s]*|https:\/\/[^)\s]+))\)$/;

function isSafeRelativeHref(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\");
}

function isSafeHttpsHref(href: string): boolean {
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function splitTableCells(row: string): string[] {
  const cleaned = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  return cleaned.split("|").map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  const cells = splitTableCells(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export const MarkdownAnswer: React.FC<MarkdownAnswerProps> = ({
  content,
  repoKey,
  commitSha = "HEAD",
  onSelectCitation
}) => {
  const [copiedBlockIdx, setCopiedBlockIdx] = useState<number | null>(null);

  const renderInlineTokens = (text: string, keyPrefix: string): React.ReactNode[] => {
    const parts = text.split(CITE_TAG_SPLIT_REGEX);
    return parts.map((part, idx) => {
      const citeMatch = CITE_TAG_MATCH_REGEX.exec(part);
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
            className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-theme-blue-surface border border-theme-blue/30 text-theme-blue-text hover:bg-theme-blue hover:text-white text-[11px] font-mono font-medium transition-colors cursor-pointer align-baseline"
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

      const linkChunks = part.split(MARKDOWN_LINK_SPLIT_REGEX);
      return linkChunks.map((chunk, lIdx) => {
        const linkMatch = MARKDOWN_LINK_MATCH_REGEX.exec(chunk);
        if (linkMatch) {
          const rawLabel = linkMatch[1];
          const href = linkMatch[2];
          const cleanLabel =
            rawLabel.startsWith("`") && rawLabel.endsWith("`") && rawLabel.length > 2
              ? rawLabel.slice(1, -1)
              : rawLabel;

          if (isSafeRelativeHref(href)) {
            return (
              <Link
                key={`${keyPrefix}-lnk-${idx}-${lIdx}`}
                href={href}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-theme-blue-text hover:underline text-[11px] font-mono font-medium"
              >
                <span>{cleanLabel}</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </Link>
            );
          }

          if (isSafeHttpsHref(href)) {
            return (
              <a
                key={`${keyPrefix}-ext-${idx}-${lIdx}`}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-theme-blue-text hover:underline font-medium"
              >
                <span>{cleanLabel}</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            );
          }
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
                  className="px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-theme-blue-text font-mono font-semibold text-[11px]"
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
                className="px-1.5 py-0.5 rounded bg-theme-surface-alt border border-theme-border text-theme-blue-text font-mono text-[11px]"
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
                    void copyTextToClipboard(block.text).then((ok) => {
                      if (ok) {
                        setCopiedBlockIdx(bIdx);
                        setTimeout(() => setCopiedBlockIdx(null), 1800);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1 text-theme-blue-text hover:text-theme-text transition-colors cursor-pointer"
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
        const nodes: React.ReactNode[] = [];
        let i = 0;

        while (i < proseLines.length) {
          const line = proseLines[i];
          const trimmed = line.trim();

          if (!trimmed) {
            nodes.push(<div key={`sp-${i}`} className="h-1" />);
            i += 1;
            continue;
          }

          // Horizontal rule
          if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
            nodes.push(<hr key={`hr-${i}`} className="border-theme-border my-2" />);
            i += 1;
            continue;
          }

          // Markdown table (header row + separator row + optional body rows)
          if (
            trimmed.includes("|") &&
            i + 1 < proseLines.length &&
            isTableSeparatorLine(proseLines[i + 1])
          ) {
            const headerCells = splitTableCells(trimmed);
            const bodyRows: string[][] = [];
            let j = i + 2;
            while (j < proseLines.length && proseLines[j].trim().includes("|")) {
              bodyRows.push(splitTableCells(proseLines[j]));
              j += 1;
            }
            nodes.push(
              <div
                key={`tbl-${i}`}
                className="overflow-x-auto rounded-lg border border-theme-border bg-theme-surface my-2"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-theme-surface-alt border-b border-theme-border">
                    <tr>
                      {headerCells.map((cell, cIdx) => (
                        <th
                          key={cIdx}
                          className="px-3 py-2 font-semibold text-theme-text border-r border-theme-border last:border-r-0"
                        >
                          {renderInlineTokens(cell, `${bIdx}-${i}-th-${cIdx}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-theme-border">
                    {bodyRows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-theme-surface-alt/50">
                        {headerCells.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-3 py-2 text-theme-text-muted border-r border-theme-border last:border-r-0 align-top"
                          >
                            {renderInlineTokens(row[cIdx] ?? "", `${bIdx}-${i}-tr-${rIdx}-${cIdx}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            i = j;
            continue;
          }

          if (trimmed.startsWith("# ")) {
            nodes.push(
              <h2 key={`h1-${i}`} className="text-base font-bold text-theme-text pt-2 border-b border-theme-border pb-1">
                {renderInlineTokens(trimmed.slice(2), `${bIdx}-${i}`)}
              </h2>
            );
            i += 1;
            continue;
          }
          if (trimmed.startsWith("## ")) {
            nodes.push(
              <h3 key={`h2-${i}`} className="text-sm font-bold text-theme-text pt-2">
                {renderInlineTokens(trimmed.slice(3), `${bIdx}-${i}`)}
              </h3>
            );
            i += 1;
            continue;
          }
          if (trimmed.startsWith("### ")) {
            nodes.push(
              <h4 key={`h3-${i}`} className="text-[13px] font-bold text-theme-text pt-1.5 flex items-center gap-2">
                {renderInlineTokens(trimmed.slice(4), `${bIdx}-${i}`)}
              </h4>
            );
            i += 1;
            continue;
          }
          if (trimmed.startsWith("#### ")) {
            nodes.push(
              <h5
                key={`h4-${i}`}
                className="text-xs font-mono font-semibold uppercase tracking-wide text-theme-blue-text pt-1"
              >
                {renderInlineTokens(trimmed.slice(5), `${bIdx}-${i}`)}
              </h5>
            );
            i += 1;
            continue;
          }
          if (trimmed.startsWith("> ")) {
            nodes.push(
              <blockquote
                key={`bq-${i}`}
                className="pl-3 py-1.5 pr-3 rounded-r-md border-l-2 border-theme-blue bg-theme-surface-alt text-xs text-theme-text-muted"
              >
                {renderInlineTokens(trimmed.slice(2), `${bIdx}-${i}`)}
              </blockquote>
            );
            i += 1;
            continue;
          }
          if (/^[-*]\s+/.test(trimmed)) {
            nodes.push(
              <div key={`ul-${i}`} className="flex items-start gap-2 text-xs sm:text-[13px] pl-1">
                <span className="text-theme-blue font-bold mt-0.5">•</span>
                <div className="flex-1 break-words">
                  {renderInlineTokens(trimmed.replace(/^[-*]\s+/, ""), `${bIdx}-${i}`)}
                </div>
              </div>
            );
            i += 1;
            continue;
          }
          const orderedMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
          if (orderedMatch) {
            nodes.push(
              <div key={`ol-${i}`} className="flex items-start gap-2 text-xs sm:text-[13px] pl-1">
                <span className="font-mono font-semibold text-theme-blue-text shrink-0">
                  {orderedMatch[1]}
                </span>
                <div className="flex-1 break-words">
                  {renderInlineTokens(orderedMatch[2], `${bIdx}-${i}`)}
                </div>
              </div>
            );
            i += 1;
            continue;
          }
          nodes.push(
            <p
              key={`p-${i}`}
              className="text-xs sm:text-[13px] text-theme-text break-words leading-relaxed"
            >
              {renderInlineTokens(line, `${bIdx}-${i}`)}
            </p>
          );
          i += 1;
        }

        return (
          <div key={`prose-${bIdx}`} className="space-y-1.5">
            {nodes}
          </div>
        );
      })}
    </div>
  );
};
