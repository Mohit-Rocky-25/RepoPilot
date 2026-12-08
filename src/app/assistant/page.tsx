"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import {
  Bot,
  Bookmark,
  Send,
  Sparkles,
  FileCode,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Copy,
  Check,
  ClipboardPaste,
  Network,
  GitBranch,
  X,
  Layers,
  Cpu,
  Laptop,
  Globe,
  Sliders,
  Download,
  Trash2,
  ArrowRight,
  Loader2
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import type { SourceReference, RepositoryReference, RepositoryFile } from "@repopilot/core";
import {
  CitationValidator,
  type ParsedCitation,
  type UncitedClaim,
  type AssistantLearningMode
} from "@repopilot/ai";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import { clientFetch } from "@/lib/api";
import { SaveSnapshotModal } from "@/components/modals/SaveSnapshotModal";
import { diagnoseOllamaConnection, type OllamaDiagnosticResult } from "@/lib/ollamaDiagnostics";
import { MarkdownAnswer } from "@/components/assistant/MarkdownAnswer";
import {
  ProviderWorkbench,
  type AssistantEngineMode,
  type HostedCapabilityState
} from "@/components/assistant/ProviderWorkbench";

interface QAItem {
  id: string;
  question: string;
  answer: string;
  citations: SourceReference[];
  validatedCitations?: ParsedCitation[];
  weakCitations?: ParsedCitation[];
  uncitedClaims?: UncitedClaim[];
  modelUsed?: string;
  confidence?: string;
  timestamp: string;
  qualityWarning?: string;
  citationWarning?: string;
  limitations?: string[];
  learningMode?: AssistantLearningMode;
  contextSummary?: {
    includedFiles: string[];
    droppedFiles?: string[];
    omittedCount?: number;
    filesIncluded?: number;
    filesDropped?: number;
    tokenBudget?: number;
  };
  contextMeta?: {
    tokenBudget: number;
    includedFiles: string[];
    droppedFiles: string[];
    filesIncluded: number;
    filesDropped: number;
  };
  refused?: boolean;
  isSampleAnalysis?: boolean;
  sampleBadge?: string;
}

const SAMPLE_SWR_REPO: RepositoryReference = {
  owner: "vercel",
  repo: "swr",
  fullName: "vercel/swr",
  url: "https://github.com/vercel/swr",
  defaultBranch: "main",
  selectedRevision: "5d80486fa0d15e2193b2169ebbb0829cb250bf59"
};

const SAMPLE_FILE_PREVIEWS: Record<string, { startLine: number; lines: string[] }> = {
  "src/core/use-swr.ts": {
    startLine: 118,
    lines: [
      "export const useSWRHandler = <Data = any, Error = any>(",
      "  _key: Key,",
      "  fetcher: Fetcher<Data> | null,",
      "  config: FullConfiguration & SWRConfiguration<Data, Error>",
      ") => {",
      "  const { cache, compare, fallbackData, suspense } = config",
      "  const [key, fnArg] = serialize(_key)",
      "  const [{ data, error, isValidating }, setState] = useStateWithDeps(",
      "    useCallback(() => {",
      "      const cached = cache.get(key)",
      "      return { data: cached?.data ?? fallbackData, error: cached?.error, isValidating: false }",
      "    }, [cache, key, fallbackData])",
      "  )",
      "  const revalidate = useCallback(async (revalidateOpts?: RevalidatorOptions) => {",
      "    if (!key || !fetcher) return false",
      "    return softRevalidate()",
      "  }, [key, fetcher])",
      "  return { data, error, mutate: boundMutate, isValidating, isLoading }",
      "}"
    ]
  },
  "src/core/serialize.ts": {
    startLine: 10,
    lines: [
      "export const serialize = (key: Key): [string, Arguments] => {",
      "  if (isFunction(key)) {",
      "    try {",
      "      key = key()",
      "    } catch (err) {",
      "      key = ''",
      "    }",
      "  }",
      "  const args = key",
      "  key = typeof key === 'string' ? key : (Array.isArray(key) ? stableHash(key) : '')",
      "  return [key, args]",
      "}"
    ]
  },
  "src/core/cache.ts": {
    startLine: 1,
    lines: [
      "export const initCache = <Data = any>(",
      "  provider: Cache<Data>,",
      "  options?: Partial<ProviderConfiguration>",
      ") => {",
      "  const subscriptions: Record<string, Revalidator[]> = {}",
      "  const subscribe = (key: string, callback: Revalidator) => {",
      "    subscriptions[key] = subscriptions[key] || []",
      "    subscriptions[key].push(callback)",
      "    return () => { subscriptions[key] = subscriptions[key].filter(cb => cb !== callback) }",
      "  }",
      "  return [provider, subscribe] as const",
      "}"
    ]
  }
};

