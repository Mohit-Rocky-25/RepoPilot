"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Save,
  CheckCircle,
  AlertTriangle,
  Github,
  RefreshCw,
  ExternalLink,
  UserCheck,
  ArrowLeft,
  Home,
  ArrowRight,
  Activity,
  BookOpen,
  Lock,
  Info,
  ShieldAlert,
  SunMoon
} from "lucide-react";
import { useRepository } from "@/context/RepositoryContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { ThemeSwitcher } from "@/components/ui/ThemeSwitcher";
import { GoogleAuthCard } from "@/components/auth/GoogleAuthCard";
import { diagnoseOllamaConnection, type OllamaDiagnosticResult } from "@/lib/ollamaDiagnostics";

interface TokenValidationInfo {
  tested: boolean;
  valid: boolean;
  user?: string;
  name?: string;
  tokenType?: string;
  scopes?: string[];
  elevatedScopes?: string[];
  hasBroadScopes?: boolean;
  warning?: string;
  recommendation?: string;
  rateLimit?: {
    limit: number;
    remaining: number;
  };
  error?: string;
}

function deleteIndexedDbByName(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
      resolve();
      return;
    }
    try {
      const req = window.indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function GeneralSettingsContent() {
  const router = useRouter();
  const { setRateLimit, authStatus, refreshRateLimit, aiConfig } = useRepository();

  const [token, setToken] = useState("");
  const [tokenNotice, setTokenNotice] = useState<{
    kind: "saved" | "cleared" | "error";
    text: string;
  } | null>(null);
  const [clearedHistoryNotice, setClearedHistoryNotice] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [validationInfo, setValidationInfo] = useState<TokenValidationInfo | null>(null);
  const [ollamaTesting, setOllamaTesting] = useState(false);
  const [ollamaUrl, setOllamaUrl] = useState(aiConfig.baseUrl || "http://localhost:11434");
  const [ollamaDiag, setOllamaDiag] = useState<OllamaDiagnosticResult | null>(null);
  const [oauthEnabled, setOauthEnabled] = useState(
    typeof process !== "undefined" &&
      process.env.NEXT_PUBLIC_ENABLE_GITHUB_APP_OAUTH === "true"
  );

  useEffect(() => {
    try {
      const legacyLocalToken = localStorage.getItem("REPOPILOT_GH_TOKEN");
      if (legacyLocalToken) {
        if (!sessionStorage.getItem("REPOPILOT_GH_TOKEN")) {
          sessionStorage.setItem("REPOPILOT_GH_TOKEN", legacyLocalToken);
        }
        localStorage.removeItem("REPOPILOT_GH_TOKEN");
      }

      const sessionToken = sessionStorage.getItem("REPOPILOT_GH_TOKEN");
      if (sessionToken) {
        setToken(sessionToken);
      }

      const storedAi = localStorage.getItem("REPOPILOT_AI_CONFIG");
      if (storedAi) {
        const parsed = JSON.parse(storedAi);
        if (typeof parsed?.baseUrl === "string" && parsed.baseUrl.trim()) {
          setOllamaUrl(parsed.baseUrl.trim());
        }
      }
    } catch {}

    // Align GitHub App OAuth flag check with capabilities endpoint when reported
    fetch("/api/ai/capabilities")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (typeof data?.features?.githubAppOAuth === "boolean") {
          setOauthEnabled(data.features.githubAppOAuth);
        }
      })
      .catch(() => {});
  }, []);

  const flashTokenNotice = (kind: "saved" | "cleared" | "error", text: string) => {
    setTokenNotice({ kind, text });
    window.setTimeout(() => {
      setTokenNotice((cur) => (cur?.text === text ? null : cur));
    }, 3000);
  };

  // Validate PAT BEFORE persisting it to sessionStorage
  const handleSaveToken = async () => {
    const trimmed = token.trim();
    if (!trimmed) {
      await handleClearToken();
      return;
    }

    setIsVerifying(true);
    setValidationInfo(null);
    setTokenNotice(null);

    try {
      const res = await fetch("/api/github/validate-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-github-token": trimmed
        },
        body: JSON.stringify({ token: trimmed })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        try {
          sessionStorage.setItem("REPOPILOT_GH_TOKEN", trimmed);
          localStorage.removeItem("REPOPILOT_GH_TOKEN");
        } catch {}

        if (data.rateLimit) {
          setRateLimit({
            remaining: data.rateLimit.remaining,
            limit: data.rateLimit.limit
          });
        }
        setValidationInfo({
          tested: true,
          valid: true,
          user: data.user,
          name: data.name,
          tokenType: data.tokenType,
          scopes: data.scopes || [],
          elevatedScopes: data.elevatedScopes || [],
          hasBroadScopes: Boolean(data.hasBroadScopes),
          warning: data.warning,
          recommendation: data.recommendation,
          rateLimit: data.rateLimit
        });
        flashTokenNotice("saved", "Token validated and saved to ephemeral sessionStorage.");
        await refreshRateLimit();
      } else {
        setValidationInfo({
          tested: true,
          valid: false,
          error: data.error || "Token verification failed. Invalid token was NOT saved."
        });
        flashTokenNotice("error", "Token validation failed; nothing was saved.");
      }
    } catch {
      setValidationInfo({
        tested: true,
        valid: false,
        error: "Network error occurred while verifying token. Nothing was saved."
      });
      flashTokenNotice("error", "Network error verifying token; nothing was saved.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleTestOllama = async () => {
    setOllamaTesting(true);
    setOllamaDiag(null);
    try {
      const targetUrl = ollamaUrl.trim() || "http://localhost:11434";
      const diag = await diagnoseOllamaConnection(targetUrl, { timeoutMs: 2500 });
      setOllamaDiag(diag);
    } finally {
      setOllamaTesting(false);
    }
  };

  const handleClearToken = async () => {
    setToken("");
    try {
      sessionStorage.removeItem("REPOPILOT_GH_TOKEN");
      localStorage.removeItem("REPOPILOT_GH_TOKEN");
    } catch {}
    setValidationInfo(null);
    flashTokenNotice("cleared", "Token cleared from sessionStorage.");
    await refreshRateLimit();
  };

  const handleClearHistory = async () => {
    setClearingCache(true);
    try {
      const keysToRemove = [
        "REPOPILOT_RECENT_REPOS",
        "REPOPILOT_ACTIVE_INVESTIGATION",
        "REPOPILOT_WORKSPACES_BACKUP",
        "REPOPILOT_AI_CONFIG",
        "REPOPILOT_USER_INTENT",
        "REPOPILOT_CONTEXT_BUDGET"
      ];
      for (const key of keysToRemove) {
        try {
          localStorage.removeItem(key);
        } catch {}
      }
      // Also clear any saved assistant chat history entries
      try {
        const dynamicChatKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith("REPOPILOT_CHAT_")) dynamicChatKeys.push(k);
        }
        dynamicChatKeys.forEach((k) => localStorage.removeItem(k));
      } catch {}

      await Promise.all([
        deleteIndexedDbByName("repopilot_cache"),
        deleteIndexedDbByName("repopilot_workspaces_db")
      ]);
    } finally {
      setClearingCache(false);
    }
    setClearedHistoryNotice(true);
    window.setTimeout(() => {
      setClearedHistoryNotice(false);
      window.location.reload();
    }, 800);
  };

  const scopedOrigin =
    typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : "http://localhost:3000";

  return (
    <div className="space-y-6 max-w-3xl mx-auto pb-12">
      {/* Navigation Directions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back();
            } else {
              router.push("/");
            }
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted hover:text-theme-text transition-all cursor-pointer shadow-xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Go Back</span>
        </button>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-xs font-mono text-theme-text-muted hover:text-theme-text transition-all shadow-xs"
          >
            <Home className="w-3.5 h-3.5 text-theme-blue" />
            <span>Home</span>
          </Link>
          <Link
            href="/explore"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-blue/10 hover:bg-theme-blue/20 border border-theme-blue/30 text-xs font-mono text-theme-blue-text hover:text-theme-blue-hover transition-all shadow-xs"
          >
            <span>Workspace</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Settings Navigation Tabs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 sm:gap-2 p-1 bg-theme-surface border border-theme-border rounded-lg shadow-xs">
        <Link
          href="/settings"
          className="flex-1 text-center py-2 sm:py-1.5 px-3 rounded-md text-xs font-mono font-medium bg-theme-surface-alt text-theme-text border border-theme-border shadow-xs flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0"
        >
          <SettingsIcon className="w-3.5 h-3.5 text-theme-blue" />
          <span>General &amp; Appearance</span>
        </Link>
        <Link
          href="/settings/ai"
          className="flex-1 text-center py-2 sm:py-1.5 px-3 rounded-md text-xs font-mono font-medium text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-all flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0"
        >
          <Activity className="w-3.5 h-3.5" />
          <span>AI Setup &amp; Ollama</span>
        </Link>
        <Link
          href="/docs"
          className="flex-1 text-center py-2 sm:py-1.5 px-3 rounded-md text-xs font-mono font-medium text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-all flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Docs &amp; Guides</span>
        </Link>
      </div>

      {/* Header */}
      <div className="pb-3 border-b border-theme-border">
        <h1 className="text-lg font-semibold text-theme-text font-mono flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-theme-blue" />
          <span>General Settings &amp; Appearance</span>
        </h1>
        <p className="text-xs text-theme-text-muted mt-0.5">
          Configure design system theme preference, GitHub access tokens for private repositories, local AI diagnostics, and browser cache.
        </p>
      </div>

      {/* Theme Appearance Section */}
      <Card className="p-5 space-y-4 bg-theme-surface border-theme-border shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SunMoon className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text font-mono uppercase tracking-wide">
              Interface Theme &amp; Appearance
            </h2>
          </div>
          <span className="text-[11px] font-mono text-theme-blue-text bg-theme-blue/10 px-2 py-0.5 rounded border border-theme-blue/20">
            Google / GDG System
          </span>
        </div>

        <p className="text-xs text-theme-text-muted leading-relaxed">
          RepoPilot defaults to a Google/GDG-style Light theme. Choose between Google developer-light, Obsidian Dark, or System mode for optimal readability, contrast, and calm presentation.
        </p>

        <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3 rounded-lg bg-theme-surface-alt border border-theme-border">
          <div>
            <span className="text-xs font-semibold text-theme-text block font-mono">Theme Mode</span>
            <span className="text-[11px] text-theme-text-muted block font-mono mt-0.5">
              Zero flash-of-wrong-theme on page load · Stored in local browser
            </span>
          </div>
          <ThemeSwitcher />
        </div>
      </Card>

      {/* Step-by-Step Token Creation Guide */}
      <Card className="p-5 space-y-4 bg-theme-surface border-theme-border shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text font-mono uppercase tracking-wide">
              Step-by-Step: Creating a Read-Only Token
            </h2>
          </div>
          <span className="text-[11px] font-mono text-theme-blue-text bg-theme-blue/10 px-2 py-0.5 rounded border border-theme-blue/20">
            Least Privilege
          </span>
        </div>

        <p className="text-xs text-theme-text-muted leading-relaxed">
          To inspect private repositories without compromising your account, generate a fine-grained token with read-only permissions:
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
          <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1">
            <div className="flex items-center gap-1.5 text-theme-text font-medium">
              <span className="w-4 h-4 rounded-full bg-theme-blue text-white inline-flex items-center justify-center text-[10px]">1</span>
              <span>Open Token Settings</span>
            </div>
            <p className="text-[11px] text-theme-text-muted font-sans">
              Visit GitHub &rarr; Settings &rarr; Developer settings &rarr; Personal access tokens &rarr; Fine-grained tokens.
            </p>
            <a
              href="https://github.com/settings/personal-access-tokens/new"
              target="_blank"
              rel="noopener noreferrer"
              className="text-theme-blue-text hover:text-theme-blue-hover inline-flex items-center gap-1 text-[11px] pt-1"
            >
              Open Fine-grained Tokens page <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1">
            <div className="flex items-center gap-1.5 text-theme-text font-medium">
              <span className="w-4 h-4 rounded-full bg-theme-blue text-white inline-flex items-center justify-center text-[10px]">2</span>
              <span>Select Repository</span>
            </div>
            <p className="text-[11px] text-theme-text-muted font-sans">
              Under <strong>Repository access</strong>, select <strong>&quot;Only select repositories&quot;</strong> and choose your target repository.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1">
            <div className="flex items-center gap-1.5 text-theme-text font-medium">
              <span className="w-4 h-4 rounded-full bg-theme-blue text-white inline-flex items-center justify-center text-[10px]">3</span>
              <span>Set Read-Only Scope</span>
            </div>
            <p className="text-[11px] text-theme-text-muted font-sans">
              Under <strong>Repository permissions</strong>, find <strong>Contents</strong> and set it to <strong>Read-only</strong>. Leave all other permissions blank.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border space-y-1">
            <div className="flex items-center gap-1.5 text-theme-text font-medium">
              <span className="w-4 h-4 rounded-full bg-theme-blue text-white inline-flex items-center justify-center text-[10px]">4</span>
              <span>Validate &amp; Save Below</span>
            </div>
            <p className="text-[11px] text-theme-text-muted font-sans">
              RepoPilot validates your token before saving it exclusively to your browser&apos;s ephemeral <code>sessionStorage</code>.
            </p>
          </div>
        </div>
      </Card>

      {/* GitHub Personal Access Token Configuration */}
      <Card className="p-5 space-y-4 bg-theme-surface border-theme-border shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text font-mono uppercase tracking-wide">
              GitHub Personal Access Token (PAT)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-theme-green-text bg-theme-green-surface px-2 py-0.5 rounded border border-theme-green/30">
            Session-Only Storage
          </span>
        </div>

        <p className="text-xs text-theme-text-muted leading-relaxed">
          Private repositories require a personal access token. RepoPilot validates tokens before saving them to browser <strong>sessionStorage</strong> only; tokens are wiped when you close the tab.
        </p>

        <div className="space-y-3">
          <div>
            <label htmlFor="gh-pat-input" className="block text-xs font-mono font-medium text-theme-text mb-1.5">
              Personal Access Token
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="gh-pat-input"
                type="password"
                placeholder="github_pat_... or ghp_..."
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="flex-1"
              />
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => void handleSaveToken()}
                  isLoading={isVerifying}
                  icon={<Save className="w-4 h-4" />}
                >
                  Validate &amp; Save
                </Button>
                {token && (
                  <Button
                    variant="ghost"
                    size="md"
                    onClick={() => void handleClearToken()}
                    icon={<Trash2 className="w-4 h-4" />}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
          </div>

          {tokenNotice && (
            <div
              role={tokenNotice.kind === "error" ? "alert" : "status"}
              className={`flex items-center gap-2 text-xs font-mono ${
                tokenNotice.kind === "saved"
                  ? "text-theme-green-text"
                  : tokenNotice.kind === "error"
                  ? "text-theme-danger-text"
                  : "text-theme-text-muted"
              }`}
            >
              {tokenNotice.kind === "error" ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{tokenNotice.text}</span>
            </div>
          )}

          {/* Token Validation Feedback Panel */}
          {validationInfo && (
            <div
              role={validationInfo.valid ? "status" : "alert"}
              className="p-3.5 rounded-lg border bg-theme-surface-alt border-theme-border space-y-2 text-xs font-mono"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {validationInfo.valid ? (
                    <CheckCircle className="w-4 h-4 text-theme-green" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-theme-danger-text" />
                  )}
                  <span className="font-semibold text-theme-text">
                    {validationInfo.valid ? "Token Validated Successfully" : "Invalid Token"}
                  </span>
                </div>
                {validationInfo.tokenType && (
                  <Badge variant="neutral" size="sm">
                    {validationInfo.tokenType}
                  </Badge>
                )}
              </div>

              {validationInfo.valid && (
                <>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-theme-text-muted">
                    {validationInfo.user && (
                      <span>Authenticated as: <strong className="text-theme-text">@{validationInfo.user}</strong></span>
                    )}
                    {validationInfo.rateLimit && (
                      <span>Rate limit: <strong className="text-theme-text">{validationInfo.rateLimit.remaining} / {validationInfo.rateLimit.limit}</strong> req/hr</span>
                    )}
                  </div>

                  {/* Scopes Inspection */}
                  <div className="space-y-1 pt-1">
                    <span className="text-[11px] text-theme-text-muted block">Granted Scopes:</span>
                    <div className="flex flex-wrap gap-1">
                      {validationInfo.scopes && validationInfo.scopes.length > 0 ? (
                        validationInfo.scopes.map((s) => (
                          <span
                            key={s}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              validationInfo.elevatedScopes?.includes(s)
                                ? "bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text"
                                : "bg-theme-green-surface border border-theme-green/30 text-theme-green-text"
                            }`}
                          >
                            {s}
                          </span>
                        ))
                      ) : (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-theme-blue/10 border border-theme-blue/30 text-theme-blue-text">
                          {validationInfo.tokenType === "fine-grained"
                            ? "Fine-Grained Granular Permissions"
                            : "No OAuth Scopes (Public Only)"}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Broad Scopes Warning Banner */}
                  {validationInfo.hasBroadScopes && (
                    <div className="p-2.5 rounded bg-theme-warning-surface border border-theme-yellow/30 text-theme-warning-text flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5 text-[11px]">
                        <span className="font-semibold block">Elevated Permissions Detected</span>
                        <p className="leading-relaxed">
                          {validationInfo.warning}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Recommendation */}
                  {validationInfo.recommendation && (
                    <p className="text-[11px] text-theme-text-muted italic">
                      Tip: {validationInfo.recommendation}
                    </p>
                  )}
                </>
              )}

              {!validationInfo.valid && (
                <p className="text-[11px] text-theme-danger-text">{validationInfo.error}</p>
              )}
            </div>
          )}

          {/* Current Auth Status Banner */}
          {!validationInfo && authStatus.authenticated && authStatus.user && (
            <div className="p-2.5 rounded-lg border bg-theme-surface-alt border-theme-border text-xs flex items-center gap-2 text-theme-blue-text">
              <UserCheck className="w-4 h-4 text-theme-green shrink-0" />
              <span>
                Authenticated as <strong className="text-theme-text">@{authStatus.user}</strong> with active 5,000 req/hr rate limit.
              </span>
            </div>
          )}
        </div>
      </Card>

      {/* GitHub App OAuth Card (Behind Feature Flag) */}
      <Card className="p-5 space-y-3 font-mono text-xs bg-theme-surface border-theme-border shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Github className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text uppercase">
              GitHub App OAuth Flow
            </h2>
          </div>
          <Badge variant={oauthEnabled ? "success" : "neutral"} size="sm">
            {oauthEnabled ? "Feature Flag Active" : "Flag Disabled (Default)"}
          </Badge>
        </div>

        <p className="text-theme-text-muted leading-relaxed font-sans text-xs">
          RepoPilot includes an optional GitHub App OAuth flow featuring RFC 7636 PKCE, high-entropy random CSRF state, and zero server-side persistence.
        </p>

        {oauthEnabled ? (
          <div className="pt-2">
            {/* API redirect, so it needs a full page load rather than <Link> */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/api/auth/github/login"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-theme-blue hover:bg-theme-blue-hover text-white text-xs font-mono font-medium transition-colors shadow-xs"
            >
              <Github className="w-4 h-4" />
              <span>Connect with GitHub App</span>
            </a>
          </div>
        ) : (
          <div className="p-2.5 rounded bg-theme-surface-alt border border-theme-border text-[11px] text-theme-text-muted space-y-1 font-sans">
            <p>
              GitHub App OAuth is available for enterprise or self-hosted deployments. See <Link href="/docs" className="text-theme-blue-text underline">Documentation</Link> for configuration.
            </p>
          </div>
        )}
      </Card>

      {/* Google Account & Single Sign-On */}
      <GoogleAuthCard />

      {/* Local Ollama Diagnostics */}
      <Card className="p-5 space-y-3 font-mono text-xs bg-theme-surface border-theme-border shadow-xs">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-theme-blue" />
            <h2 className="text-sm font-semibold text-theme-text uppercase">
              Local Ollama Diagnostics
            </h2>
          </div>
          {ollamaDiag?.status === "connected" && (
            <Badge variant="success" size="sm">Connected</Badge>
          )}
          {ollamaDiag && ollamaDiag.status !== "connected" && (
            <Badge variant="danger" size="sm">
              {ollamaDiag.status === "cors_blocked" ? "CORS Blocked" : "Unreachable"}
            </Badge>
          )}
        </div>

        <p className="text-theme-text-muted leading-relaxed font-sans text-xs">
          Verify whether your browser can reach your configured Ollama runtime at <code className="font-mono text-theme-text">{ollamaUrl}/api/tags</code> (2.5s timeout).
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleTestOllama()}
            disabled={ollamaTesting}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${ollamaTesting ? "animate-spin" : ""}`} />}
          >
            {ollamaTesting ? "Testing Ollama..." : "Test Local Ollama Connection"}
          </Button>
          <Link href="/settings/ai" className="text-theme-blue-text hover:underline text-[11px]">
            Configure AI Models →
          </Link>
        </div>

        {ollamaDiag?.status === "connected" && (
          <div
            role="status"
            className="p-3 rounded-lg bg-theme-green-surface border border-theme-green/30 text-theme-green-text text-[11px] space-y-1"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Local Ollama is reachable!</span>
            </div>
            <p className="text-theme-text-muted">
              Available models: {ollamaDiag.models.length > 0 ? ollamaDiag.models.join(", ") : "None pulled yet (run: ollama pull qwen2.5-coder:1.5b)"}
            </p>
          </div>
        )}

        {ollamaDiag && ollamaDiag.status !== "connected" && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-theme-danger-surface border border-theme-red/30 text-theme-danger-text text-[11px] space-y-2"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Could not connect to local Ollama ({ollamaDiag.message})</span>
            </div>
            <p className="text-theme-text-muted font-sans">
              If Ollama is running locally and failing due to browser CORS, restart Ollama scoped to this origin:
            </p>
            <div className="space-y-1.5">
              <pre className="p-2.5 rounded bg-theme-surface border border-theme-border text-theme-text font-mono text-xs overflow-x-auto select-all">
                {`OLLAMA_ORIGINS="${scopedOrigin}" ollama serve`}
              </pre>
              <pre className="p-2.5 rounded bg-theme-surface border border-theme-border text-theme-text font-mono text-xs overflow-x-auto select-all">
                {`$env:OLLAMA_ORIGINS="${scopedOrigin}"; ollama serve`}
              </pre>
            </div>
          </div>
        )}
      </Card>

      {/* Security & Execution Policy Card */}
      <Card className="p-5 space-y-3 font-mono text-xs bg-theme-surface border-theme-border shadow-xs">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-theme-green" />
          <h2 className="text-sm font-semibold text-theme-text uppercase">
            Security &amp; Execution Sandbox Policy
          </h2>
        </div>

        <div className="space-y-2 text-theme-text-muted leading-relaxed font-sans text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border font-mono">
            <span className="font-medium text-theme-text">Automated Arbitrary Code Execution</span>
            <Badge variant="danger" size="sm">
              STRICTLY DISABLED
            </Badge>
          </div>

          <p>
            RepoPilot treats all third-party repository code as untrusted. No repository build scripts, package post-installs, or arbitrary test suites are executed on your server automatically. Instead, reproducible manual commands and unified diffs are provided for human verification.
          </p>
        </div>
      </Card>

      {/* Local Storage & History Management */}
      <Card className="p-5 space-y-3 font-mono text-xs bg-theme-surface border-theme-border shadow-xs">
        <div className="flex items-center gap-2">
          <Trash2 className="w-4 h-4 text-theme-danger-text" />
          <h2 className="text-sm font-semibold text-theme-text uppercase">
            Local Data &amp; Workspace History
          </h2>
        </div>

        <p className="text-theme-text-muted font-sans text-xs">
          Clears cached repository trees and saved workspaces from IndexedDB (<code className="font-mono">repopilot_cache</code>, <code className="font-mono">repopilot_workspaces_db</code>) along with recent history, AI settings, context budget, intent, and saved chat entries in <code className="font-mono">localStorage</code>.
        </p>

        <div className="pt-2 flex flex-wrap items-center gap-3">
          <Button
            variant="danger"
            size="sm"
            isLoading={clearingCache}
            onClick={() => void handleClearHistory()}
            icon={<Trash2 className="w-3.5 h-3.5" />}
          >
            Clear Local Cache &amp; Recent History
          </Button>
          {clearedHistoryNotice && (
            <span role="status" className="text-xs text-theme-danger-text font-medium">
              Cache and history cleared. Reloading...
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}

export default function GeneralSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs font-mono text-theme-text-muted">
          Loading Settings...
        </div>
      }
    >
      <GeneralSettingsContent />
    </Suspense>
  );
}
