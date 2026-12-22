"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ShieldAlert, Lock, Home, Clock, Settings, AlertCircle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/context/AuthContext";
import { GitHubLoginButton } from "@/components/auth/OAuthButtons";

function ForbiddenContent() {
  const searchParams = useSearchParams();
  const rawReason = searchParams.get("reason") || "unauthorized";
  const reason =
    rawReason === "rate_limit" || rawReason === "private_repo" || rawReason === "unauthorized"
      ? rawReason
      : "unknown";
  const { signInWithGitHub, loading } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const isRateLimit = reason === "rate_limit";
  const isPrivateRepo = reason === "private_repo";

  const handleGitHubSignIn = async () => {
    setSigningIn(true);
    setLoginError(null);
    try {
      await signInWithGitHub("/");
    } catch {
      setLoginError("Could not start GitHub sign-in. You can add a Personal Access Token in Settings instead.");
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-[60vh] bg-theme-bg flex items-center justify-center p-6 text-theme-text">
      <Card className="max-w-lg w-full p-8 text-center space-y-6 bg-theme-surface border border-theme-border shadow-card">
        <div className="w-14 h-14 rounded-2xl bg-theme-danger-surface border border-theme-red/30 flex items-center justify-center text-theme-danger-text mx-auto shadow-xs">
          {isRateLimit ? (
            <Clock className="w-7 h-7" />
          ) : isPrivateRepo ? (
            <Lock className="w-7 h-7" />
          ) : (
            <ShieldAlert className="w-7 h-7" />
          )}
        </div>

        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-2 text-xs font-mono font-semibold text-theme-danger-text bg-theme-danger-surface border border-theme-red/30 px-3 py-1 rounded-full">
            403 // ACCESS_FORBIDDEN
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-theme-text">
            {isRateLimit
              ? "GitHub Public Quota Temporarily Exhausted"
              : isPrivateRepo
              ? "Repository Requires Authorization"
              : "Access Restricted"}
          </h1>

          <p className="text-sm text-theme-text-muted leading-relaxed">
            {isRateLimit
              ? "The shared public guest quota (60 req/hr) is temporarily exhausted. Sign in with GitHub (read:user only) or configure an optional Personal Access Token in Settings to unlock your personal 5,000 req/hr quota."
              : isPrivateRepo
              ? "Public repositories work with zero login. To inspect a private repository, add a fine-grained read-only Personal Access Token in Settings (kept strictly in ephemeral sessionStorage) or enable optional GitHub App OAuth on self-hosted deployments."
              : "Access to this resource is restricted or the request could not be authorized. Return home or review your token settings to continue."}
          </p>
        </div>

        {loginError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-theme-danger-surface border border-theme-red/30 text-xs text-theme-danger-text flex items-start gap-2 text-left"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{loginError}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-2">
          {isRateLimit && (
            <GitHubLoginButton
              size="md"
              quotaLabel="5,000 req/hr"
              className="w-full sm:w-auto"
              disabled={loading || signingIn}
              onClick={() => void handleGitHubSignIn()}
            />
          )}

          {(isRateLimit || isPrivateRepo) && (
            <Link
              href="/settings"
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto h-10 px-4 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-theme-text text-sm font-medium whitespace-nowrap transition-colors"
            >
              <Settings className="w-4 h-4 text-theme-blue" />
              <span>Configure PAT in Settings</span>
            </Link>
          )}

          <Link
            href="/"
            className={`inline-flex items-center justify-center gap-2 w-full sm:w-auto h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              isRateLimit || isPrivateRepo
                ? "bg-theme-surface-alt hover:bg-theme-surface border border-theme-border text-theme-text"
                : "bg-theme-blue hover:bg-theme-blue-hover text-white"
            }`}
          >
            <Home className="w-4 h-4" />
            <span>Return Home</span>
          </Link>
        </div>
      </Card>
    </div>
  );
}

export default function ForbiddenPage() {
  return (
    <Suspense fallback={<div className="min-h-[60vh] flex items-center justify-center text-xs text-theme-text-muted">Loading...</div>}>
      <ForbiddenContent />
    </Suspense>
  );
}
