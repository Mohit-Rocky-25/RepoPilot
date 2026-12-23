import type { GitHubClient } from "@repopilot/github";
import { SearchEngine, splitIdentifier } from "@repopilot/search";
import { extractSymbolsHeuristic } from "@repopilot/indexer";
import { getRepoSymbols } from "@/lib/repoSymbolIndex";
import {
  PromptBuilder,
  CodebaseKnowledgeBase,
  type ContextChunk,
  type ContextBudgetResult,
  type KnowledgeAnalysis
} from "@repopilot/ai";
import type { RepositoryFile, IndexedSymbol, SourceReference } from "@repopilot/core";

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from",
  "how", "i", "in", "is", "it", "me", "of", "on", "or", "show", "tell", "that", "the",
  "this", "to", "use", "using", "what", "when", "where", "which", "who", "why", "with",
  "work", "works", "explain", "describe", "trace", "find", "implemented", "defined"
]);

const SOURCE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "kt", "rb", "php",
  "cs", "cpp", "c", "h", "hpp", "swift", "scala", "vue", "svelte", "sql", "md", "json", "yaml", "yml"
]);

export interface CodeHit {
  filePath: string;
  lineNumber: number;
  preview: string;
  score: number;
}

export interface RetrieveGroundedContextOptions {
  question: string;
  tree: RepositoryFile[];
  ghClient: GitHubClient;
  owner: string;
  repo: string;
  sha?: string;
  targetFilePath?: string;
  tokenBudget: number;
  clientSymbols?: IndexedSymbol[];
  manifestContent?: string;
}

export interface RetrieveGroundedContextResult {
  analysis: KnowledgeAnalysis;
  chunks: ContextChunk[];
  budgetResult: ContextBudgetResult;
  citations: SourceReference[];
  matchedSymbols: IndexedSymbol[];
  codeHits: CodeHit[];
  fileContentsMap: Map<string, string>;
  hasEvidence: boolean;
}

