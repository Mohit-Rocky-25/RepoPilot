"use client";

import React, { useEffect, Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
  LogOut
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { useAuth } from "@/context/AuthContext";
import { GitHubLoginButton, GoogleLoginButton } from "@/components/auth/OAuthButtons";

export const dynamic = "force-dynamic";

function LoginContent() {
  const searchParams = useSearchParams();
  const rawReturnUrl = searchParams.get("returnUrl") || searchParams.get("callbackUrl") || "/";
  const returnUrl =
    rawReturnUrl.startsWith("/") && !rawReturnUrl.startsWith("//") && !rawReturnUrl.startsWith("/\\")
      ? rawReturnUrl
      : "/";
  const authErrorParam = searchParams.get("error");

  const { user, provider, hasGithubToken, signInWithGitHub, signInWithGoogle, signOut, loading } = useAuth();
  const [error, setError] = React.useState<string | null>(null);

  useEffect(() => {
    if (authErrorParam) {
      setError(`Authentication failed (${authErrorParam}). Check AUTH_GOOGLE_* and AUTH_GITHUB_* environment variables.`);
    }
  }, [authErrorParam]);

  if (user) {
    const providerLabel = provider === "github" ? "GitHub" : "Google";
    return (
      <div className="min-h-[80vh] flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-8 text-center space-y-5 bg-theme-surface border-theme-border shadow-card rounded-2xl">
          <div className="w-16 h-16 rounded-full mx-auto overflow-hidden border-2 border-theme-blue shadow-xs">
            {user.picture ? (
              <Image src={user.picture} alt={user.name} width={64} height={64} unoptimized className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-full h-full bg-theme-blue text-white flex items-center justify-center font-bold text-xl">
                {user.name?.charAt(0) || "U"}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Badge variant="primary" size="sm">
              Signed in via {providerLabel}
              {hasGithubToken ? " · 5,000 req/hr quota" : ""}
            </Badge>
            <h2 className="text-lg font-bold text-theme-text">{user.name}</h2>
            {user.email && <p className="text-xs text-theme-text-muted">{user.email}</p>}
          </div>

          <div className="pt-2 flex flex-col gap-2.5">
            <Link href={returnUrl}>
              <Button variant="primary" size="md" className="w-full">
                Continue to RepoPilot
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="md"
              className="w-full"
              icon={<LogOut className="w-4 h-4" />}
              onClick={() => void signOut()}
            >
              Sign Out
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-sans font-medium text-theme-text-muted hover:text-theme-text transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Home</span>
        </Link>

        <Card className="p-8 bg-theme-surface border-theme-border shadow-card rounded-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="flex items-center justify-center gap-2 mb-3">
              <RepoPilotLogo size={28} variant="mark" withGlow />
              <span className="font-bold text-lg tracking-tight text-theme-text">RepoPilot</span>
            </div>
            <h1 className="text-xl font-bold text-theme-text tracking-tight">Sign in to RepoPilot</h1>
            <p className="text-xs text-theme-text-muted leading-relaxed max-w-sm mx-auto">
              Stateless HTTP-only JWT authentication. No database tracking, and zero private repository scopes requested.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-theme-danger-surface border border-theme-red/30 flex items-start gap-2.5 text-xs text-theme-danger-text">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <GitHubLoginButton
              size="lg"
              fullWidth
              quotaLabel="5,000 req/hr personal quota"
              onClick={() => void signInWithGitHub(returnUrl)}
              disabled={loading}
            />

            <GoogleLoginButton
              size="lg"
              fullWidth
              onClick={() => void signInWithGoogle(returnUrl)}
              disabled={loading}
            />
          </div>

          <div className="p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border flex items-start gap-2.5 text-xs text-theme-text-muted">
            <ShieldCheck className="w-4 h-4 text-theme-green shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              GitHub sign-in requests only <code className="font-mono text-theme-blue">read:user</code>. Access tokens stay encrypted inside HTTP-only JWT cookies and are never stored in browser storage.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-[80vh] flex items-center justify-center text-xs text-theme-text-muted">Loading...</div>}>
      <LoginContent />
    </Suspense>
  );
}