function buildOfflineSampleQA(questionText: string): QAItem {
  return {
    id: "qa-sample-" + Date.now(),
    question: questionText,
    answer:
      "In `vercel/swr` (pinned commit `5d80486`), the core hook lifecycle is orchestrated in [src/core/use-swr.ts:118-136#useSWRHandler].\n\n" +
      "1. **Key Serialization:** `serialize(_key)` in [src/core/serialize.ts:10-21#serialize] normalizes string, array, and functional keys into a stable cache key.\n" +
      "2. **Cache & Subscriptions:** `initCache` in [src/core/cache.ts:1-12#initCache] tracks active key subscribers and broadcasts revalidation events.\n\n" +
      "> **Offline Sample Mode:** Grounded from embedded pinned commit `5d80486` with zero GitHub token and zero Ollama required.",
    citations: [
      {
        repoKey: "vercel/swr",
        commitSha: "5d80486fa0d15e2193b2169ebbb0829cb250bf59",
        filePath: "src/core/use-swr.ts",
        startLine: 118,
        endLine: 136,
        codeSnippet: "export const useSWRHandler = <Data = any, Error = any>("
      },
      {
        repoKey: "vercel/swr",
        commitSha: "5d80486fa0d15e2193b2169ebbb0829cb250bf59",
        filePath: "src/core/serialize.ts",
        startLine: 10,
        endLine: 21,
        codeSnippet: "export const serialize = (key: Key): [string, Arguments] => {"
      },
      {
        repoKey: "vercel/swr",
        commitSha: "5d80486fa0d15e2193b2169ebbb0829cb250bf59",
        filePath: "src/core/cache.ts",
        startLine: 1,
        endLine: 12,
        codeSnippet: "export const initCache = <Data = any>("
      }
    ],
    validatedCitations: [
      {
        filePath: "src/core/use-swr.ts",
        startLine: 118,
        endLine: 136,
        symbolName: "useSWRHandler",
        isValid: true,
        verified: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[src/core/use-swr.ts:118-136#useSWRHandler]"
      },
      {
        filePath: "src/core/serialize.ts",
        startLine: 10,
        endLine: 21,
        symbolName: "serialize",
        isValid: true,
        verified: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[src/core/serialize.ts:10-21#serialize]"
      },
      {
        filePath: "src/core/cache.ts",
        startLine: 1,
        endLine: 12,
        symbolName: "initCache",
        isValid: true,
        verified: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[src/core/cache.ts:1-12#initCache]"
      }
    ],
    modelUsed: "Offline Sample Engine (vercel/swr@5d80486)",
    confidence: "High (Offline Sample)",
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    isSampleAnalysis: true,
    sampleBadge: "100% Offline Sample"
  };
}

export default function AssistantPage() {
  const {
    currentRepo,
    files,
    setCurrentRepo,
    saveRecentRepo,
    aiConfig,
    setAiConfig,
    setIsImportModalOpen
  } = useRepository();

  const [engineMode, setEngineMode] = useState<AssistantEngineMode>("offline");
  const [learningMode, setLearningMode] = useState<AssistantLearningMode>("learn");
  const [contextTokenBudget, setContextTokenBudget] = useState<number>(4000);
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [history, setHistory] = useState<QAItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSampleMode, setIsSampleMode] = useState(false);
  const [expandedContexts, setExpandedContexts] = useState<Record<string, boolean>>({});
  const threadTopRef = useRef<HTMLDivElement | null>(null);
  const initialOllamaModelRef = useRef(aiConfig.modelName || "qwen2.5-coder:7b");

  // Live provider states
  const [hostedCap, setHostedCap] = useState<HostedCapabilityState>({
    available: false,
    flagEnabled: false,
    configured: false,
    model: "gpt-4o-mini",
    rateLimit: "3 req/hr per IP"
  });
  const [ollamaUrl, setOllamaUrl] = useState(aiConfig.baseUrl || "http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState(aiConfig.modelName || "qwen2.5-coder:7b");
  const [ollamaDiag, setOllamaDiag] = useState<OllamaDiagnosticResult | null>(null);
  const [probingOllama, setProbingOllama] = useState(false);
  const [byoConfigured, setByoConfigured] = useState(false);
  const [byoModel, setByoModel] = useState("llama-3.3-70b-versatile");

  const [previewCitation, setPreviewCitation] = useState<{
    filePath: string;
    startLine: number;
    endLine: number;
    lines: string[];
    baseLine: number;
    loading: boolean;
  } | null>(null);

  const [copiedItemId, setCopiedItemId] = useState<string | null>(null);
  const [copiedMermaidId, setCopiedMermaidId] = useState<string | null>(null);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

  const sampleInitRef = useRef({ currentRepo, setCurrentRepo, saveRecentRepo });
  sampleInitRef.current = { currentRepo, setCurrentRepo, saveRecentRepo };

  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get("mode") === "sample" || urlParams.get("sample") === "true") {
        setIsSampleMode(true);
        if (!sampleInitRef.current.currentRepo) {
          sampleInitRef.current.setCurrentRepo(SAMPLE_SWR_REPO);
          sampleInitRef.current.saveRecentRepo(SAMPLE_SWR_REPO);
        }
        setHistory((prev) =>
          prev.length === 0
            ? [
                buildOfflineSampleQA(
                  "Where is the main application entry point and how does initialization work?"
                )
              ]
            : prev
        );
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      const savedBudget = localStorage.getItem("REPOPILOT_CONTEXT_BUDGET");
      if (savedBudget) {
        const parsed = parseInt(savedBudget, 10);
        if (!isNaN(parsed) && parsed >= 500 && parsed <= 16000) {
          setContextTokenBudget(parsed);
        }
      }
    } catch {}
  }, []);

  const probeOllama = useCallback(async () => {
    setProbingOllama(true);
    try {
      const diag = await diagnoseOllamaConnection(ollamaUrl);
      setOllamaDiag(diag);
      if (diag.status === "connected" && diag.models.length > 0) {
        const preferred =
          diag.models.find((m) => /qwen|coder|deepseek|llama/i.test(m)) || diag.models[0];
        setOllamaModel((prev) => (diag.models.includes(prev) ? prev : preferred));
      }
      return diag;
    } finally {
      setProbingOllama(false);
    }
  }, [ollamaUrl]);

  // Probe capabilities once per base URL without resetting user-picked models
  useEffect(() => {
    let active = true;
    const defaultModel = initialOllamaModelRef.current;

    const initCapabilities = async () => {
      let hasByo = false;
      let storedProvider = "";
      let savedByoModel = "llama-3.3-70b-versatile";
      try {
        hasByo = Boolean(sessionStorage.getItem("REPOPILOT_BYO_AI_KEY"));
        storedProvider = sessionStorage.getItem("REPOPILOT_AI_PROVIDER") || "";
        savedByoModel = sessionStorage.getItem("REPOPILOT_BYO_AI_MODEL") || savedByoModel;
      } catch {}

      if (active) {
        setByoConfigured(hasByo);
        setByoModel(savedByoModel);
      }

      let hostedReady = false;
      try {
        const capRes = await fetch("/api/ai/capabilities");
        if (capRes.ok) {
          const capData = await capRes.json();
          const h = capData?.providers?.hosted;
          if (h && active) {
            setHostedCap({
              available: Boolean(h.available),
              flagEnabled: Boolean(h.flagEnabled),
              configured: Boolean(h.configured),
              model: h.model || "gpt-4o-mini",
              rateLimit: h.rateLimit || "3 req/hr per IP"
            });
            hostedReady = Boolean(h.available);
          }
        }
      } catch {}

      const diag = await diagnoseOllamaConnection(ollamaUrl);
      if (!active) return;
      setOllamaDiag(diag);
      const ollamaReady = diag.status === "connected";

      if (storedProvider === "openai-compatible" && hasByo) {
        setEngineMode("openai-compatible");
        setAiConfig({
          provider: "none",
          baseUrl:
            sessionStorage.getItem("REPOPILOT_BYO_AI_BASE_URL") || "https://api.openai.com/v1",
          modelName: savedByoModel,
          isAvailable: true
        });
      } else if (storedProvider === "hosted" || (!storedProvider && !hasByo && hostedReady)) {
        setEngineMode("hosted");
        setAiConfig({
          provider: "none",
          baseUrl: ollamaUrl,
          modelName: hostedReady ? "hosted-free-tier" : defaultModel,
          isAvailable: hostedReady
        });
      } else if (storedProvider === "ollama" || (!storedProvider && ollamaReady)) {
        setEngineMode("ollama");
        const bestModel =
          diag.models.find((m) => /qwen|coder|deepseek|llama/i.test(m)) ||
          diag.models[0] ||
          defaultModel;
        setOllamaModel(bestModel);
        setAiConfig({
          provider: "ollama",
          baseUrl: ollamaUrl,
          modelName: bestModel,
          isAvailable: ollamaReady
        });
      } else if (hasByo) {
        setEngineMode("openai-compatible");
      } else {
        setEngineMode("offline");
        setAiConfig({
          provider: "none",
          baseUrl: ollamaUrl,
          modelName: defaultModel,
          isAvailable: false
        });
      }
      window.dispatchEvent(new Event("repopilot-ai-mode-change"));
    };

    void initCapabilities();
    return () => {
      active = false;
    };
  }, [ollamaUrl, setAiConfig]);

  const handleSelectEngineMode = (mode: AssistantEngineMode) => {
    setEngineMode(mode);
    setError(null);
    try {
      sessionStorage.setItem("REPOPILOT_AI_PROVIDER", mode);
    } catch {}

    if (mode === "openai-compatible") {
      setAiConfig({
        provider: "none",
        baseUrl:
          (typeof window !== "undefined" && sessionStorage.getItem("REPOPILOT_BYO_AI_BASE_URL")) ||
          "https://api.openai.com/v1",
        modelName: byoModel,
        isAvailable: byoConfigured
      });
    } else if (mode === "ollama") {
      setAiConfig({
        provider: "ollama",
        baseUrl: ollamaUrl,
        modelName: ollamaModel,
        isAvailable: ollamaDiag?.status === "connected"
      });
    } else {
      setAiConfig({
        provider: "none",
        baseUrl: ollamaUrl,
        modelName: mode === "hosted" ? hostedCap.model : "grounded-deterministic",
        isAvailable: mode === "hosted" ? hostedCap.available : false
      });
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("repopilot-ai-mode-change"));
    }
  };

  const handleSaveByoCredentials = async (baseUrl: string, apiKey: string, modelName: string) => {
    try {
      const res = await fetch("/api/ai/capabilities", {
        headers: {
          "x-ai-key": apiKey,
          "x-ai-base-url": baseUrl
        }
      });
      const data = await res.json();
      const custom = data.providers?.["openai-compatible"];
      if (!custom?.available) {
        return { ok: false, error: custom?.error || "Could not authenticate with endpoint." };
      }

      sessionStorage.setItem("REPOPILOT_AI_PROVIDER", "openai-compatible");
      sessionStorage.setItem("REPOPILOT_BYO_AI_KEY", apiKey);
      sessionStorage.setItem("REPOPILOT_BYO_AI_BASE_URL", baseUrl);
      sessionStorage.setItem("REPOPILOT_BYO_AI_MODEL", modelName);
      setByoConfigured(true);
      setByoModel(modelName);
      setEngineMode("openai-compatible");
      setAiConfig({
        provider: "none",
        baseUrl,
        modelName,
        isAvailable: true
      });
      window.dispatchEvent(new Event("repopilot-ai-mode-change"));
      return { ok: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Verification failed.";
      return { ok: false, error: msg };
    }
  };

  const handleClearByoCredentials = () => {
    try {
      sessionStorage.removeItem("REPOPILOT_BYO_AI_KEY");
      sessionStorage.removeItem("REPOPILOT_BYO_AI_BASE_URL");
      sessionStorage.removeItem("REPOPILOT_BYO_AI_MODEL");
      sessionStorage.setItem("REPOPILOT_AI_PROVIDER", "offline");
    } catch {}
    setByoConfigured(false);
    setEngineMode("offline");
  };

  // Repo-aware smart learning prompts adapted to the active repository & learning mode
  const smartPrompts = useMemo(() => {
    if (!currentRepo) return [];
    const summary = ArchitectureAnalyzer.analyze(files);
    const codeEntries = summary.entryPoints.filter(
      (ep) => !/^(license|readme|changelog|contributing)/i.test(ep)
    );
    const entry =
      codeEntries[0] ||
      files.find((f) => /^(src|core|lib|app)\/.*\.(ts|tsx|js|py|go|rs)$/i.test(f.path))?.path ||
      summary.entryPoints[0] ||
      "the main entry point";
    const sourceModules = summary.keyModules.filter(
      (m) => !/^(test|tests|__tests__|spec|examples|docs)$/i.test(m.directory)
    );
    const mod1 = sourceModules[0]?.directory || summary.keyModules[0]?.directory || "src";
    const mod2 = sourceModules[1]?.directory || summary.keyModules[1]?.directory || mod1;
    const repoName = `${currentRepo.owner}/${currentRepo.repo}`;

    switch (learningMode) {
      case "trace":
        return [
          `Trace the primary execution flow starting from ${entry}`,
          `How do symbols in ${mod1}/ coordinate with ${mod2}/?`,
          `Where are async state updates, hooks, or request pipelines implemented?`,
          `How are dependencies and configuration loaded at runtime?`
        ];
      case "debug":
        return [
          `Where are errors, retries, and edge cases handled in ${mod1}/?`,
          `What happens when invalid inputs reach ${entry}?`,
          `Where are the automated tests and what critical paths do they cover?`,
          `Inspect potential race conditions or state mutation bugs in ${repoName}`
        ];
      case "security":
        return [
          `Audit authentication, session handling, or token checks in ${repoName}`,
          `Where is user input validated, sanitized, or restricted against traversal?`,
          `Where are environment variables and secrets read or isolated?`,
          `Are there any external HTTP requests or SSRF boundaries in ${mod1}/?`
        ];
      case "diagram":
        return [
          `Generate a GitHub Mermaid architecture diagram for ${repoName}`,
          `Map the module dependency structure across ${mod1}/ and ${mod2}/`,
          `Show a request lifecycle flow starting from ${entry}`
        ];
      case "learn":
      default:
        return [
          `Give me a step-by-step mental model of how ${repoName} works`,
          `Where is the main entry point (${entry}) and how does initialization work?`,
          `What are the key modules in ${mod1}/ and how should a new contributor navigate them?`,
          `What is the tech stack, frameworks, and key dependencies?`,
          `Where are automated tests configured and how do I run them?`
        ];
    }
  }, [currentRepo, files, learningMode]);

  const abortControllerRef = React.useRef<AbortController | null>(null);

  const handleAsk = async (qText: string) => {
    if (!currentRepo || !qText.trim()) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);
    setPendingQuestion(qText.trim());
    requestAnimationFrame(() => {
      threadTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    const recentHistory = history
      .slice(0, 2)
      .reverse()
      .flatMap((h) => [
        { role: "user" as const, content: h.question },
        { role: "assistant" as const, content: h.answer.slice(0, 350) }
      ]);

    try {
      // Path A: Local Ollama connected in browser -> fetch grounded prompt & run browser-direct to localhost:11434!
      if (!isSampleMode && engineMode === "ollama" && ollamaDiag?.status === "connected") {
        const ctxRes = await clientFetch("/api/ai/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            owner: currentRepo.owner,
            repo: currentRepo.repo,
            sha: currentRepo.selectedRevision,
            question: qText.trim(),
            providerType: "ollama",
            baseUrl: ollamaUrl,
            model: ollamaModel,
            contextTokenBudget,
            learningMode,
            conversationHistory: recentHistory,
            contextOnly: true
          })
        });

        const ctxData = await ctxRes.json();
        if (!ctxRes.ok) throw new Error(ctxData.error || "Failed to retrieve repository context.");

        if (ctxData.refused || !ctxData.contextOnly) {
          const item: QAItem = {
            id: "qa-" + Date.now(),
            question: qText.trim(),
            answer: ctxData.answer,
            citations: ctxData.citations || [],
            validatedCitations: ctxData.validatedCitations || [],
            modelUsed: ctxData.modelUsed || "grounded-refusal",
            confidence: ctxData.confidence,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            qualityWarning: ctxData.qualityWarning,
            limitations: ctxData.limitations,
            contextSummary: ctxData.contextSummary,
            contextMeta: ctxData.contextMeta,
            refused: ctxData.refused,
            learningMode
          };
          setHistory((prev) => [item, ...prev]);
          setQuestion("");
          return;
        }

        // Execute inference directly against user's localhost Ollama from the browser
        try {
          const cleanOllama = ollamaUrl.replace(/\/+$/, "");
          const genRes = await fetch(`${cleanOllama}/api/generate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              model: ollamaModel,
              prompt: ctxData.userPrompt,
              system: ctxData.systemPrompt,
              stream: false,
              options: { temperature: 0.1, num_ctx: 4096 }
            })
          });

          if (!genRes.ok) {
            throw new Error(`Ollama returned HTTP ${genRes.status}`);
          }

          const genData = await genRes.json();
          const rawResponse: string = genData.response || "";

          const treeFiles: RepositoryFile[] = (ctxData.treePaths || []).map((p: string) => ({
            path: p,
            type: "blob",
            isBinary: false
          }));
          const fileContentsMap = new Map<string, string>(
            Object.entries((ctxData.fileContents || {}) as Record<string, string>)
          );

          const extracted = CitationValidator.extractCitations(rawResponse);
          const validated = CitationValidator.validate(
            extracted,
            treeFiles,
            ctxData.matchedSymbols || [],
            fileContentsMap,
            rawResponse
          );
          const cleanedAnswer =
            validated.invalidCitations.length > 0
              ? CitationValidator.cleanInvalidCitations(rawResponse, validated.invalidCitations)
              : rawResponse;

          const newItem: QAItem = {
            id: "qa-" + Date.now(),
            question: qText.trim(),
            answer: cleanedAnswer || ctxData.deterministicAnswer,
            citations: ctxData.citations || [],
            validatedCitations: validated.validCitations,
            weakCitations: validated.weakCitations,
            uncitedClaims: validated.uncitedClaims,
            citationWarning: validated.warning,
            modelUsed: `${ollamaModel} (local browser bridge)`,
            confidence: validated.validCitations.length > 0 ? "high" : "medium",
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            qualityWarning: ctxData.qualityWarning,
            contextSummary: ctxData.contextSummary,
            contextMeta: ctxData.contextMeta,
            learningMode
          };
          setHistory((prev) => [newItem, ...prev]);
          setQuestion("");
          return;
        } catch (ollamaErr: unknown) {
          if (ollamaErr instanceof Error && ollamaErr.name === "AbortError") throw ollamaErr;
          const errMsg = ollamaErr instanceof Error ? ollamaErr.message : "connection interrupted";
          // Fall back cleanly to the retrieved deterministic grounded answer
          const fallbackItem: QAItem = {
            id: "qa-" + Date.now(),
            question: qText.trim(),
            answer: ctxData.deterministicAnswer,
            citations: ctxData.citations || [],
            modelUsed: "deterministic-knowledge-base",
            confidence: "high",
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            qualityWarning: ctxData.qualityWarning,
            limitations: [
              `Local Ollama inference failed (${errMsg}); answered with grounded symbol retrieval.`
            ],
            contextSummary: ctxData.contextSummary,
            contextMeta: ctxData.contextMeta,
            learningMode
          };
          setHistory((prev) => [fallbackItem, ...prev]);
          setQuestion("");
          return;
        }
      }

      // Path B: Hosted Free AI, BYO Key, Sample Analysis, or Offline Deterministic Engine
      const res = await clientFetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          owner: currentRepo.owner,
          repo: currentRepo.repo,
          sha: currentRepo.selectedRevision,
          question: qText.trim(),
          providerType: engineMode,
          baseUrl: ollamaUrl,
          model: engineMode === "openai-compatible" ? byoModel : ollamaModel,
          contextTokenBudget,
          learningMode,
          conversationHistory: recentHistory,
          isSampleAnalysis: isSampleMode
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to get an answer.");

      const newItem: QAItem = {
        id: "qa-" + Date.now(),
        question: qText.trim(),
        answer: data.answer,
        citations: data.citations || [],
        validatedCitations: data.validatedCitations || [],
        weakCitations: data.weakCitations || [],
        uncitedClaims: data.uncitedClaims || [],
        modelUsed: data.modelUsed,
        confidence: data.confidence,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        qualityWarning: data.qualityWarning,
        citationWarning: data.citationWarning,
        limitations: data.limitations,
        contextSummary: data.contextSummary,
        contextMeta: data.contextMeta,
        refused: data.refused,
        learningMode,
        isSampleAnalysis: Boolean(data.isSampleAnalysis || isSampleMode),
        sampleBadge: data.sampleBadge || (isSampleMode ? "Pre-recorded example" : undefined)
      };

      setHistory((prev) => [newItem, ...prev]);
      setQuestion("");
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        setError("Request was cancelled.");
      } else if (isSampleMode) {
        setHistory((prev) => [buildOfflineSampleQA(qText.trim()), ...prev]);
        setQuestion("");
      } else {
        setError(err instanceof Error ? err.message : "Failed to process question.");
      }
    } finally {
      setLoading(false);
      setPendingQuestion(null);
      abortControllerRef.current = null;
    }
  };

  const handleOpenCitationPreview = async (cit: SourceReference) => {
    const embedded = SAMPLE_FILE_PREVIEWS[cit.filePath];
    if (embedded) {
      setPreviewCitation({
        filePath: cit.filePath,
        startLine: cit.startLine,
        endLine: cit.endLine,
        lines: embedded.lines,
        baseLine: embedded.startLine,
        loading: false
      });
      return;
    }

    setPreviewCitation({
      filePath: cit.filePath,
      startLine: cit.startLine,
      endLine: cit.endLine,
      lines: cit.codeSnippet ? cit.codeSnippet.split("\n") : ["Loading file preview..."],
      baseLine: cit.startLine,
      loading: true
    });

    if (currentRepo) {
      try {
        const res = await clientFetch(
          `/api/github/file?owner=${encodeURIComponent(currentRepo.owner)}&repo=${encodeURIComponent(currentRepo.repo)}&path=${encodeURIComponent(cit.filePath)}&sha=${encodeURIComponent(currentRepo.selectedRevision || currentRepo.defaultBranch)}`
        );
        const data = await res.json();
        if (res.ok && typeof data.content === "string") {
          const allLines = data.content.split("\n");
          const sliceStart = Math.max(0, cit.startLine - 4);
          const sliceEnd = Math.min(allLines.length, Math.max(cit.endLine + 4, cit.startLine + 24));
          setPreviewCitation({
            filePath: cit.filePath,
            startLine: cit.startLine,
            endLine: cit.endLine,
            lines: allLines.slice(sliceStart, sliceEnd),
            baseLine: sliceStart + 1,
            loading: false
          });
          return;
        }
      } catch {}
    }

    setPreviewCitation((prev) => (prev ? { ...prev, loading: false } : null));
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setQuestion(text.trim());
    } catch {}
  };

  const handleCopyAnswer = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedItemId(id);
    setTimeout(() => setCopiedItemId(null), 2000);
  };

  const handleCopyMermaidOnly = (id: string, text: string) => {
    const match = text.match(/```mermaid([\s\S]*?)```/);
    const mermaidCode = match ? match[0] : text;
    navigator.clipboard.writeText(mermaidCode);
    setCopiedMermaidId(id);
    setTimeout(() => setCopiedMermaidId(null), 2000);
  };

  const handleExportStudyGuide = () => {
    if (!currentRepo || history.length === 0) return;
    const chronological = [...history].reverse();
    const md = [
      `# ${currentRepo.owner}/${currentRepo.repo} — RepoPilot Learning & Code Study Guide`,
      `Exported: ${new Date().toISOString()}`,
      "",
      ...chronological.map(
        (item, idx) =>
          `## ${idx + 1}. ${item.question}\n*Engine: ${item.modelUsed || "grounded"}*\n\n${item.answer}\n\n---\n`
      )
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentRepo.owner}_${currentRepo.repo}_study_guide.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!currentRepo) {
    return (
      <Card className="p-8 text-center max-w-xl mx-auto my-12 space-y-4 bg-theme-surface border-theme-border">
        <div className="w-12 h-12 rounded-full bg-theme-blue/10 border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto shadow-xs">
          <Bot className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-theme-text">No Active Repository</h2>
          <p className="text-xs text-theme-text-muted mt-1 leading-relaxed">
            Import any public GitHub repository or try the pre-recorded sample to explore code,
            trace symbols, and ask questions grounded in real lines.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link href="/">
            <Button variant="secondary" size="md">
              Go Home
            </Button>
          </Link>
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              setIsSampleMode(true);
              setCurrentRepo(SAMPLE_SWR_REPO);
              saveRecentRepo(SAMPLE_SWR_REPO);
            }}
            className="border-theme-warning/30 text-theme-warning-text hover:bg-theme-warning/10"
          >
            Sample Analysis (Pre-recorded)
          </Button>
          <Button variant="primary" size="md" onClick={() => setIsImportModalOpen(true)}>
            Import Repository
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-theme-border gap-3">
        <div>
          <h1 className="text-lg font-semibold text-theme-text font-mono flex items-center gap-2">
            <Bot className="w-5 h-5 text-theme-blue" />
            <span>Code Assistant &amp; Learning Workbench</span>
          </h1>
          <p className="text-xs text-theme-text-muted mt-0.5 font-mono">
            Evidence-grounded exploration and synthesis for {currentRepo.owner}/{currentRepo.repo}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {engineMode === "openai-compatible" ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-green/10 border border-theme-green/30 text-xs font-mono text-theme-green">
              <Globe className="w-3.5 h-3.5 text-theme-green" />
              <span>AI Mode: BYO Key ({byoModel})</span>
            </div>
          ) : engineMode === "ollama" ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-blue/10 border border-theme-blue/30 text-xs font-mono text-theme-blue">
              <Laptop className="w-3.5 h-3.5 text-theme-blue" />
              <span>AI Mode: Local Ollama ({ollamaModel})</span>
            </div>
          ) : engineMode === "hosted" ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-blue/10 border border-theme-blue/30 text-xs font-mono text-theme-blue">
              <Sparkles className="w-3.5 h-3.5 text-theme-blue" />
              <span>
                {hostedCap.available
                  ? `AI Mode: Hosted Free (${hostedCap.model})`
                  : "AI Mode: Hosted (Needs Key)"}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted">
              <Sliders className="w-3.5 h-3.5 text-theme-text-muted" />
              <span>AI Mode: Offline (Deterministic AST/Symbol Search)</span>
            </div>
          )}

          {/* Context Budget */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-surface border border-theme-border text-xs font-mono text-theme-text-muted shadow-xs">
            <Layers className="w-3.5 h-3.5 text-theme-blue" />
            <select
              value={contextTokenBudget}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setContextTokenBudget(val);
                try {
                  localStorage.setItem("REPOPILOT_CONTEXT_BUDGET", val.toString());
                } catch {}
              }}
              className="bg-transparent text-theme-text font-mono text-xs focus:outline-none cursor-pointer"
              title="Context Token Budget"
            >
              <option value={2000} className="bg-theme-surface text-theme-text">
                2,000 tokens
              </option>
              <option value={4000} className="bg-theme-surface text-theme-text">
                4,000 tokens
              </option>
              <option value={8000} className="bg-theme-surface text-theme-text">
                8,000 tokens
              </option>
              <option value={16000} className="bg-theme-surface text-theme-text">
                16,000 tokens
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !isSampleMode;
              setIsSampleMode(next);
              if (next && (!currentRepo || currentRepo.repo !== "swr")) {
                setCurrentRepo(SAMPLE_SWR_REPO);
                saveRecentRepo(SAMPLE_SWR_REPO);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono transition-all cursor-pointer ${
              isSampleMode
                ? "bg-theme-warning-surface border-theme-warning/30 text-theme-warning-text font-semibold shadow-xs"
                : "bg-theme-surface border-theme-border text-theme-text-muted hover:text-theme-text"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-theme-warning-text" />
            <span>{isSampleMode ? "Sample Active" : "Sample"}</span>
          </button>

          <Link href="/settings/ai">
            <Button
              variant="secondary"
              size="sm"
              icon={<Cpu className="w-3.5 h-3.5 text-theme-blue" />}
            >
              Choose AI Setup
            </Button>
          </Link>
        </div>
      </div>

      {/* Inline 4-Engine Switcher & Learning Goal Selector */}
      <ProviderWorkbench
        engineMode={engineMode}
        onSelectEngineMode={handleSelectEngineMode}
        learningMode={learningMode}
        onSelectLearningMode={setLearningMode}
        hostedCap={hostedCap}
        ollamaDiag={ollamaDiag}
        ollamaUrl={ollamaUrl}
        onChangeOllamaUrl={setOllamaUrl}
        ollamaModel={ollamaModel}
        onChangeOllamaModel={setOllamaModel}
        onProbeOllama={probeOllama}
        probingOllama={probingOllama}
        byoConfigured={byoConfigured}
        byoModel={byoModel}
        onSaveByoCredentials={handleSaveByoCredentials}
        onClearByoCredentials={handleClearByoCredentials}
      />

      {isSampleMode && (
        <div className="p-3 rounded-xl bg-theme-warning-surface border border-theme-warning/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-theme-warning-text">
          <span>
            <strong>Sample Mode Active:</strong> Showing pre-recorded citations for{" "}
            <code>vercel/swr</code> (SHA <code>5d80486</code>).
          </span>
          <button
            type="button"
            onClick={() => setIsSampleMode(false)}
            className="text-[11px] hover:underline cursor-pointer font-semibold"
          >
            Switch to Live Analysis
          </button>
        </div>
      )}

      {/* Question Composer + Repo-Tailored Smart Prompts */}
      <div className="relative z-10">
        <Card className="p-3.5 sm:p-4 space-y-3 bg-theme-surface border-theme-border shadow-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(question);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="flex-1">
              <Input
                type="text"
                placeholder={`Ask anything about ${currentRepo.owner}/${currentRepo.repo} (functions, architecture, flow, bugs)...`}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={loading}
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handlePasteFromClipboard}
                icon={<ClipboardPaste className="w-4 h-4" />}
              >
                Paste
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={loading}
                icon={<Send className="w-4 h-4" />}
              >
                Ask Codebase
              </Button>
            </div>
          </form>

          {error && <p className="text-xs text-theme-danger font-mono">{error}</p>}

          <div className="pt-2 border-t border-theme-border space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-theme-text-muted uppercase tracking-wider font-semibold">
                Tailored Prompts ({learningMode.toUpperCase()} mode):
              </span>
              <div className="flex items-center gap-3 text-[11px] font-mono">
                {history.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleExportStudyGuide}
                      className="text-theme-blue hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Export Study Guide</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSaveModalOpen(true)}
                      className="text-theme-blue hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Bookmark className="w-3 h-3" />
                      <span>Save Snapshot</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistory([])}
                      className="text-theme-text-muted hover:text-theme-danger inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  </>
                )}
                <Link
                  href="/architecture"
                  className="text-theme-blue hover:underline inline-flex items-center gap-1"
                >
                  <span>3D &amp; Mermaid Map</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {smartPrompts.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => {
                    setQuestion(sq);
                    void handleAsk(sq);
                  }}
                  disabled={loading}
                  className="px-2.5 py-1 rounded-full bg-theme-surface-alt hover:bg-theme-surface border border-theme-border hover:border-theme-blue/40 text-[11px] font-mono text-theme-text-muted hover:text-theme-text transition-colors text-left cursor-pointer"
                >
                  {sq}
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {/* Interactive Conversation & Study Thread */}
      <div ref={threadTopRef} className="space-y-4">
        {loading && pendingQuestion && (
          <Card className="p-5 space-y-3 bg-theme-surface border-theme-blue/40 shadow-xs">
            <div className="flex items-center justify-between gap-2 text-xs font-mono">
              <div className="flex items-center gap-2 text-theme-blue font-semibold">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Analyzing &ldquo;{pendingQuestion}&rdquo;...</span>
              </div>
              <Badge variant="primary" size="sm">
                {engineMode}
              </Badge>
            </div>
            <p className="text-[11px] font-mono text-theme-text-muted">
              Searching indexed files, extracting AST/lexical symbols, and verifying line ranges in{" "}
              {currentRepo.owner}/{currentRepo.repo}...
            </p>
          </Card>
        )}

        {error && !loading && (
          <Card className="p-4 bg-theme-danger-surface border-theme-danger/40 text-xs font-mono text-theme-danger flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </Card>
        )}

        {history.length === 0 && !loading && (
          <Card className="p-8 text-center space-y-3 bg-theme-surface border-theme-border">
            <Bot className="w-8 h-8 text-theme-blue mx-auto opacity-80" />
            <h3 className="text-sm font-mono font-semibold text-theme-text">
              Ready to Explore {currentRepo.owner}/{currentRepo.repo}
            </h3>
            <p className="text-xs text-theme-text-muted max-w-lg mx-auto leading-relaxed">
              Pick an engine &amp; learning goal above, then ask any question — from understanding
              modules and tracing specific functions to hunting edge-case bugs. Every claim is
              verified against actual repository lines.
            </p>
          </Card>
        )}

        {history.map((item) => {
          const hasMermaid = item.answer.includes("```mermaid");

          return (
            <Card
              key={item.id}
              className="p-5 space-y-4 bg-theme-surface border-theme-border shadow-card"
            >
              <div className="flex flex-wrap items-center justify-between border-b border-theme-border pb-2.5 gap-2">
                <span className="text-sm font-semibold text-theme-text font-mono flex items-center gap-2">
                  <span className="text-theme-blue font-bold">Q:</span>
                  <span>{item.question}</span>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {item.learningMode && (
                    <Badge variant="neutral" size="sm">
                      {item.learningMode}
                    </Badge>
                  )}
                  {(item.isSampleAnalysis || item.sampleBadge) && (
                    <Badge variant="warning" size="sm" className="font-mono">
                      Pre-recorded example
                    </Badge>
                  )}
                  {item.modelUsed && (
                    <Badge variant="primary" size="sm">
                      {item.modelUsed}
                    </Badge>
                  )}
                  <span className="text-[11px] font-mono text-theme-text-muted">
                    {item.timestamp}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyAnswer(item.id, item.answer)}
                    className="p-1 rounded text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors cursor-pointer"
                    title="Copy full answer"
                  >
                    {copiedItemId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-theme-green" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {(item.contextMeta || item.contextSummary) &&
                (() => {
                  const meta = item.contextMeta || {
                    tokenBudget: item.contextSummary?.tokenBudget || 4000,
                    includedFiles: item.contextSummary?.includedFiles || [],
                    droppedFiles: item.contextSummary?.droppedFiles || [],
                    filesIncluded:
                      item.contextSummary?.filesIncluded ??
                      item.contextSummary?.includedFiles?.length ??
                      0,
                    filesDropped:
                      item.contextSummary?.filesDropped ?? item.contextSummary?.omittedCount ?? 0
                  };
                  if (meta.filesIncluded === 0 && meta.filesDropped === 0) return null;
                  const isExpanded = !!expandedContexts[item.id];
                  return (
                    <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-text-muted space-y-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedContexts((prev) => ({ ...prev, [item.id]: !isExpanded }))
                        }
                        className="w-full flex flex-wrap items-center justify-between gap-2 cursor-pointer select-none text-left"
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-theme-text">
                          <FileCode className="w-3.5 h-3.5 text-theme-blue" />
                          <span>
                            Retrieved Context: {meta.filesIncluded} files ({meta.filesDropped}{" "}
                            dropped)
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span>Budget: {meta.tokenBudget.toLocaleString()} tokens</span>
                          <span className="text-theme-blue font-semibold">
                            {isExpanded ? "Hide ▲" : "Details ▼"}
                          </span>
                        </div>
                      </button>
                      {isExpanded && (
                        <div className="space-y-1.5 pt-1.5 border-t border-theme-border/60">
                          {meta.includedFiles.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 text-[10px]">
                              <span>Included:</span>
                              {meta.includedFiles.map((f) => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded bg-theme-surface border border-theme-border text-theme-blue font-medium"
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          )}
                          {meta.droppedFiles.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 text-[10px]">
                              <span className="text-theme-warning-text">Dropped:</span>
                              {meta.droppedFiles.map((f) => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded bg-theme-surface border border-theme-border text-theme-text-muted line-through"
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

              {item.qualityWarning && (
                <div className="p-2 rounded bg-theme-warning-surface border border-theme-warning/30 text-theme-warning-text text-[11px] font-mono flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.qualityWarning}</span>
                </div>
              )}

              {item.citationWarning && (
                <div className="p-2 rounded bg-theme-blue/10 border border-theme-blue/30 text-theme-blue text-[11px] font-mono flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.citationWarning}</span>
                </div>
              )}

              {item.limitations && item.limitations.length > 0 && (
                <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border text-[11px] font-mono text-theme-text-muted flex items-center justify-between gap-2">
                  <span>{item.limitations[0]}</span>
                </div>
              )}

              {/* Rich Interactive Markdown Answer with clickable inline citations */}
              <MarkdownAnswer
                content={item.answer}
                repoKey={`${currentRepo.owner}/${currentRepo.repo}`}
                commitSha={currentRepo.selectedRevision}
                onSelectCitation={handleOpenCitationPreview}
              />

              {hasMermaid && (
                <div className="p-3.5 rounded-lg bg-theme-surface-alt border border-theme-border flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                  <div className="flex items-center gap-2 text-theme-blue">
                    <GitBranch className="w-4 h-4 shrink-0" />
                    <span className="font-semibold text-theme-text">
                      GitHub Mermaid Diagram Ready
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyMermaidOnly(item.id, item.answer)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-theme-surface border border-theme-blue/40 text-theme-blue text-xs font-medium cursor-pointer"
                    >
                      {copiedMermaidId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-theme-green" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedMermaidId === item.id ? "Copied for GitHub!" : "Copy Mermaid"}
                      </span>
                    </button>
                    <Link href="/architecture">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Network className="w-3.5 h-3.5" />}
                      >
                        Open All 8 Diagrams →
                      </Button>
                    </Link>
                  </div>
                </div>
              )}

              {item.citations.length > 0 && (
                <div className="pt-3 border-t border-theme-border space-y-2">
                  <span className="text-[11px] font-mono text-theme-text-muted uppercase tracking-wider block font-semibold">
                    Grounding Source References:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {item.citations.map((cit, idx) => {
                      const val = item.validatedCitations?.find(
                        (v) => v.filePath === cit.filePath && v.startLine === cit.startLine
                      );
                      const isWeak = val?.isWeakSupport || val?.supportStatus === "weak";
                      const isUnverified = val ? !val.isValid : false;

                      return (
                        <div
                          key={idx}
                          className={`p-2.5 rounded-lg bg-theme-surface-alt hover:bg-theme-surface border ${
                            isUnverified
                              ? "border-theme-danger/40"
                              : isWeak
                                ? "border-theme-warning/40"
                                : "border-theme-border hover:border-theme-blue/40"
                          } transition-colors group font-mono text-xs space-y-2`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenCitationPreview(cit)}
                              className="flex items-center gap-1.5 truncate text-left cursor-pointer hover:text-theme-blue"
                            >
                              <FileCode className="w-3.5 h-3.5 text-theme-blue shrink-0" />
                              <span className="text-theme-text font-medium truncate group-hover:text-theme-blue">
                                {cit.filePath}
                              </span>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] text-theme-text-muted">
                                L{cit.startLine}-{cit.endLine}
                              </span>
                              {isUnverified ? (
                                <Badge variant="danger" size="sm">
                                  Unverified
                                </Badge>
                              ) : isWeak ? (
                                <Badge variant="warning" size="sm">
                                  Weak
                                </Badge>
                              ) : (
                                <Badge variant="success" size="sm">
                                  Verified
                                </Badge>
                              )}
                            </div>
                          </div>
                          {cit.codeSnippet && (
                            <div className="text-[10px] text-theme-text-muted truncate bg-theme-surface p-1 rounded border border-theme-border">
                              {cit.codeSnippet.split("\n")[0]}
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleOpenCitationPreview(cit)}
                              className="text-[11px] text-theme-blue hover:underline font-medium cursor-pointer"
                            >
                              Inspect Lines {cit.startLine}-{cit.endLine}
                            </button>
                            <Link
                              href={`/explore?file=${encodeURIComponent(cit.filePath)}&line=${cit.startLine}`}
                              className="text-[11px] text-theme-text-muted hover:text-theme-text inline-flex items-center gap-1"
                            >
                              <span>Open in Explorer</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {item.uncitedClaims && item.uncitedClaims.length > 0 && (
                <div className="p-3 rounded-lg bg-theme-warning-surface border border-theme-warning/30 text-theme-warning-text text-xs font-mono space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Uncited claims detected ({item.uncitedClaims.length}):</span>
                  </div>
                  <ul className="space-y-1 list-disc list-inside text-[11px]">
                    {item.uncitedClaims.map((claim, idx) => (
                      <li key={idx}>
                        &ldquo;{claim.sentence}&rdquo; —{" "}
                        <span className="font-semibold underline">{claim.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Inline Code Evidence Modal */}
      {previewCitation && (
        <div
          role="dialog"
          aria-label={`Code preview for ${previewCitation.filePath}`}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <Card className="max-w-3xl w-full bg-theme-surface border border-theme-border rounded-xl shadow-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-theme-border bg-theme-surface-alt flex items-center justify-between gap-2 font-mono text-xs">
              <div className="flex items-center gap-2 truncate">
                <FileCode className="w-4 h-4 text-theme-blue shrink-0" />
                <span className="font-semibold text-theme-text truncate">
                  {previewCitation.filePath}
                </span>
                <Badge variant="primary" size="sm">
                  L{previewCitation.startLine}-{previewCitation.endLine}
                </Badge>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  href={`/explore?file=${encodeURIComponent(previewCitation.filePath)}&line=${previewCitation.startLine}`}
                  className="text-theme-blue hover:underline inline-flex items-center gap-1"
                >
                  <span>Full File</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
                <button
                  type="button"
                  onClick={() => setPreviewCitation(null)}
                  aria-label="Close code preview"
                  className="p-1 rounded hover:bg-theme-surface text-theme-text-muted hover:text-theme-text cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="max-h-[65vh] overflow-auto bg-theme-surface p-4 font-mono text-xs leading-relaxed">
              {previewCitation.lines.map((line, i) => {
                const lineNum = previewCitation.baseLine + i;
                const isHighlighted =
                  lineNum >= previewCitation.startLine && lineNum <= previewCitation.endLine;
                return (
                  <div
                    key={lineNum}
                    className={`flex gap-4 px-2 py-0.5 rounded ${
                      isHighlighted
                        ? "bg-theme-blue/10 text-theme-text font-medium"
                        : "text-theme-text-muted"
                    }`}
                  >
                    <span className="w-10 shrink-0 text-right select-none text-theme-text-subtle">
                      {lineNum}
                    </span>
                    <pre className="whitespace-pre-wrap break-all flex-1">{line || " "}</pre>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      <SaveSnapshotModal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} />
    </div>
  );
}
