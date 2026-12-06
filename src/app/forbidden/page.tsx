"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ShieldAlert, Github, Lock, Home, Clock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/context/AuthContext";

function ForbiddenContent() {
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason") || "unauthorized";
  const { signInWithGitHub } = useAuth();

  const isRateLimit = reason === "rate_limit";
  const isPrivateRepo = reason === "private_repo";

  return (
    <div className="min-h-[85vh] bg-theme-bg flex items-center justify-center p-6 text-theme-text">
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
              ? "Private Repositories Are Not Indexed"
              : "Access Restricted"}
          </h1>

          <p className="text-sm text-theme-text-muted leading-relaxed">
            {isRateLimit
              ? "The shared public guest quota is temporarily exhausted. Sign in with your GitHub account (read:user only, zero private-repo permissions) to unlock your personal 5,000 req/hr quota."
              : isPrivateRepo
              ? "RepoPilot only indexes public GitHub repositories by design and requests zero private repository permissions."
              : "Access to this resource is restricted. Return to the RepoPilot home explorer to continue."}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          {isRateLimit && (
            <Button
              variant="primary"
              size="md"
              className="w-full sm:w-auto"
              icon={<Github className="w-4 h-4" />}
              onClick={() => void signInWithGitHub("/")}
            >
              Sign in with GitHub (5,000 req/hr)
            </Button>
          )}

          <Link href="/" className="w-full sm:w-auto">
            <Button
              variant={isRateLimit ? "secondary" : "primary"}
              size="md"
              className="w-full"
              icon={<Home className="w-4 h-4" />}
            >
              Return to Home
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}

export default function ForbiddenPage() {
  return (
    <Suspense fallback={<div className="min-h-[85vh] flex items-center justify-center text-xs text-theme-text-muted">Loading...</div>}>
      <ForbiddenContent />
    </Suspense>
  );
}
