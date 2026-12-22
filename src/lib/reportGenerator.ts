import type { ArchitectureSummary, RepositoryFile, RepositoryReference } from "@repopilot/core";
import { downloadTextFile } from "@/lib/download";

export interface CodebaseHealthScore {
  grade: "A+" | "A" | "B" | "C" | "D";
  score: number;
  maxScore: number;
  checks: {
    name: string;
    passed: boolean;
    reason: string;
  }[];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInlineMarkdown(escapedLine: string): string {
  // Extract inline code spans first so bold/italic transforms do not alter code tokens.
  const codeSpans: string[] = [];
  const withPlaceholders = escapedLine.replace(/`([^`]+)`/g, (_match, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  const formatted = withPlaceholders
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");

  return formatted.replace(/\u0000CODE(\d+)\u0000/g, (_match, idxStr: string) => {
    return codeSpans[Number(idxStr)] ?? "";
  });
}

function isTableSeparatorLine(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
}

function parseTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function parseTableAlignments(separatorLine: string): Array<"left" | "center" | "right"> {
  return parseTableCells(separatorLine).map((cell) => {
    const starts = cell.startsWith(":");
    const ends = cell.endsWith(":");
    if (starts && ends) return "center";
    if (ends) return "right";
    return "left";
  });
}

function convertMarkdownToSafeHtml(markdown: string): string {
  // Escape ALL untrusted HTML up front before any Markdown tag generation (prevents XSS).
  const lines = escapeHtml(markdown).replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(`<pre><code>${codeLines.join("\n")}</code></pre>`);
      continue;
    }

    // Horizontal rules
    if (/^-{3,}$/.test(trimmed)) {
      blocks.push("<hr />");
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // GFM tables
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableCells(trimmed);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;

      const bodyRows: string[] = [];
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
        const cells = parseTableCells(lines[i]);
        const rowHtml = headers
          .map((_h, colIdx) => {
            const align = alignments[colIdx] || "left";
            const cellValue = formatInlineMarkdown(cells[colIdx] ?? "");
            return `<td style="text-align:${align}">${cellValue}</td>`;
          })
          .join("");
        bodyRows.push(`<tr>${rowHtml}</tr>`);
        i++;
      }

      const headerHtml = headers
        .map((h, colIdx) => {
          const align = alignments[colIdx] || "left";
          return `<th style="text-align:${align}">${formatInlineMarkdown(h)}</th>`;
        })
        .join("");

      blocks.push(
        `<table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyRows.join("")}</tbody></table>`
      );
      continue;
    }

    // Unordered list items
    if (/^-\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^-\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^-\s+/, ""))}</li>`);
        i++;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Paragraphs
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^-{3,}$/.test(lines[i].trim()) &&
      !/^-\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(formatInlineMarkdown(lines[i].trim()));
      i++;
    }
    blocks.push(`<p>${paraLines.join("<br />")}</p>`);
  }

  return blocks.join("\n");
}

/**
 * Computes deterministic repository health score based on verified repository files.
 * Adheres strictly to Principle P-2 (Deterministic) and P-3 (Explainable).
 */
