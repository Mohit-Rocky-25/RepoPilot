import { CodebaseKnowledgeBase, PromptBuilder, type AssistantLearningMode, type ConversationTurn } from "@repopilot/ai";
import type { IndexedSymbol, RepositoryFile, SourceReference } from "@repopilot/core";
import { assessRetrievalConfidence, retrieveFromContents } from "@/lib/codeContextRetriever";
import { diagramAnswer, isDiagramQuestion, NO_EVIDENCE } from "@/lib/offlineAnswer";

export interface LocalQuestion {
  question: string;
  repoFullName: string;
  files: RepositoryFile[];
  targetFilePath?: string;
  tokenBudget: number;
  learningMode: AssistantLearningMode;
  history?: ConversationTurn[];
  /** Prepare the prompt for a model on this computer instead of answering. */
  contextOnly?: boolean;
}

/** Same fields as the answer of `/api/ai/ask`. */
export interface LocalAnswer {
  answer: string;
  citations: SourceReference[];
  matchedSymbols?: IndexedSymbol[];
  confidence?: "high" | "medium" | "low" | "uncertain";
  modelUsed?: string;
  refused?: boolean;
  limitations: string[];
  resolvedSha: "LOCAL";
  contextMeta?: Record<string, unknown>;
  contextSummary?: Record<string, unknown>;
  contextOnly?: boolean;
  systemPrompt?: string;
  userPrompt?: string;
  treePaths?: string[];
  fileContents?: Record<string, string>;
  deterministicAnswer?: string;
}

async function retrieve({ question, repoFullName, files, targetFilePath, tokenBudget }: LocalQuestion) {
  const contents = new Map(files.flatMap((f) => (typeof f.content === "string" && f.content ? [[f.path, f.content] as const] : [])));
  const [owner, ...repo] = repoFullName.split("/");
  const budget = PromptBuilder.resolveTokenBudget(tokenBudget);
  const found = await retrieveFromContents(
    { question, tree: files, owner, repo: repo.join("/"), sha: "LOCAL", targetFilePath, tokenBudget: budget, manifestContent: contents.get("package.json") },
    contents
  );
  return { found, contents, budget };
}

/** Answers a question about a local folder without sending any of it anywhere. */
export async function answerFromLocalFiles(input: LocalQuestion): Promise<LocalAnswer> {
  const { question, repoFullName, files, learningMode, history, contextOnly } = input;
  const { found, budget } = await retrieve(input);
  const { analysis, chunks, budgetResult, citations, matchedSymbols, codeHits, fileContentsMap } = found;
  const plain = (answer: string, extra: Partial<LocalAnswer> = {}): LocalAnswer => ({
    answer,
    citations: [],
    confidence: "high",
    modelUsed: "deterministic-knowledge-base",
    limitations: [],
    resolvedSha: "LOCAL",
    ...extra
  });

  if (analysis.isInjectionAttempt) {
    return plain(CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, repoFullName), {
      modelUsed: "security-sandbox",
      limitations: ["Prompt injection pattern detected and neutralized."]
    });
  }
  if (analysis.negativeAssertion && !contextOnly && matchedSymbols.length === 0 && codeHits.length === 0) {
    return plain(CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, repoFullName), {
      limitations: [analysis.negativeAssertion]
    });
  }
  if (!found.hasEvidence) {
    return plain(NO_EVIDENCE, {
      refused: true,
      confidence: "uncertain",
      modelUsed: undefined,
      limitations: ["No matching files, symbols, or source lines found in this folder."]
    });
  }

  const context = {
    tokenBudget: budget,
    includedFiles: budgetResult.includedFiles,
    droppedFiles: budgetResult.droppedFiles,
    filesIncluded: budgetResult.filesIncluded,
    filesDropped: budgetResult.filesDropped
  };
  const shown = { citations, matchedSymbols, contextMeta: context, contextSummary: { ...context, omittedCount: budgetResult.filesDropped } };
  const deterministicAnswer = CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, repoFullName, chunks, {
    learningMode,
    matchedSymbols,
    codeHits
  });

  if (contextOnly) {
    const system = CodebaseKnowledgeBase.buildSystemContext(analysis.summary, repoFullName);
    const { systemPrompt, userPrompt } = PromptBuilder.buildGroundedPrompt(
      question,
      chunks,
      repoFullName,
      analysis.negativeAssertion ? `${system}\n- File-tree note: ${analysis.negativeAssertion}` : system,
      { learningMode, conversationHistory: history }
    );
    return plain(deterministicAnswer, {
      ...shown,
      contextOnly: true,
      systemPrompt,
      userPrompt,
      treePaths: files.map((f) => f.path),
      fileContents: Object.fromEntries(fileContentsMap),
      deterministicAnswer
    });
  }
  if (isDiagramQuestion(question, learningMode)) {
    return plain(diagramAnswer(files, repoFullName), { ...shown, modelUsed: "deterministic-mermaid-engine" });
  }
  return plain(deterministicAnswer, {
    ...shown,
    confidence: assessRetrievalConfidence(question, matchedSymbols),
    limitations: ["Answered in your browser. Nothing from this folder was sent."]
  });
}

const MAX_SENT_CHARS = 180_000;
const MAX_FILE_CHARS = 20_000;

/** What a cloud model gets to see: the files that fit the question, and only the names of the others. */
export async function filesForQuestion(input: LocalQuestion) {
  const { found, contents } = await retrieve(input);
  const chosen = new Set(found.chunks.map((c) => c.filePath));
  let left = MAX_SENT_CHARS;
  return input.files
    .filter((f) => f.type === "blob" && !f.isBinary)
    .sort((a, b) => Number(chosen.has(b.path)) - Number(chosen.has(a.path)))
    .slice(0, 400)
    .map(({ path, language, size, lineCount }) => {
      const content = chosen.has(path) ? contents.get(path)!.slice(0, Math.min(MAX_FILE_CHARS, left)) : "";
      left -= content.length;
      return { path, language, size, lineCount, ...(content ? { content } : {}) };
    });
}