export function extractQueryTerms(question: string): string[] {
  const cleaned = question
    .replace(/[^\w\s./-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const terms = new Set<string>();
  for (const raw of cleaned) {
    const lower = raw.toLowerCase();
    if (!STOP_WORDS.has(lower)) {
      terms.add(lower);
    }
    for (const part of splitIdentifier(raw)) {
      if (part.length >= 2 && !STOP_WORDS.has(part)) {
        terms.add(part);
      }
    }
  }
  return Array.from(terms);
}

/**
 * Selects up to `maxLines` lines centered around the best matching symbol or query keyword hits,
 * avoiding returning generic license headers/imports when the target logic lives deeper in the file.
 */
export function extractBestCodeWindow(
  filePath: string,
  content: string,
  queryTerms: string[],
  fileSymbols: IndexedSymbol[],
  maxLines: number = 60
): ContextChunk {
  const lines = content.split("\n");
  if (lines.length <= maxLines) {
    const primarySym = fileSymbols.find((s) =>
      queryTerms.some((t) => s.name.toLowerCase().includes(t))
    );
    return {
      filePath,
      startLine: 1,
      endLine: lines.length,
      content: lines.join("\n"),
      symbolName: primarySym?.name
    };
  }

  // 1. Check for a directly matching symbol definition first
  let bestSymbol: IndexedSymbol | undefined;
  let bestSymbolScore = 0;

  for (const sym of fileSymbols) {
    const lowerName = sym.name.toLowerCase();
    const symTokens = splitIdentifier(sym.name);
    let symScore = 0;
    for (const term of queryTerms) {
      if (lowerName === term) symScore += 10;
      else if (symTokens.includes(term)) symScore += 5;
      else if (lowerName.includes(term)) symScore += 3;
    }
    if (symScore > bestSymbolScore) {
      bestSymbolScore = symScore;
      bestSymbol = sym;
    }
  }

  if (bestSymbol && bestSymbolScore > 0) {
    const startIdx = Math.max(0, bestSymbol.startLine - 4);
    const endIdx = Math.min(lines.length, Math.max(startIdx + maxLines, bestSymbol.endLine + 2));
    const cappedEndIdx = Math.min(endIdx, startIdx + maxLines);
    return {
      filePath,
      startLine: startIdx + 1,
      endLine: cappedEndIdx,
      content: lines.slice(startIdx, cappedEndIdx).join("\n"),
      symbolName: bestSymbol.name
    };
  }

  // 2. Otherwise score lines by query term density + declaration markers
  let bestLineIdx = 0;
  let bestLineScore = -1;

  for (let i = 0; i < lines.length; i++) {
    const lowerLine = lines[i].toLowerCase();
    const trimmed = lowerLine.trim();
    if (!trimmed || trimmed.startsWith("*") || trimmed.startsWith("// copyright")) continue;

    let score = 0;
    for (const term of queryTerms) {
      if (lowerLine.includes(term)) {
        score += 4;
      }
    }
    if (score > 0 && /^(export\s+|async\s+)?(function|const|class|interface|type|def|func|fn)\b/.test(trimmed)) {
      score += 3;
    }
    if (score > bestLineScore) {
      bestLineScore = score;
      bestLineIdx = i;
    }
  }

  const startIdx = bestLineScore > 0 ? Math.max(0, bestLineIdx - 8) : 0;
  const endIdx = Math.min(lines.length, startIdx + maxLines);

  const overlappingSym = fileSymbols.find(
    (s) => s.startLine >= startIdx + 1 && s.startLine <= endIdx
  );

  return {
    filePath,
    startLine: startIdx + 1,
    endLine: endIdx,
    content: lines.slice(startIdx, endIdx).join("\n"),
    symbolName: overlappingSym?.name
  };
}

function isSourceCandidate(file: RepositoryFile): boolean {
  if (file.isBinary || file.type !== "blob") return false;
  const lower = file.path.toLowerCase();
  if (
    lower.includes("node_modules/") ||
    lower.includes(".min.") ||
    lower.endsWith("package-lock.json") ||
    lower.endsWith("pnpm-lock.yaml") ||
    lower.endsWith("yarn.lock") ||
    lower.endsWith(".svg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".wasm")
  ) {
    return false;
  }
  const ext = lower.split(".").pop() || "";
  return SOURCE_EXTENSIONS.has(ext) || lower === "dockerfile" || lower === "makefile";
}

function priorityScoreForSourceFile(filePath: string, includeTests: boolean): number {
  const lower = filePath.toLowerCase();
  let score = 0;
  const isTest = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z0-9]+$/i.test(lower);
  if (isTest && !includeTests) return -50;
  if (isTest && includeTests) score += 30;

  if (/^(src|core|lib|app|pkg|internal)\//.test(lower)) score += 25;
  if (/\/(index|main|app|server|client|hook|use-|mutate|cache|config|router|route)\b/.test(lower)) {
    score += 15;
  }
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".py") || lower.endsWith(".go") || lower.endsWith(".rs")) {
    score += 10;
  }
  if (lower.endsWith("readme.md")) score += 8;
  // Prefer shallower core files over deep examples
  const depth = lower.split("/").length;
  score -= depth * 2;
  if (lower.startsWith("examples/") || lower.startsWith("docs/")) score -= 20;
  return score;
}

export async function retrieveGroundedCodeContext(
  options: RetrieveGroundedContextOptions
): Promise<RetrieveGroundedContextResult> {
  const {
    question,
    tree,
    ghClient,
    owner,
    repo,
    sha = "HEAD",
    targetFilePath,
    tokenBudget,
    clientSymbols = [],
    manifestContent
  } = options;

  const queryTerms = extractQueryTerms(question);
  const analysis = CodebaseKnowledgeBase.analyzeQuery(question, tree, manifestContent);
  const includeTests = analysis.intent === "tests" || /\b(tests?|specs?|vitest|jest|pytest)\b/i.test(question);

  // Fast path: the import already unpacked the whole archive, so rank against every file.
  const fullContents = ghClient.getCachedContents?.(owner, repo, sha);
  if (fullContents && fullContents.size > 0) {
    return retrieveFromFullContents({ ...options, sha }, fullContents, queryTerms, analysis);
  }

  // Pass 1: Lexical + provided AST symbol search across tree
  const pass1Engine = new SearchEngine({ files: tree, symbols: clientSymbols });
  const pass1Retrieval = pass1Engine.retrieveContext({
    query: question,
    targetFilePath,
    maxTokens: tokenBudget
  });

  // Assemble candidate files to hydrate for deep symbol + content inspection
  const candidateSet = new Set<string>();
  if (targetFilePath) candidateSet.add(targetFilePath);
  for (const f of analysis.relevantFiles.slice(0, 6)) candidateSet.add(f);
  for (const f of pass1Retrieval.includedFiles.slice(0, 8)) candidateSet.add(f);

  if (candidateSet.size < 12) {
    const remaining = tree
      .filter((f) => !candidateSet.has(f.path) && isSourceCandidate(f))
      .sort(
        (a, b) =>
          priorityScoreForSourceFile(b.path, includeTests) -
          priorityScoreForSourceFile(a.path, includeTests)
      )
      .slice(0, 14 - candidateSet.size);

    for (const f of remaining) {
      candidateSet.add(f.path);
    }
  }

  const filesToFetch = Array.from(candidateSet).slice(0, 14);
  const fileContentsMap = new Map<string, string>();
  const fileByPath = new Map(tree.map((f) => [f.path, f]));

  const fetchedResults = await Promise.allSettled(
    filesToFetch.map(async (filePath) => {
      const content = await ghClient.fetchFileContent(owner, repo, sha, filePath);
      return { filePath, content };
    })
  );

  const hydratedSymbols: IndexedSymbol[] = [...clientSymbols];
  const filesWithClientSymbols = new Set(clientSymbols.map((s) => s.filePath));

  for (const res of fetchedResults) {
    if (res.status === "fulfilled" && res.value && typeof res.value.content === "string") {
      const { filePath, content } = res.value;
      fileContentsMap.set(filePath, content);

      if (!filesWithClientSymbols.has(filePath)) {
        const meta = fileByPath.get(filePath);
        const extracted = extractSymbolsHeuristic(filePath, content, meta?.language);
        hydratedSymbols.push(...extracted);
      }
    }
  }

  // Pass 2: Full-corpus search with hydrated symbols + fileContents
  const pass2Engine = new SearchEngine({
    files: tree,
    symbols: hydratedSymbols,
    fileContents: fileContentsMap
  });

  const pass2Retrieval = pass2Engine.retrieveContext({
    query: question,
    targetFilePath,
    maxTokens: tokenBudget
  });

  const symbolMatches = queryTerms.length > 0
    ? pass2Engine.search({ query: question, type: "symbol", limit: 10 })
    : [];
  const textMatches = queryTerms.length > 0
    ? pass2Engine.search({ query: question, type: "text", limit: 15 })
    : [];

  // Score content hits directly for individual terms when full question didn't appear verbatim
  const contentTermScores = new Map<string, number>();
  const codeHits: CodeHit[] = [];

  for (const tm of textMatches) {
    contentTermScores.set(tm.filePath, (contentTermScores.get(tm.filePath) || 0) + tm.score);
    codeHits.push({
      filePath: tm.filePath,
      lineNumber: tm.lineNumber,
      preview: tm.previewText,
      score: tm.score
    });
  }

  if (queryTerms.length > 0) {
    for (const [filePath, content] of fileContentsMap.entries()) {
      const lines = content.split("\n");
      let fileHitBonus = 0;
      for (let i = 0; i < lines.length && fileHitBonus < 180; i++) {
        const lower = lines[i].toLowerCase();
        let lineHits = 0;
        for (const term of queryTerms) {
          if (lower.includes(term)) lineHits++;
        }
        if (lineHits > 0) {
          const pts = lineHits * 18;
          fileHitBonus += pts;
          if (codeHits.length < 18 && lineHits >= Math.min(2, queryTerms.length)) {
            codeHits.push({
              filePath,
              lineNumber: i + 1,
              preview: lines[i].trim(),
              score: 40 + pts
            });
          }
        }
      }
      if (fileHitBonus > 0) {
        contentTermScores.set(filePath, (contentTermScores.get(filePath) || 0) + fileHitBonus);
      }
    }
  }

  // Merge ranked scores across pass2 retrieval + symbol matches + content term matches
  const mergedScoreByFile = new Map<string, number>();
  for (const r of pass2Retrieval.rankedFiles) {
    mergedScoreByFile.set(r.filePath, (mergedScoreByFile.get(r.filePath) || 0) + r.score);
  }
  for (const sm of symbolMatches) {
    mergedScoreByFile.set(sm.filePath, (mergedScoreByFile.get(sm.filePath) || 0) + sm.score);
  }
  for (const [fp, sc] of contentTermScores.entries()) {
    mergedScoreByFile.set(fp, (mergedScoreByFile.get(fp) || 0) + sc);
  }
  if (analysis.intent !== "general") {
    for (const af of analysis.relevantFiles) {
      mergedScoreByFile.set(af, (mergedScoreByFile.get(af) || 0) + 45);
    }
  }

  const orderedFiles = Array.from(mergedScoreByFile.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([fp]) => fp);

  // If no explicit hits, keep high-priority fetched files when asking general/structural overview
  const finalCandidatePaths =
    orderedFiles.length > 0
      ? orderedFiles
      : analysis.intent === "architecture"
      ? Array.from(fileContentsMap.keys())
      : [];

  // Fetch any top-ranked file that wasn't fetched in Pass 1 (rare, e.g. deeper test match)
  const missingTop = finalCandidatePaths
    .slice(0, 10)
    .filter((fp) => !fileContentsMap.has(fp));

  if (missingTop.length > 0) {
    const extraResults = await Promise.allSettled(
      missingTop.map(async (filePath) => {
        const content = await ghClient.fetchFileContent(owner, repo, sha, filePath);
        return { filePath, content };
      })
    );
    for (const res of extraResults) {
      if (res.status === "fulfilled" && res.value && typeof res.value.content === "string") {
        const { filePath, content } = res.value;
        fileContentsMap.set(filePath, content);
        if (!filesWithClientSymbols.has(filePath)) {
          const meta = fileByPath.get(filePath);
          hydratedSymbols.push(...extractSymbolsHeuristic(filePath, content, meta?.language));
        }
      }
    }
  }

  const symbolsByFile = new Map<string, IndexedSymbol[]>();
  for (const sym of hydratedSymbols) {
    const arr = symbolsByFile.get(sym.filePath) || [];
    arr.push(sym);
    symbolsByFile.set(sym.filePath, arr);
  }

  const rawChunks: ContextChunk[] = [];
  for (const filePath of finalCandidatePaths.slice(0, 12)) {
    const content = fileContentsMap.get(filePath);
    if (!content) continue;
    const fSymbols = symbolsByFile.get(filePath) || [];
    rawChunks.push(extractBestCodeWindow(filePath, content, queryTerms, fSymbols, 62));
  }

  const budgetResult = PromptBuilder.enforceBudget(rawChunks, tokenBudget);
  const chunks = budgetResult.includedChunks;

  const citations: SourceReference[] = chunks.map((c) => ({
    repoKey: `${owner}/${repo}`,
    commitSha: sha,
    filePath: c.filePath,
    startLine: c.startLine,
    endLine: c.endLine,
    codeSnippet: c.content.slice(0, 320)
  }));

  // Top matched symbols across included/ranked files
  const matchedSymbols = hydratedSymbols
    .filter((s) => {
      if (queryTerms.length === 0) return fileContentsMap.has(s.filePath);
      const lower = s.name.toLowerCase();
      const parts = splitIdentifier(s.name);
      return queryTerms.some((t) => lower.includes(t) || parts.includes(t));
    })
    .slice(0, 10);

  codeHits.sort((a, b) => b.score - a.score);

  const hasEvidence =
    chunks.length > 0 ||
    analysis.relevantFiles.length > 0 ||
    matchedSymbols.length > 0 ||
    /mermaid|diagram|architecture|flowchart|structure|graph|3d/i.test(question);

  return {
    analysis,
    chunks,
    budgetResult,
    citations,
    matchedSymbols,
    codeHits: codeHits.slice(0, 10),
    fileContentsMap,
    hasEvidence
  };
}

/** The same retrieval for files that are already in memory. Runs in the browser as well as on the server. */
export function retrieveFromContents(
  options: Omit<RetrieveGroundedContextOptions, "ghClient" | "sha"> & { sha: string },
  contents: Map<string, string>
): Promise<RetrieveGroundedContextResult> {
  const analysis = CodebaseKnowledgeBase.analyzeQuery(options.question, options.tree, options.manifestContent);
  return retrieveFromFullContents(options, contents, extractQueryTerms(options.question), analysis);
}

async function retrieveFromFullContents(
  options: Omit<RetrieveGroundedContextOptions, "ghClient" | "sha"> & { sha: string },
  contents: Map<string, string>,
  queryTerms: string[],
  analysis: KnowledgeAnalysis
): Promise<RetrieveGroundedContextResult> {
  const { question, tree, owner, repo, sha, targetFilePath, tokenBudget, clientSymbols = [] } = options;
  const covered = new Set(clientSymbols.map((s) => s.filePath));
  const repoSymbols = await getRepoSymbols(tree, contents);
  const symbols = [...clientSymbols, ...repoSymbols.filter((s) => !covered.has(s.filePath))];

  const engine = new SearchEngine({ files: tree, symbols, fileContents: contents });
  const ranked = engine
    .retrieveContext({ query: question, targetFilePath, maxTokens: tokenBudget })
    .rankedFiles.map((f) => f.filePath)
    .slice(0, 12);

  const symbolsByFile = new Map<string, IndexedSymbol[]>();
  for (const sym of symbols) {
    const list = symbolsByFile.get(sym.filePath) ?? [];
    list.push(sym);
    symbolsByFile.set(sym.filePath, list);
  }

  const rawChunks: ContextChunk[] = [];
  const fileContentsMap = new Map<string, string>();
  const codeHits: CodeHit[] = [];
  const minHits = Math.min(2, queryTerms.length);
  for (const filePath of ranked) {
    const content = contents.get(filePath);
    if (!content) continue;
    fileContentsMap.set(filePath, content);
    rawChunks.push(extractBestCodeWindow(filePath, content, queryTerms, symbolsByFile.get(filePath) ?? [], 62));
    content.split("\n").forEach((line, i) => {
      const lower = line.toLowerCase();
      const hits = queryTerms.filter((t) => lower.includes(t)).length;
      if (minHits > 0 && hits >= minHits) {
        codeHits.push({ filePath, lineNumber: i + 1, preview: line.trim(), score: 40 + hits * 18 });
      }
    });
  }
  codeHits.sort((a, b) => b.score - a.score);

  const budgetResult = PromptBuilder.enforceBudget(rawChunks, tokenBudget);
  const chunks = budgetResult.includedChunks;
  const rankOf = new Map(ranked.map((p, i) => [p, i]));
  const matchedSymbols = symbols
    .filter((s) => rankOf.has(s.filePath))
    .map((s) => {
      const name = s.name.toLowerCase();
      const parts = splitIdentifier(s.name);
      const strength = queryTerms.includes(name) ? 2 : queryTerms.some((t) => parts.includes(t)) ? 1 : 0;
      return { s, strength };
    })
    .filter((m) => m.strength > 0)
    .sort((a, b) => b.strength - a.strength || rankOf.get(a.s.filePath)! - rankOf.get(b.s.filePath)!)
    .slice(0, 10)
    .map((m) => m.s);

  return {
    analysis,
    chunks,
    budgetResult,
    citations: chunks.map((c) => ({
      repoKey: `${owner}/${repo}`,
      commitSha: sha,
      filePath: c.filePath,
      startLine: c.startLine,
      endLine: c.endLine,
      codeSnippet: c.content.slice(0, 320)
    })),
    matchedSymbols,
    codeHits: codeHits.slice(0, 10),
    fileContentsMap,
    hasEvidence:
      chunks.length > 0 ||
      analysis.relevantFiles.length > 0 ||
      /mermaid|diagram|architecture|flowchart|structure|graph|3d/i.test(question)
  };
}

/**
 * Confidence for answers built without a model. "Where is X" questions are only "high"
 * when a definition named X was actually found in the retrieved files.
 */
export function assessRetrievalConfidence(
  question: string,
  matchedSymbols: IndexedSymbol[]
): "high" | "medium" | "low" {
  const identifiers = (question.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).filter((w) =>
    /_|[a-z][A-Z]|^[A-Z][a-z]+[A-Z]/.test(w)
  );
  if (identifiers.length === 0) return matchedSymbols.length > 0 ? "medium" : "low";
  const found = new Set(matchedSymbols.map((s) => s.name.toLowerCase().split(".").pop()));
  return identifiers.some((id) => found.has(id.toLowerCase())) ? "high" : "low";
}