export function calculateHealthScore(
  files: RepositoryFile[],
  summary: ArchitectureSummary
): CodebaseHealthScore {
  const filePaths = new Set(files.map((f) => f.path.toLowerCase()));

  const hasTests = files.some(
    (f) =>
      /(^|\/)(tests?|__tests__|spec)\//i.test(f.path) ||
      /\.(test|spec)\.[a-z0-9]+$/i.test(f.path) ||
      /test_[^/]+\.py$/i.test(f.path)
  );

  const hasLicense =
    filePaths.has("license") ||
    filePaths.has("license.md") ||
    filePaths.has("license.txt");

  const hasReadme =
    filePaths.has("readme.md") ||
    filePaths.has("readme.txt") ||
    filePaths.has("readme");

  const hasGitignore = filePaths.has(".gitignore");

  const hasCI = files.some(
    (f) => f.path.startsWith(".github/workflows/") || f.path.startsWith(".gitlab-ci")
  );

  const hasManifest = summary.manifestFiles.length > 0;

  const checks = [
    {
      name: "Automated Test Suite",
      passed: hasTests,
      reason: hasTests
        ? "Identified automated test specifications or test directories."
        : "No automated unit or integration tests detected."
    },
    {
      name: "Open Source License",
      passed: hasLicense,
      reason: hasLicense
        ? "Explicit LICENSE file found in repository root."
        : "No root LICENSE file detected."
    },
    {
      name: "Documentation & Readme",
      passed: hasReadme,
      reason: hasReadme
        ? "README documentation file present."
        : "Missing root README documentation."
    },
    {
      name: "Version Control Hygiene (.gitignore)",
      passed: hasGitignore,
      reason: hasGitignore
        ? ".gitignore present to prevent accidental credential/build commits."
        : "No .gitignore found."
    },
    {
      name: "Continuous Integration (CI)",
      passed: hasCI,
      reason: hasCI
        ? "Automated CI workflow detected (.github/workflows)."
        : "No automated CI workflow configuration detected."
    },
    {
      name: "Project Manifest & Dependency Lock",
      passed: hasManifest,
      reason: hasManifest
        ? `Found ${summary.manifestFiles.length} project manifest/config files.`
        : "No standard package manifest detected."
    }
  ];

  const score = checks.filter((c) => c.passed).length;
  const maxScore = checks.length;

  let grade: CodebaseHealthScore["grade"] = "D";
  if (score === 6) grade = "A+";
  else if (score === 5) grade = "A";
  else if (score >= 4) grade = "B";
  else if (score >= 2) grade = "C";

  return { grade, score, maxScore, checks };
}

/**
 * Generates an exhaustive, GitHub-flavored Markdown audit report.
 */
export function generateMarkdownReport(
  repo: RepositoryReference,
  summary: ArchitectureSummary,
  files: RepositoryFile[]
): string {
  const timestamp = new Date().toISOString();
  const totalLines = files.reduce((acc, f) => acc + (f.lineCount || 0), 0);
  const health = calculateHealthScore(files, summary);

  const langMap = new Map<string, number>();
  for (const f of files) {
    if (f.language) {
      langMap.set(f.language, (langMap.get(f.language) || 0) + 1);
    }
  }

  const sortedLangs = Array.from(langMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const sourceDesc = repo.isLocal
    ? "Private Local In-Browser Workspace (Zero Network Upload)"
    : `GitHub Repository (${repo.url})`;

  const totalFilesDenom = Math.max(1, files.length);

  return `# RepoPilot: Architecture & Code Health Brief

**Target Repository:** \`${repo.fullName}\`  
**Source:** ${sourceDesc}  
**Primary Language:** ${summary.primaryLanguage}  
**Generated At:** ${timestamp}  
**Health Grade:** **${health.grade}** (${health.score}/${health.maxScore} checks passed)  

---

## 1. Executive Summary

| Metric | Value |
| :--- | :--- |
| **Total Tracked Files** | ${files.length.toLocaleString()} files |
| **Total Code Lines (Est.)** | ${totalLines > 0 ? totalLines.toLocaleString() + " lines" : "Calculated on blob fetch"} |
| **Primary Frameworks** | ${summary.detectedFrameworks.join(", ") || "Standard Library"} |
| **Identified Entry Points** | ${summary.entryPoints.length} files |
| **Identified Modules** | ${summary.keyModules.length} core directories |
| **Manifests & Configs** | ${summary.manifestFiles.join(", ") || "None"} |

---

## 2. Codebase Health & Hygiene Scorecard

**Overall Quality Grade:** **${health.grade}** (${health.score} of ${health.maxScore} checks passing)

| Inspection Area | Status | Evidence & Rationale |
| :--- | :---: | :--- |
${health.checks
  .map(
    (c) =>
      `| **${c.name}** | ${c.passed ? "✅ PASS" : "⚠️ MISSING"} | ${c.reason} |`
  )
  .join("\n")}

---

## 3. Technology & Language Distribution

| Language | Files Count | Share |
| :--- | :---: | :---: |
${sortedLangs
  .map(([lang, count]) => {
    const pct = ((count / totalFilesDenom) * 100).toFixed(1);
    return `| **${lang}** | ${count} | ${pct}% |`;
  })
  .join("\n")}

---

## 4. Application Entry Points & Critical Paths

${
  summary.entryPoints.length > 0
    ? summary.entryPoints.map((ep) => `- \`${ep}\``).join("\n")
    : "No conventional entry points detected in standard locations."
}

---

## 5. Architectural Module Hierarchy

