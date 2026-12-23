import type { AssistantLearningMode } from "@repopilot/ai";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import type { RepositoryFile } from "@repopilot/core";
import { generateMermaidDiagram } from "@/lib/mermaidGenerator";

export const NO_EVIDENCE =
  "Based on the indexed repository files, no relevant evidence was found for your query. RepoPilot does not guess or answer ungrounded questions from model memory.";

export function isDiagramQuestion(question: string, mode: AssistantLearningMode): boolean {
  return (
    mode === "diagram" ||
    /\b(mermaid|flowchart|sequence diagram|class diagram|er diagram|3d map)\b/i.test(question) ||
    /\b(draw|generate|create|show|render|build|give me)\b[^?]{0,30}\b(diagram|graph|chart|architecture map|flowchart)\b/i.test(question)
  );
}

export function diagramAnswer(tree: RepositoryFile[], repoFullName: string): string {
  const summary = ArchitectureAnalyzer.analyze(tree);
  const graph = ArchitectureAnalyzer.generateGraph(tree, repoFullName.split("/").pop() || "workspace");
  const mermaidCode = generateMermaidDiagram(summary, graph, "system", repoFullName);

  return `### GitHub-Compatible Mermaid Architecture Diagram

Here is the deterministic architecture diagram generated for **${repoFullName}**:

\`\`\`mermaid
${mermaidCode}
\`\`\`

#### System Architecture Overview
- **Primary Language:** ${summary.primaryLanguage}
- **Detected Frameworks:** ${summary.detectedFrameworks.join(", ") || "Standard Library"}
- **Identified Entry Points (${summary.entryPoints.length}):** ${summary.entryPoints.slice(0, 4).join(", ") || "None"}
- **Key Modules:** ${summary.keyModules.slice(0, 6).map((m) => `${m.directory}/ (${m.fileCount} files)`).join(", ")}

> **Tip:** Paste the \`\`\`mermaid block into your \`README.md\` or open all 8 interactive diagram types in [Architecture & 3D Map](/architecture).`;
}
