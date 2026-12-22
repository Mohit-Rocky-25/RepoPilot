"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle,
  XCircle,
  RefreshCw,
  Cpu,
  ShieldCheck,
  AlertCircle,
  Save,
  Copy,
  Check,
  Laptop,
  ArrowLeft,
  Key,
  Globe,
  Trash2,
  Sliders,
  Sparkles
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { diagnoseOllamaConnection, type OllamaDiagnosticResult } from "@/lib/ollamaDiagnostics";
import { copyTextToClipboard } from "@/lib/clipboard";

type ProviderMode = "hosted" | "ollama" | "openai-compatible" | "offline";

interface HostedCapInfo {
  available: boolean;
  flagEnabled: boolean;
  configured: boolean;
  model: string;
  rateLimit: string;
}

export default function AISettingsPage() {
  const { aiConfig, setAiConfig } = useRepository();

  // Mode selection
  const [activeMode, setActiveMode] = useState<ProviderMode>("ollama");

  // Hosted capability info
  const [hostedCap, setHostedCap] = useState<HostedCapInfo>({
    available: false,
    flagEnabled: false,
    configured: false,
    model: "gpt-4o-mini",
    rateLimit: "3 req/hr per IP"
  });

  // Local Ollama states
  const [ollamaUrl, setOllamaUrl] = useState(aiConfig.baseUrl || "http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState(aiConfig.modelName || "qwen2.5-coder:1.5b");
  const [testingOllama, setTestingOllama] = useState(false);
  const [ollamaDiag, setOllamaDiag] = useState<OllamaDiagnosticResult | null>(null);
  const [corsTab, setCorsTab] = useState<"unix" | "powershell">("powershell");

  // BYO Key states (sessionStorage ONLY)
  const [byoBaseUrl, setByoBaseUrl] = useState("https://api.openai.com/v1");
  const [byoKey, setByoKey] = useState("");
  const [byoModel, setByoModel] = useState("gpt-4o-mini");
  const [testingByo, setTestingByo] = useState(false);
  const [byoStatus, setByoStatus] = useState<{
    isAvailable: boolean;
    models: string[];
    error?: string;
  } | null>(null);

  const [copiedCmd, setCopiedCmd] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const initialOllamaUrlRef = useRef(aiConfig.baseUrl || "http://localhost:11434");

  const flashSaved = useCallback((msg: string) => {
    setSaveMessage(msg);
    window.setTimeout(() => {
      setSaveMessage((cur) => (cur === msg ? null : cur));
    }, 3000);
  }, []);

  const testOllama = useCallback(async (urlOverride?: string) => {
    const targetUrl = (urlOverride ?? ollamaUrl).trim() || "http://localhost:11434";
    setTestingOllama(true);
    setOllamaDiag(null);
    try {
      const diag = await diagnoseOllamaConnection(targetUrl);
      setOllamaDiag(diag);
      return diag;
    } finally {
      setTestingOllama(false);
    }
  }, [ollamaUrl]);

  // Hydrate saved state & probe capabilities ONCE on mount (never on every keystroke)
  useEffect(() => {
    let resolvedOllamaUrl = initialOllamaUrlRef.current;
    try {
      const storedCfg = localStorage.getItem("REPOPILOT_AI_CONFIG");
      if (storedCfg) {
        const parsed = JSON.parse(storedCfg);
        if (typeof parsed?.baseUrl === "string" && parsed.baseUrl.trim()) {
          resolvedOllamaUrl = parsed.baseUrl.trim();
          setOllamaUrl(resolvedOllamaUrl);
        }
        if (typeof parsed?.modelName === "string" && parsed.modelName.trim()) {
          setOllamaModel(parsed.modelName.trim());
        }
      }

      const savedMode = sessionStorage.getItem("REPOPILOT_AI_PROVIDER") as ProviderMode | null;
      if (
        savedMode === "hosted" ||
        savedMode === "ollama" ||
        savedMode === "openai-compatible" ||
        savedMode === "offline"
      ) {
        setActiveMode(savedMode);
      }

      const savedKey = sessionStorage.getItem("REPOPILOT_BYO_AI_KEY");
      if (savedKey) setByoKey(savedKey);

      const savedBaseUrl = sessionStorage.getItem("REPOPILOT_BYO_AI_BASE_URL");
      if (savedBaseUrl) setByoBaseUrl(savedBaseUrl);

      const savedModel = sessionStorage.getItem("REPOPILOT_BYO_AI_MODEL");
      if (savedModel) setByoModel(savedModel);
    } catch {}

    let cancelled = false;
    fetch("/api/ai/capabilities")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.providers?.hosted) return;
        const h = data.providers.hosted;
        setHostedCap({
          available: Boolean(h.available),
          flagEnabled: Boolean(h.flagEnabled),
          configured: Boolean(h.configured),
          model: h.model || "gpt-4o-mini",
          rateLimit: h.rateLimit || "3 req/hr per IP"
        });
      })
      .catch(() => {});

    void diagnoseOllamaConnection(resolvedOllamaUrl).then((diag) => {
      if (!cancelled) setOllamaDiag(diag);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const persistAiConfig = useCallback(
    (updated: typeof aiConfig) => {
      setAiConfig(updated);
      try {
        localStorage.setItem("REPOPILOT_AI_CONFIG", JSON.stringify(updated));
      } catch {}
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("repopilot-ai-mode-change"));
      }
    },
    [setAiConfig]
  );

  const selectHostedMode = () => {
    setActiveMode("hosted");
    try {
      sessionStorage.setItem("REPOPILOT_AI_PROVIDER", "hosted");
    } catch {}
    persistAiConfig({
      ...aiConfig,
      provider: "none",
      modelName: hostedCap.model,
      isAvailable: hostedCap.available
    });
    flashSaved(
      hostedCap.available
        ? `Switched to Hosted Free AI (${hostedCap.model}).`
        : "Selected Hosted Free AI (requires server key; falls back to Deterministic mode)."
    );
  };

  const testByoKey = async () => {
    if (!byoKey.trim()) {
      setByoStatus({
        isAvailable: false,
        models: [],
        error: "Please enter your API key first."
      });
      return;
    }

    setTestingByo(true);
    setByoStatus(null);
    try {
      const res = await fetch("/api/ai/capabilities", {
        headers: {
          "x-ai-key": byoKey.trim(),
          "x-ai-base-url": byoBaseUrl.trim()
        }
      });
      const data = await res.json();
      const customData = data.providers?.["openai-compatible"];
      setByoStatus({
        isAvailable: Boolean(customData?.available),
        models: customData?.models || [],
        error: customData?.error
      });

      if (customData?.available) {
        // Save to sessionStorage ONLY
        sessionStorage.setItem("REPOPILOT_BYO_AI_KEY", byoKey.trim());
        sessionStorage.setItem("REPOPILOT_BYO_AI_BASE_URL", byoBaseUrl.trim());
        sessionStorage.setItem("REPOPILOT_BYO_AI_MODEL", byoModel.trim());
        sessionStorage.setItem("REPOPILOT_AI_PROVIDER", "openai-compatible");
        setActiveMode("openai-compatible");
        persistAiConfig({
          ...aiConfig,
          provider: "none",
          baseUrl: byoBaseUrl.trim(),
          modelName: byoModel.trim(),
          isAvailable: true
        });
        flashSaved(`BYO Key verified and saved in sessionStorage (${byoModel.trim()}).`);
      }
    } catch (e) {
      setByoStatus({
        isAvailable: false,
        models: [],
        error: e instanceof Error ? e.message : "Failed to validate custom API key."
      });
    } finally {
      setTestingByo(false);
    }
  };

  const saveOllamaSettings = async () => {
    // Do NOT wipe user's saved BYO key when switching to / saving Ollama settings
    try {
      sessionStorage.setItem("REPOPILOT_AI_PROVIDER", "ollama");
    } catch {}
    setActiveMode("ollama");
    const cleanUrl = ollamaUrl.trim() || "http://localhost:11434";
    const cleanModel = ollamaModel.trim() || "qwen2.5-coder:7b";
    setOllamaUrl(cleanUrl);
    setOllamaModel(cleanModel);
    const diag = await testOllama(cleanUrl);
    persistAiConfig({
      ...aiConfig,
      provider: "ollama",
      baseUrl: cleanUrl,
      modelName: cleanModel,
      isAvailable: diag?.status === "connected"
    });
    flashSaved(`Ollama settings saved (${cleanModel} @ ${cleanUrl}).`);
  };

  const setOfflineMode = () => {
    try {
      sessionStorage.setItem("REPOPILOT_AI_PROVIDER", "offline");
    } catch {}
    setActiveMode("offline");
    persistAiConfig({
      ...aiConfig,
      provider: "none",
      modelName: "grounded-deterministic",
      isAvailable: false
    });
    flashSaved("Switched to Offline Mode (Deterministic AST & symbol search).");
  };

  const clearByoKey = () => {
    try {
      sessionStorage.removeItem("REPOPILOT_BYO_AI_KEY");
      sessionStorage.removeItem("REPOPILOT_BYO_AI_BASE_URL");
      sessionStorage.removeItem("REPOPILOT_BYO_AI_MODEL");
      sessionStorage.removeItem("REPOPILOT_AI_PROVIDER");
    } catch {}
    setByoKey("");
    setByoStatus(null);
    setActiveMode("ollama");
    persistAiConfig({
      ...aiConfig,
      provider: "ollama",
      baseUrl: ollamaUrl,
      modelName: ollamaModel,
      isAvailable: ollamaDiag?.status === "connected"
    });
    flashSaved("BYO API key cleared from sessionStorage.");
  };

  const copyCommand = (cmd: string) => {
    void copyTextToClipboard(cmd).then((ok) => {
      if (ok) {
        setCopiedCmd(true);
        setTimeout(() => setCopiedCmd(false), 2000);
      }
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-theme-border pb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link
              href="/settings"
              className="text-xs font-mono text-theme-text-muted hover:text-theme-text flex items-center gap-1 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Settings
            </Link>
            <span className="text-theme-text-muted">/</span>
            <span className="text-xs font-mono text-theme-text">AI Provider</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-theme-text">
            AI Provider &amp; Neural Reasoning Configuration
          </h1>
          <p className="text-xs text-theme-text-muted mt-1 max-w-xl">
            Choose how RepoPilot runs grounded AI investigations: hosted free tier (when enabled), free via local Ollama, bring your own OpenAI-compatible API key, or offline deterministic mode.
          </p>
        </div>

        {/* Global Active Badge */}
        <div className="flex flex-col sm:items-end gap-1 shrink-0">
          <span className="text-[10px] font-mono uppercase tracking-wider text-theme-text-muted">
            Active Provider Mode
          </span>
          {activeMode === "openai-compatible" ? (
            <Badge variant="success" className="px-3 py-1 font-mono text-xs">
              AI: Your API Key
            </Badge>
          ) : activeMode === "hosted" ? (
            <Badge variant={hostedCap.available ? "primary" : "warning"} className="px-3 py-1 font-mono text-xs">
              {hostedCap.available ? "AI: Hosted Free Tier" : "AI: Hosted (Needs Server Key)"}
            </Badge>
          ) : activeMode === "ollama" && ollamaDiag?.status === "connected" ? (
            <Badge variant="primary" className="px-3 py-1 font-mono text-xs">
              AI: Local Ollama
            </Badge>
          ) : (
            <Badge variant="neutral" className="px-3 py-1 font-mono text-xs">
              AI: Offline (Deterministic Only)
            </Badge>
          )}
        </div>
      </div>

      {saveMessage && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl bg-theme-green-surface border border-theme-green/30 text-theme-green-text text-xs font-mono flex items-center gap-2"
        >
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {/* Mode Explanation Banner */}
      <div className="p-4 rounded-xl bg-theme-surface border border-theme-border flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-theme-blue shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <p className="font-semibold text-theme-text">
            {activeMode === "openai-compatible" && "Mode: Bring-Your-Own Key — Neural synthesis via your configured OpenAI-compatible endpoint."}
            {activeMode === "hosted" && `Mode: Hosted Free AI (${hostedCap.rateLimit}) — Server-managed synthesis when enabled by deployment env variables.`}
            {activeMode === "ollama" && "Mode: Local Ollama ($0) — Zero API costs; inference runs entirely on your local machine."}
            {activeMode === "offline" && "Mode: Offline Deterministic — AST symbol parsing, keyword search, and Mermaid diagram generation with verified citations."}
          </p>
          <p className="text-theme-text-muted">
            All repository exploration, search, and architecture analysis work with no AI required.
            Your API keys are stored <strong>strictly in sessionStorage</strong> and never touch any database or server storage.
          </p>
        </div>
      </div>

      {/* Choose Your AI Setup Panel */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-theme-text flex items-center gap-2">
              <Cpu className="w-4 h-4 text-theme-blue" />
              Choose Your AI Setup
            </h2>
            <p className="text-xs text-theme-text-muted mt-0.5">
              Select how RepoPilot runs grounded reasoning. Match your hardware capacity, privacy requirements, or zero-AI preference.
            </p>
          </div>
          <Badge
            variant={
              activeMode === "openai-compatible"
                ? "success"
                : activeMode === "ollama" || activeMode === "hosted"
                ? "primary"
                : "neutral"
            }
            className="font-mono text-xs w-fit"
          >
            Active:{" "}
            {activeMode === "openai-compatible"
              ? "Bring-Your-Own Key"
              : activeMode === "hosted"
              ? "Hosted Free AI"
              : activeMode === "ollama"
              ? "Local Ollama"
              : "Offline Mode"}
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* 1. Hosted Free AI */}
          <button
            type="button"
            aria-pressed={activeMode === "hosted"}
            onClick={selectHostedMode}
            className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-theme-blue ${
              activeMode === "hosted"
                ? "bg-theme-surface-alt border-theme-blue ring-2 ring-theme-blue/30 shadow-sm"
                : "bg-theme-surface border-theme-border hover:border-theme-border-hover"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2 gap-1">
                <span className="font-mono text-xs font-bold text-theme-text flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-theme-blue shrink-0" />
                  Hosted Free AI
                </span>
                <Badge variant={hostedCap.available ? "success" : "warning"} className="text-[10px] font-mono shrink-0">
                  {hostedCap.available ? "Ready" : "Setup"}
                </Badge>
              </div>
              <p className="text-xs text-theme-text-muted mb-3 leading-relaxed">
                Uses the server-configured hosted model when enabled by the deployment operator.
              </p>
              <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5 text-[11px] font-mono">
                <div className="text-theme-blue-text font-semibold">
                  Rate Limit &amp; Model:
                </div>
                <div className="text-theme-text">• {hostedCap.model}</div>
                <div className="text-theme-text">• {hostedCap.rateLimit}</div>
                {!hostedCap.available && (
                  <div className="text-[10px] text-theme-warning-text pt-0.5">
                    Server key unset; uses Deterministic fallback.
                  </div>
                )}
              </div>
            </div>
            <div className="pt-3 mt-3 border-t border-theme-border flex items-center justify-between text-xs font-mono">
              <span className="text-theme-text-muted">Provider Cost:</span>
              <span className="text-theme-green-text font-semibold">$0 (Quota-limited)</span>
            </div>
          </button>

          {/* 2. Local Ollama */}
          <button
            type="button"
            aria-pressed={activeMode === "ollama"}
            onClick={() => setActiveMode("ollama")}
            className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-theme-blue ${
              activeMode === "ollama"
                ? "bg-theme-surface-alt border-theme-blue ring-2 ring-theme-blue/30 shadow-sm"
                : "bg-theme-surface border-theme-border hover:border-theme-border-hover"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2 gap-1">
                <span className="font-mono text-xs font-bold text-theme-text flex items-center gap-1.5">
                  <Laptop className="w-4 h-4 text-theme-blue shrink-0" />
                  Local Ollama
                </span>
                <Badge variant="primary" className="text-[10px] font-mono shrink-0">Private · Free</Badge>
              </div>
              <p className="text-xs text-theme-text-muted mb-3 leading-relaxed">
                Runs open-weights models directly on your hardware. Complete privacy with zero cloud fees.
              </p>
              <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5 text-[11px] font-mono">
                <div className="text-theme-blue-text font-semibold flex items-center gap-1">
                  <Activity className="w-3 h-3" />
                  Hardware Guidance:
                </div>
                <div className="text-theme-text">
                  • <strong>16 GB RAM</strong>: Recommend <strong>7B model</strong> (e.g. <code>qwen2.5-coder:7b</code>)
                </div>
                <div className="text-theme-text">
                  • <strong>8 GB RAM</strong>: Recommend <strong>1.5B model</strong> (e.g. <code>qwen2.5-coder:1.5b</code>)
                </div>
                <div className="text-[10px] text-theme-warning-text pt-0.5">
                  Hardware limited: inference speed and multi-file reasoning capacity depend on your local hardware.
                </div>
              </div>
            </div>
            <div className="pt-3 mt-3 border-t border-theme-border flex items-center justify-between text-xs font-mono">
              <span className="text-theme-text-muted">Provider Cost:</span>
              <span className="text-theme-green-text font-semibold">$0 (Always Free)</span>
            </div>
          </button>

          {/* 3. Bring Your Own Key */}
          <button
            type="button"
            aria-pressed={activeMode === "openai-compatible"}
            onClick={() => setActiveMode("openai-compatible")}
            className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-theme-blue ${
              activeMode === "openai-compatible"
                ? "bg-theme-surface-alt border-theme-blue ring-2 ring-theme-blue/30 shadow-sm"
                : "bg-theme-surface border-theme-border hover:border-theme-border-hover"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2 gap-1">
                <span className="font-mono text-xs font-bold text-theme-text flex items-center gap-1.5">
                  <Key className="w-4 h-4 text-theme-blue shrink-0" />
                  Bring-Your-Own Key
                </span>
                <Badge variant="success" className="text-[10px] font-mono shrink-0">Best Quality</Badge>
              </div>
              <p className="text-xs text-theme-text-muted mb-3 leading-relaxed">
                Connect OpenAI, Groq, OpenRouter, or DeepSeek. Best quality and multi-file context synthesis.
              </p>
              <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5 text-[11px] font-mono">
                <div className="text-theme-green-text font-semibold flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  Provider Limits &amp; Security:
                </div>
                <div className="text-theme-text">
                  • Keys kept <strong>strictly in browser sessionStorage</strong>
                </div>
                <div className="text-theme-text">
                  • Never saved to disk, server logs, or databases
                </div>
                <div className="text-[10px] text-theme-warning-text pt-0.5">
                  Provider limits &amp; per-token usage costs apply.
                </div>
              </div>
            </div>
            <div className="pt-3 mt-3 border-t border-theme-border flex items-center justify-between text-xs font-mono">
              <span className="text-theme-text-muted">Provider Cost:</span>
              <span className="text-theme-text-muted font-semibold">Provider Rates</span>
            </div>
          </button>

          {/* 4. Offline Mode */}
          <button
            type="button"
            aria-pressed={activeMode === "offline"}
            onClick={setOfflineMode}
            className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-theme-blue ${
              activeMode === "offline"
                ? "bg-theme-surface-alt border-theme-blue ring-2 ring-theme-blue/30 shadow-sm"
                : "bg-theme-surface border-theme-border hover:border-theme-border-hover"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2 gap-1">
                <span className="font-mono text-xs font-bold text-theme-text flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-theme-blue shrink-0" />
                  Offline Mode
                </span>
                <Badge variant="neutral" className="text-[10px] font-mono shrink-0">Always Works</Badge>
              </div>
              <p className="text-xs text-theme-text-muted mb-3 leading-relaxed">
                Deterministic keyword and AST symbol search. Zero AI models, zero cloud APIs, zero setup needed.
              </p>
              <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1.5 text-[11px] font-mono">
                <div className="text-theme-text font-semibold flex items-center gap-1">
                  <CheckCircle className="w-3 h-3 text-theme-green" />
                  Operational Guarantee:
                </div>
                <div className="text-theme-text">
                  • Instant query latency (&lt; 5 ms)
                </div>
                <div className="text-theme-text">
                  • Tree-sitter AST symbol extraction &amp; lexical ranking
                </div>
                <div className="text-[10px] text-theme-text-muted pt-0.5">
                  Always works, even in air-gapped environments.
                </div>
              </div>
            </div>
            <div className="pt-3 mt-3 border-t border-theme-border flex items-center justify-between text-xs font-mono">
              <span className="text-theme-text-muted">Provider Cost:</span>
              <span className="text-theme-green-text font-semibold">$0 (Always Free)</span>
            </div>
          </button>
        </div>
      </div>

      {/* Mode Details Section */}
      {activeMode === "hosted" && (
        <Card className="p-6 space-y-3 bg-theme-surface border-theme-border">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-theme-blue" />
            <h2 className="text-base font-semibold text-theme-text">Hosted Free AI Tier</h2>
          </div>
          <p className="text-xs text-theme-text-muted leading-relaxed">
            {hostedCap.available
              ? `Hosted model ${hostedCap.model} is active on this server (${hostedCap.rateLimit}). Questions run through /api/ai/ask with strict citation validation.`
              : "Hosted Free AI is currently unavailable on this deployment (requires ENABLE_HOSTED_AI_FREE_TIER=true and HOSTED_AI_API_KEY on the server). In the meantime, Assistant falls back cleanly to Offline Mode (Deterministic AST & symbol search)."}
          </p>
        </Card>
      )}

      {activeMode === "openai-compatible" && (
        <Card className="p-6 space-y-6 bg-theme-surface border-theme-border">
          <div>
            <h2 className="text-base font-semibold text-theme-text flex items-center gap-2">
              <Globe className="w-4 h-4 text-theme-blue" />
              OpenAI-Compatible Provider (Bring Your Own Key)
            </h2>
            <p className="text-xs text-theme-text-muted mt-1">
              Enables neural synthesis on the public deployment. Enter your credentials below.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="ai-byo-base-url" className="text-xs font-mono text-theme-text block mb-1.5">
                Endpoint Base URL
              </label>
              <Input
                id="ai-byo-base-url"
                value={byoBaseUrl}
                onChange={(e) => setByoBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-theme-text-muted mt-1">
                Examples: <code>https://api.openai.com/v1</code>, <code>https://api.groq.com/openai/v1</code>, <code>https://openrouter.ai/api/v1</code>
              </p>
            </div>

            <div>
              <label htmlFor="ai-byo-key" className="text-xs font-mono text-theme-text block mb-1.5">
                API Key (Stored in sessionStorage ONLY)
              </label>
              <Input
                id="ai-byo-key"
                type="password"
                value={byoKey}
                onChange={(e) => setByoKey(e.target.value)}
                placeholder="sk-..."
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-theme-text-muted mt-1">
                Security guarantee: Stored strictly in browser <code>sessionStorage</code>. Never persisted to databases, disk, or server logs.
              </p>
            </div>

            <div>
              <label htmlFor="ai-byo-model" className="text-xs font-mono text-theme-text block mb-1.5">
                Model Identifier
              </label>
              <Input
                id="ai-byo-model"
                value={byoModel}
                onChange={(e) => setByoModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-theme-text-muted mt-1">
                Examples: <code>gpt-4o-mini</code>, <code>llama-3.3-70b-versatile</code>, <code>deepseek-chat</code>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                onClick={() => void testByoKey()}
                disabled={testingByo}
                variant="primary"
                size="sm"
                className="gap-2"
              >
                {testingByo ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Validate &amp; Save Key in Session
              </Button>

              {byoKey && (
                <Button
                  onClick={clearByoKey}
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-theme-danger-text hover:bg-theme-danger-surface"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Key
                </Button>
              )}
            </div>

            {/* Validation Result */}
            {byoStatus && (
              <div
                role={byoStatus.isAvailable ? "status" : "alert"}
                className={`p-3.5 rounded-lg border text-xs font-mono ${
                  byoStatus.isAvailable
                    ? "bg-theme-green-surface border-theme-green/30 text-theme-green-text"
                    : "bg-theme-danger-surface border-theme-red/30 text-theme-danger-text"
                }`}
              >
                {byoStatus.isAvailable ? (
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>Connection successful! Active model: {byoModel}. Ready for exploration.</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>Connection failed: {byoStatus.error}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      )}

      {activeMode === "ollama" && (
        <Card className="p-6 space-y-6 bg-theme-surface border-theme-border">
          <div>
            <h2 className="text-base font-semibold text-theme-text flex items-center gap-2">
              <Laptop className="w-4 h-4 text-theme-blue" />
              Local Ollama Daemon Configuration
            </h2>
            <p className="text-xs text-theme-text-muted mt-1">
              Connect to your local workstation daemon. Completely free with zero cloud fees. Your BYO API key (if saved) is preserved if you switch back.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="ai-ollama-url" className="text-xs font-mono text-theme-text block mb-1.5">
                Local Ollama URL
              </label>
              <Input
                id="ai-ollama-url"
                value={ollamaUrl}
                onChange={(e) => setOllamaUrl(e.target.value)}
                placeholder="http://localhost:11434"
                className="font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="ai-ollama-model" className="text-xs font-mono text-theme-text block mb-1.5">
                Model Name
              </label>
              <div className="flex flex-wrap gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => setOllamaModel("qwen2.5-coder:7b")}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                    ollamaModel === "qwen2.5-coder:7b"
                      ? "bg-theme-blue-surface border-theme-blue text-theme-blue-text font-medium"
                      : "bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text"
                  }`}
                >
                  qwen2.5-coder:7b (Recommended)
                </button>
                <button
                  type="button"
                  onClick={() => setOllamaModel("qwen2.5-coder:1.5b")}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                    ollamaModel === "qwen2.5-coder:1.5b"
                      ? "bg-theme-blue-surface border-theme-blue text-theme-blue-text font-medium"
                      : "bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text"
                  }`}
                >
                  qwen2.5-coder:1.5b (Fast / Low RAM)
                </button>
              </div>
              <Input
                id="ai-ollama-model"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="qwen2.5-coder:7b"
                className="font-mono text-xs"
              />
            </div>

            {/(1\.5b|0\.5b|1b|3b)/i.test(ollamaModel) && (
              <div className="p-2.5 rounded-lg border border-theme-yellow/30 bg-theme-warning-surface text-theme-warning-text text-[11px] font-mono flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  <strong>Quality Notice:</strong> Models under 7B (such as 1.5B) have limited multi-file reasoning capacity and may miss subtle references. A 7B-class model (e.g. <code>qwen2.5-coder:7b</code>) is recommended for production-grade code Q&amp;A.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                onClick={() => void saveOllamaSettings()}
                disabled={testingOllama}
                variant="primary"
                size="sm"
                className="gap-2"
              >
                {testingOllama ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Test &amp; Save Settings
              </Button>
              <Button
                onClick={() => void testOllama()}
                disabled={testingOllama}
                variant="secondary"
                size="sm"
                className="gap-2"
              >
                {testingOllama ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                Test Local Ollama Connection
              </Button>
            </div>

            {/* Ollama Diagnostics */}
            {ollamaDiag && (
              <div
                className={`p-4 rounded-xl border text-xs font-sans ${
                  ollamaDiag.status === "connected"
                    ? "bg-theme-green-surface border-theme-green/30 text-theme-green-text"
                    : ollamaDiag.status === "cors_blocked"
                    ? "bg-theme-warning-surface border-theme-yellow/40 text-theme-warning-text"
                    : "bg-theme-surface-alt border-theme-border text-theme-text-muted"
                }`}
              >
                {ollamaDiag.status === "connected" && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 font-bold">
                      <CheckCircle className="w-4 h-4 shrink-0" />
                      <span>{ollamaDiag.message}</span>
                    </div>
                    {ollamaDiag.models.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ollamaDiag.models.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setOllamaModel(m)}
                            className={`px-2.5 py-1 rounded-full font-mono text-[11px] border cursor-pointer ${
                              ollamaModel === m
                                ? "bg-theme-blue text-white border-theme-blue"
                                : "bg-theme-surface text-theme-text border-theme-border hover:border-theme-blue"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {ollamaDiag.status === "cors_blocked" && ollamaDiag.corsCommands && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 font-bold">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{ollamaDiag.message}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={corsTab === "powershell"}
                        onClick={() => setCorsTab("powershell")}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          corsTab === "powershell"
                            ? "bg-theme-surface text-theme-text border border-theme-border"
                            : "text-theme-text-muted"
                        }`}
                      >
                        Windows PowerShell
                      </button>
                      <button
                        type="button"
                        aria-pressed={corsTab === "unix"}
                        onClick={() => setCorsTab("unix")}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          corsTab === "unix"
                            ? "bg-theme-surface text-theme-text border border-theme-border"
                            : "text-theme-text-muted"
                        }`}
                      >
                        macOS / Linux
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-theme-surface border border-theme-border font-mono text-xs text-theme-text">
                      <code className="break-all">
                        {corsTab === "unix" ? ollamaDiag.corsCommands.unix : ollamaDiag.corsCommands.powershell}
                      </code>
                      <button
                        type="button"
                        aria-label="Copy Ollama CORS command"
                        onClick={() =>
                          copyCommand(
                            corsTab === "unix"
                              ? ollamaDiag.corsCommands!.unix
                              : ollamaDiag.corsCommands!.powershell
                          )
                        }
                        className="text-theme-text-muted hover:text-theme-text ml-2 shrink-0 cursor-pointer"
                      >
                        {copiedCmd ? <Check className="w-3.5 h-3.5 text-theme-green" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                )}

                {ollamaDiag.status === "offline" && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 font-semibold text-theme-text">
                      <AlertCircle className="w-4 h-4 shrink-0 text-theme-warning-text" />
                      <span>Ollama not detected at {ollamaUrl}</span>
                    </div>
                    <p className="leading-relaxed">{ollamaDiag.message}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