| Directory | Files | Structural Role & Responsibility |
| :--- | :---: | :--- |
${
  summary.keyModules.length > 0
    ? summary.keyModules
        .map(
          (m) =>
            `| \`${m.directory}/\` | ${m.fileCount} | ${m.description} |`
        )
        .join("\n")
    : "| Root | All | Flat project structure |"
}

---

## 6. Dependency Footprint (${summary.dependencies.length} Total)

${
  summary.dependencies.length > 0
    ? `### Production Dependencies (${summary.dependencies.filter((d) => !d.isDev).length}):
${summary.dependencies
  .filter((d) => !d.isDev)
  .slice(0, 30)
  .map((d) => `- **${d.name}** ${d.version ? `(\`${d.version}\`)` : ""}`)
  .join("\n")}

### Development & Tooling Dependencies (${summary.dependencies.filter((d) => d.isDev).length}):
${summary.dependencies
  .filter((d) => d.isDev)
  .slice(0, 30)
  .map((d) => `- **${d.name}** ${d.version ? `(\`${d.version}\`)` : ""}`)
  .join("\n")}`
    : "No parsed package dependencies in manifest."
}

---

## 7. Deterministic Verification Sign-Off

- **Grounding:** All metrics in this brief are derived from actual repository files and AST symbol scans.
- **Privacy:** Ingested via RepoPilot Codebase Intelligence.
- **Tooling:** RepoPilot v3 Verification Engine.
`;
}

/**
 * Triggers client-side download of the markdown report file
 */
export function downloadMarkdownReport(filename: string, markdown: string): void {
  const safeName = filename.endsWith(".md") ? filename : `${filename}.md`;
  downloadTextFile(safeName, markdown, "text/markdown;charset=utf-8");
}

/**
 * Opens a clean, safely escaped printable document and invokes print() from the parent window.
 */
export function printOrSavePdfReport(title: string, markdown: string): void {
  if (typeof window === "undefined") return;

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    alert("Please allow popups to print/export the PDF report.");
    return;
  }

  try {
    printWindow.opener = null;
  } catch {
    // Ignore if opener is read-only
  }

  const safeTitle = escapeHtml(title);
  const htmlBody = convertMarkdownToSafeHtml(markdown);
  const generatedDate = escapeHtml(new Date().toLocaleDateString());

  printWindow.document.open();
  printWindow.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @media print {
      @page { margin: 15mm; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.6;
      color: #1a1a1a;
      max-width: 860px;
      margin: 0 auto;
      padding: 40px 20px;
      font-size: 14px;
    }
    h1, h2, h3 { color: #000; margin-top: 24px; margin-bottom: 10px; line-height: 1.3; }
    h1 { font-size: 24px; border-bottom: 2px solid #eaecef; padding-bottom: 8px; }
    h2 { font-size: 18px; border-bottom: 1px solid #eaecef; padding-bottom: 6px; }
    h3 { font-size: 15px; }
    p { margin: 8px 0; }
    ul { margin: 8px 0 12px 20px; padding: 0; }
    li { margin: 4px 0; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      background: #f6f8fa;
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 88%;
    }
    pre {
      background: #f6f8fa;
      border: 1px solid #dfe2e5;
      border-radius: 6px;
      padding: 12px;
      overflow-x: auto;
      font-size: 12px;
      line-height: 1.5;
    }
    pre code { background: transparent; padding: 0; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
    th, td { border: 1px solid #dfe2e5; padding: 8px 12px; text-align: left; vertical-align: top; }
    th { background: #f6f8fa; font-weight: 600; }
    tr:nth-child(2n) { background: #fafbfc; }
    hr { border: 0; border-top: 1px solid #eaecef; margin: 24px 0; }
    .footer {
      margin-top: 40px;
      font-size: 12px;
      color: #586069;
      text-align: center;
      border-top: 1px solid #eaecef;
      padding-top: 16px;
    }
  </style>
</head>
<body>
  ${htmlBody}
  <div class="footer">
    RepoPilot Architecture &amp; Code Health Report &middot; Generated deterministically &middot; ${generatedDate}
  </div>
</body>
</html>`);
  printWindow.document.close();

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      printWindow.focus();
      printWindow.print();
    } catch {
      // Ignore if user closed the popup before print triggered
    }
  };

  try {
    printWindow.addEventListener("load", () => {
      window.setTimeout(triggerPrint, 200);
    });
  } catch {
    // Fallback timer below handles cross-environment differences
  }
  window.setTimeout(triggerPrint, 450);
}
