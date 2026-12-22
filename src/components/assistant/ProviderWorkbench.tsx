"use client";

import React, { useState, useEffect } from "react";
import {
  Sparkles,
  Laptop,
  Key,
  Sliders,
  BookOpen,
  GitBranch,
  Bug,
  ShieldCheck,
  Network,
  CheckCircle,
  AlertCircle,
  Copy,
  Check,
  RefreshCw,
  ChevronDown,
  ChevronUp
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import type { AssistantLearningMode } from "@repopilot/ai";
import type { OllamaDiagnosticResult } from "@/lib/ollamaDiagnostics";
import { copyTextToClipboard } from "@/lib/clipboard";

export type AssistantEngineMode = "hosted" | "ollama" | "openai-compatible" | "offline";

export interface HostedCapabilityState {
  available: boolean;
  flagEnabled: boolean;
  configured: boolean;
  model: string;
  rateLimit: string;
}

interface ProviderWorkbenchProps {
  engineMode: AssistantEngineMode;
  onSelectEngineMode: (mode: AssistantEngineMode) => void;
  learningMode: AssistantLearningMode;
  onSelectLearningMode: (mode: AssistantLearningMode) => void;
  hostedCap: HostedCapabilityState;
  ollamaDiag: OllamaDiagnosticResult | null;
  ollamaUrl: string;
  onChangeOllamaUrl: (url: string) => void;
  ollamaModel: string;
  onChangeOllamaModel: (model: string) => void;
  onProbeOllama: () => void;
  probingOllama: boolean;
  byoConfigured: boolean;
  byoModel: string;
  onSaveByoCredentials: (
    baseUrl: string,
    apiKey: string,
    model: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearByoCredentials: () => void;
}

const LEARNING_MODES: Array<{
  id: AssistantLearningMode;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: "learn",
    label: "Learn Repo",
    hint: "Onboarding walkthroughs & mental model",
    icon: BookOpen
  },
  {
    id: "trace",
    label: "Trace Execution",
    hint: "Call flow, hooks, & state mutations",
    icon: GitBranch
  },
  { id: "debug", label: "Debug & Fixes", hint: "Error paths, edge cases & root cause", icon: Bug },
  {
    id: "security",
    label: "Security Review",
    hint: "Auth, validation & trust boundaries",
    icon: ShieldCheck
  },
  {
    id: "diagram",
    label: "Architecture Map",
    hint: "Structured flow & Mermaid blocks",
    icon: Network
  }
];

const BYO_PRESETS = [
  {
    label: "Groq (Free Tier)",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile"
  },
  {
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash"
  },
  {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "qwen/qwen-2.5-coder-32b-instruct"
  },
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" }
];

export const ProviderWorkbench: React.FC<ProviderWorkbenchProps> = ({
  engineMode,
  onSelectEngineMode,
  learningMode,
  onSelectLearningMode,
  hostedCap,
  ollamaDiag,
  ollamaUrl,
  onChangeOllamaUrl,
  ollamaModel,
  onChangeOllamaModel,
  onProbeOllama,
  probingOllama,
  byoConfigured,
  byoModel,
  onSaveByoCredentials,
  onClearByoCredentials
}) => {
  const [configOpen, setConfigOpen] = useState(false);
  const [byoBaseUrl, setByoBaseUrl] = useState("https://api.groq.com/openai/v1");
  const [byoKeyInput, setByoKeyInput] = useState("");
  const [byoModelInput, setByoModelInput] = useState("llama-3.3-70b-versatile");
  const [savingByo, setSavingByo] = useState(false);
  const [byoError, setByoError] = useState<string | null>(null);
  const [copiedCors, setCopiedCors] = useState<"ps" | "unix" | null>(null);

  // Hydrate saved BYO base URL and model from sessionStorage when opening drawer
  useEffect(() => {
    try {
      const savedBase = sessionStorage.getItem("REPOPILOT_BYO_AI_BASE_URL");
      const savedModel = sessionStorage.getItem("REPOPILOT_BYO_AI_MODEL");
      if (savedBase) setByoBaseUrl(savedBase);
      if (savedModel) setByoModelInput(savedModel);
    } catch {}
  }, [configOpen]);

  const handleSaveByo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!byoKeyInput.trim()) {
      setByoError("Enter an API key first.");
      return;
    }
    setSavingByo(true);
    setByoError(null);
    const res = await onSaveByoCredentials(
      byoBaseUrl.trim(),
      byoKeyInput.trim(),
      byoModelInput.trim()
    );
    setSavingByo(false);
    if (res.ok) {
      setByoKeyInput("");
      setConfigOpen(false);
    } else {
      setByoError(res.error || "Failed to verify endpoint.");
    }
  };

  return (
    <Card className="p-4 bg-theme-surface border-theme-border space-y-4 shadow-xs">
      {/* Row 1: 4 AI / Intelligence Engine Options */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider font-semibold text-theme-text-muted">
            1. Choose Your Intelligence Engine
          </span>
          <button
            type="button"
            onClick={() => setConfigOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-mono text-theme-blue hover:underline cursor-pointer"
          >
            <span>{configOpen ? "Hide Connection Setup" : "Configure Engine / API Key"}</span>
            {configOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {/* Hosted Free AI */}
          <button
            type="button"
            aria-pressed={engineMode === "hosted"}
            onClick={() => onSelectEngineMode("hosted")}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
              engineMode === "hosted"
                ? "bg-theme-blue-surface border-theme-blue shadow-xs"
                : "bg-theme-surface-alt border-theme-border hover:border-theme-blue/40"
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-theme-text flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-theme-blue" />
                <span>Hosted Free AI</span>
              </span>
              <Badge variant={hostedCap.available ? "success" : "warning"} size="sm">
                {hostedCap.available ? "Ready" : "Setup Needed"}
              </Badge>
            </div>
            <p className="text-[10px] font-mono text-theme-text-muted truncate">
              {hostedCap.available
                ? `${hostedCap.model} (${hostedCap.rateLimit})`
                : "Server key unset (uses grounded search)"}
            </p>
          </button>

          {/* Local Ollama (Browser-Direct) */}
          <button
            type="button"
            aria-pressed={engineMode === "ollama"}
            onClick={() => {
              onSelectEngineMode("ollama");
              if (!ollamaDiag) onProbeOllama();
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
              engineMode === "ollama"
                ? "bg-theme-blue-surface border-theme-blue shadow-xs"
                : "bg-theme-surface-alt border-theme-border hover:border-theme-blue/40"
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-theme-text flex items-center gap-1.5">
                <Laptop className="w-3.5 h-3.5 text-theme-blue" />
                <span>Local Ollama</span>
              </span>
              <Badge
                variant={
                  ollamaDiag?.status === "connected"
                    ? "success"
                    : ollamaDiag?.status === "cors_blocked"
                      ? "warning"
                      : "neutral"
                }
                size="sm"
              >
                {ollamaDiag?.status === "connected"
                  ? "Connected"
                  : ollamaDiag?.status === "cors_blocked"
                    ? "CORS Fix"
                    : "Localhost"}
              </Badge>
            </div>
            <p className="text-[10px] font-mono text-theme-text-muted truncate">
              {ollamaDiag?.status === "connected"
                ? `Browser-direct · ${ollamaModel}`
                : "Runs locally at :11434 via browser"}
            </p>
          </button>

          {/* BYO API Key */}
          <button
            type="button"
            aria-pressed={engineMode === "openai-compatible"}
            onClick={() => {
              onSelectEngineMode("openai-compatible");
              if (!byoConfigured) setConfigOpen(true);
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
              engineMode === "openai-compatible"
                ? "bg-theme-blue-surface border-theme-blue shadow-xs"
                : "bg-theme-surface-alt border-theme-border hover:border-theme-blue/40"
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-theme-text flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-theme-green" />
                <span>BYO API Key</span>
              </span>
              <Badge variant={byoConfigured ? "success" : "neutral"} size="sm">
                {byoConfigured ? "Connected" : "Add Key"}
              </Badge>
            </div>
            <p className="text-[10px] font-mono text-theme-text-muted truncate">
              {byoConfigured ? `Active · ${byoModel}` : "Groq, Gemini, OpenRouter, OpenAI"}
            </p>
          </button>

          {/* Offline Grounded Engine */}
          <button
            type="button"
            aria-pressed={engineMode === "offline"}
            onClick={() => onSelectEngineMode("offline")}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
              engineMode === "offline"
                ? "bg-theme-blue-surface border-theme-blue shadow-xs"
                : "bg-theme-surface-alt border-theme-border hover:border-theme-blue/40"
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-theme-text flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-theme-purple" />
                <span>Grounded Search</span>
              </span>
              <Badge variant="success" size="sm">
                Always On
              </Badge>
            </div>
            <p className="text-[10px] font-mono text-theme-text-muted truncate">
              AST symbols & line-window retrieval
            </p>
          </button>
        </div>
      </div>

      {/* Expandable Inline Connection Setup (Ollama CORS / Model Picker or BYO Key Drawer) */}
      {configOpen && (
        <div className="p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border space-y-3 text-xs font-mono">
          {engineMode === "ollama" && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-theme-text">
                  Local Ollama Browser Bridge (:11434)
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onProbeOllama}
                  isLoading={probingOllama}
                  icon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Test Connection
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="pw-ollama-url" className="block text-[10px] text-theme-text-muted mb-1">
                    Ollama URL
                  </label>
                  <Input
                    id="pw-ollama-url"
                    type="text"
                    value={ollamaUrl}
                    onChange={(e) => onChangeOllamaUrl(e.target.value)}
                    placeholder="http://localhost:11434"
                  />
                </div>
                <div>
                  <label htmlFor="pw-ollama-model" className="block text-[10px] text-theme-text-muted mb-1">
                    Ollama Model
                  </label>
                  {ollamaDiag?.models && ollamaDiag.models.length > 0 ? (
                    <select
                      id="pw-ollama-model"
                      value={ollamaModel}
                      onChange={(e) => onChangeOllamaModel(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-theme-surface border border-theme-border text-theme-text text-xs font-mono"
                    >
                      {ollamaDiag.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id="pw-ollama-model"
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => onChangeOllamaModel(e.target.value)}
                      placeholder="qwen2.5-coder:7b"
                    />
                  )}
                </div>
              </div>
              {ollamaDiag && (
                <div className="p-2.5 rounded-lg bg-theme-surface border border-theme-border space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-theme-text">
                    {ollamaDiag.status === "connected" ? (
                      <CheckCircle className="w-4 h-4 text-theme-green shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-theme-warning-text shrink-0" />
                    )}
                    <span>{ollamaDiag.message}</span>
                  </div>
                  {ollamaDiag.corsCommands && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] text-theme-text-muted block">PowerShell (Windows):</span>
                          <code className="text-[11px] text-theme-blue-text break-all">
                            {ollamaDiag.corsCommands.powershell}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void copyTextToClipboard(ollamaDiag.corsCommands!.powershell).then((ok) => {
                              if (ok) {
                                setCopiedCors("ps");
                                setTimeout(() => setCopiedCors(null), 1800);
                              }
                            });
                          }}
                          className="inline-flex items-center gap-1 text-theme-blue-text hover:underline cursor-pointer shrink-0"
                        >
                          {copiedCors === "ps" ? (
                            <Check className="w-3 h-3 text-theme-green" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedCors === "ps" ? "Copied!" : "Copy"}</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-theme-border pt-1.5">
                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] text-theme-text-muted block">Bash / Zsh (macOS / Linux):</span>
                          <code className="text-[11px] text-theme-blue-text break-all">
                            {ollamaDiag.corsCommands.unix}
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void copyTextToClipboard(ollamaDiag.corsCommands!.unix).then((ok) => {
                              if (ok) {
                                setCopiedCors("unix");
                                setTimeout(() => setCopiedCors(null), 1800);
                              }
                            });
                          }}
                          className="inline-flex items-center gap-1 text-theme-blue-text hover:underline cursor-pointer shrink-0"
                        >
                          {copiedCors === "unix" ? (
                            <Check className="w-3 h-3 text-theme-green" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedCors === "unix" ? "Copied!" : "Copy"}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {engineMode === "openai-compatible" && (
            <form onSubmit={handleSaveByo} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-theme-text">
                  Connect BYO API Key (sessionStorage only)
                </span>
                {byoConfigured && (
                  <button
                    type="button"
                    onClick={onClearByoCredentials}
                    className="text-theme-danger hover:underline cursor-pointer text-[11px]"
                  >
                    Clear Saved Key
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BYO_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setByoBaseUrl(preset.baseUrl);
                      setByoModelInput(preset.model);
                    }}
                    className="px-2 py-1 rounded-md bg-theme-surface border border-theme-border hover:border-theme-blue/40 text-[10px] text-theme-text cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="pw-byo-base-url" className="block text-[10px] text-theme-text-muted mb-1">
                    Base URL
                  </label>
                  <Input
                    id="pw-byo-base-url"
                    type="text"
                    value={byoBaseUrl}
                    onChange={(e) => setByoBaseUrl(e.target.value)}
                    placeholder="https://api.groq.com/openai/v1"
                  />
                </div>
                <div>
                  <label htmlFor="pw-byo-model" className="block text-[10px] text-theme-text-muted mb-1">
                    Model ID
                  </label>
                  <Input
                    id="pw-byo-model"
                    type="text"
                    value={byoModelInput}
                    onChange={(e) => setByoModelInput(e.target.value)}
                    placeholder="Model ID"
                  />
                </div>
                <div>
                  <label htmlFor="pw-byo-key" className="block text-[10px] text-theme-text-muted mb-1">
                    API Key
                  </label>
                  <Input
                    id="pw-byo-key"
                    type="password"
                    value={byoKeyInput}
                    onChange={(e) => setByoKeyInput(e.target.value)}
                    placeholder="Paste API key..."
                  />
                </div>
              </div>
              {byoError && <p role="alert" className="text-[11px] text-theme-danger-text">{byoError}</p>}
              <div className="flex justify-end">
                <Button type="submit" variant="primary" size="sm" isLoading={savingByo}>
                  Verify & Activate Key
                </Button>
              </div>
            </form>
          )}

          {engineMode === "hosted" && (
            <div className="text-[11px] text-theme-text-muted space-y-1">
              <p className="font-semibold text-theme-text">
                Hosted Free AI Tier ({hostedCap.rateLimit})
              </p>
              <p>
                {hostedCap.available
                  ? `Server-side ${hostedCap.model} is active and ready. Questions run securely through /api/ai/ask with strict citation validation.`
                  : "Set ENABLE_HOSTED_AI_FREE_TIER=true and HOSTED_AI_API_KEY (plus optional HOSTED_AI_BASE_URL / HOSTED_AI_MODEL for Groq, Gemini, or OpenAI) in Vercel environment variables to enable instant hosted LLM responses for all visitors. Until then, queries run through the upgraded Grounded Search engine."}
              </p>
            </div>
          )}

          {engineMode === "offline" && (
            <p className="text-[11px] text-theme-text-muted">
              Deterministic mode extracts AST/lexical symbols, searches real file contents, and
              builds cited code walkthroughs with zero external model calls.
            </p>
          )}
        </div>
      )}

      {/* Row 2: Learning & Working Goal Selector */}
      <div className="pt-2 border-t border-theme-border space-y-2">
        <span className="text-[11px] font-mono uppercase tracking-wider font-semibold text-theme-text-muted block">
          2. Choose How You Want to Learn &amp; Analyze
        </span>
        <div className="flex flex-wrap gap-1.5">
          {LEARNING_MODES.map((m) => {
            const Icon = m.icon;
            const active = learningMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectLearningMode(m.id)}
                title={m.hint}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-all cursor-pointer ${
                  active
                    ? "bg-theme-blue text-white border-theme-blue shadow-xs font-semibold"
                    : "bg-theme-surface-alt border-theme-border text-theme-text-muted hover:text-theme-text hover:border-theme-blue/40"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Card>
  );
};
