"use client";

import React, { useState, Suspense } from "react";
import Image from "next/image";
import { AlertCircle, CheckCircle, LogOut } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useAuth } from "@/context/AuthContext";
import { GitHubLoginButton, GoogleLoginButton, GoogleLogoMark } from "@/components/auth/OAuthButtons";

const GoogleAuthCardInner: React.FC = () => {
  const {
    user,
    provider,
    hasGithubToken,
    githubConfigured,
    googleConfigured,
    capabilitiesLoading,
    signInWithGitHub,
    signInWithGoogle,
    signOut,
    loading
  } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleLogout = async () => {
    setAuthError(null);
    setLoggingOut(true);
    try {
      await signOut();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to sign out. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  };

  const handleProviderSignIn = async (kind: "github" | "google") => {
    setAuthError(null);
    try {
      if (kind === "github") {
        await signInWithGitHub("/settings");
      } else {
        await signInWithGoogle("/settings");
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : `Failed to start ${kind} sign-in. Please try again.`
      );
    }
  };

  const isChecking = loading || (!user && capabilitiesLoading);
  const anyProviderConfigured = githubConfigured || googleConfigured;

  return (
    <Card className="p-5 space-y-4 bg-theme-surface border border-theme-border rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between flex-wrap gap-3 pb-3 border-b border-theme-border">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center shrink-0">
            <GoogleLogoMark className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-semibold text-sm text-theme-text tracking-tight">
              Account &amp; Single Sign-On
            </h2>
            <p className="text-xs text-theme-text-muted">
              Optional identity via GitHub or Google. Drafts and snapshots stay local in this browser.
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {isChecking ? (
            <Badge variant="neutral" size="sm">
              Checking...
            </Badge>
          ) : user ? (
            <Badge variant="success" size="sm">
              <CheckCircle className="w-3 h-3 mr-1" aria-hidden="true" />
              Connected
            </Badge>
          ) : anyProviderConfigured ? (
            <Badge variant="neutral" size="sm">
              Sign-in Available
            </Badge>
          ) : (
            <Badge variant="neutral" size="sm">
              Not Configured
            </Badge>
          )}
        </div>
      </div>

      {authError && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 rounded-lg bg-theme-danger-surface border border-theme-red/20 text-theme-danger-text text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{authError}</span>
        </div>
      )}

      {/* Loading skeleton (prevents flash of sign-in buttons) */}
      {isChecking ? (
        <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border animate-pulse flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-theme-border/60 shrink-0" />
            <div className="space-y-2 flex-1 min-w-0">
              <div className="h-3.5 w-36 rounded bg-theme-border/60" />
              <div className="h-3 w-48 max-w-full rounded bg-theme-border/50" />
            </div>
          </div>
          <div className="h-9 w-24 rounded-lg bg-theme-border/60 shrink-0" />
        </div>
      ) : user ? (
        /* Authenticated State */
        <div className="p-4 rounded-xl bg-theme-surface-alt border border-theme-border flex flex-col sm:flex-row sm:items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {user.picture ? (
              <Image
                src={user.picture}
                alt={user.name}
                width={40}
                height={40}
                unoptimized
                className="w-10 h-10 rounded-full border border-theme-border object-cover shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center font-bold text-sm text-theme-blue shrink-0">
                {user.name.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm text-theme-text truncate">{user.name}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-green-surface text-theme-green-text border border-theme-green/30 whitespace-nowrap">
                  {provider === "github" ? "GitHub Verified" : "Google Verified"}
                  {hasGithubToken ? " · 5,000 req/hr" : ""}
                </span>
              </div>
              <span className="text-xs text-theme-text-muted block break-words">
                Signed in as {user.email || user.name} &middot; Drafts stored locally in this browser
              </span>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex items-center gap-1.5 text-xs text-theme-text-muted hover:text-theme-danger-text hover:bg-theme-danger-surface hover:border-theme-red/30 w-full sm:w-auto shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{loggingOut ? "Signing Out..." : "Sign Out"}</span>
          </Button>
        </div>
      ) : (
        /* Unauthenticated State */
        <div className="space-y-4">
          <p className="text-xs text-theme-text-muted leading-relaxed">
            Sign in optionally to attach a verified profile identity and raise your GitHub API rate limit (with GitHub sign-in). Drafts, notes, and workspace snapshots are stored locally in this browser — not synced across devices.
          </p>
          {anyProviderConfigured ? (
            <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
              {githubConfigured && (
                <GitHubLoginButton
                  size="sm"
                  quotaLabel="5,000 req/hr"
                  onClick={() => void handleProviderSignIn("github")}
                />
              )}
              {googleConfigured && (
                <GoogleLoginButton
                  size="sm"
                  onClick={() => void handleProviderSignIn("google")}
                />
              )}
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs text-theme-text-muted leading-relaxed">
              OAuth sign-in providers are not configured on this server. You can continue using RepoPilot with public GitHub URLs, local project folders, or a session-scoped GitHub personal access token above.
            </div>
          )}
        </div>
      )}
    </Card>
  );
};

export const GoogleAuthCard: React.FC = () => {
  return (
    <Suspense
      fallback={
        <Card className="p-6 bg-theme-surface border-theme-border shadow-xs animate-pulse">
          <div className="h-24 bg-theme-surface-alt rounded-lg" />
        </Card>
      }
    >
      <GoogleAuthCardInner />
    </Suspense>
  );
};
