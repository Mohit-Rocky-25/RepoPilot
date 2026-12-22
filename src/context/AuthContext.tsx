"use client";

import React, { createContext, useContext, useCallback, useEffect, useState } from "react";
import { SessionProvider, useSession, signIn, signOut as nextAuthSignOut } from "next-auth/react";
import type { GoogleUser } from "@/lib/googleAuth";

export type AuthProviderKind = "github" | "google";

interface AuthProviderFlags {
  github: boolean;
  google: boolean;
  githubAppOAuth: boolean;
}

interface AuthContextType {
  user: GoogleUser | null;
  provider?: AuthProviderKind;
  hasGithubToken: boolean;
  loading: boolean;
  isConfigured: boolean;
  googleConfigured: boolean;
  githubConfigured: boolean;
  githubAppOAuthConfigured: boolean;
  capabilitiesLoading: boolean;
  signInWithGoogle: (returnUrl?: string) => Promise<void>;
  signInWithGitHub: (returnUrl?: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AuthInnerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { data: session, status, update } = useSession();
  const [providerFlags, setProviderFlags] = useState<AuthProviderFlags>({
    github: false,
    google: false,
    githubAppOAuth: false
  });
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const loadAuthCapabilities = async () => {
      try {
        const res = await fetch("/api/ai/capabilities", {
          method: "GET",
          signal: controller.signal
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          authProviders?: Partial<AuthProviderFlags>;
        };
        if (!cancelled && data.authProviders) {
          setProviderFlags({
            github: Boolean(data.authProviders.github),
            google: Boolean(data.authProviders.google),
            githubAppOAuth: Boolean(data.authProviders.githubAppOAuth)
          });
        }
      } catch {
        // Leave flags false cleanly on network error or abort
      } finally {
        if (!cancelled) {
          setCapabilitiesLoading(false);
        }
      }
    };

    void loadAuthCapabilities();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const provider: AuthProviderKind | undefined = session?.provider;
  const sessionUser = session?.user;
  const rawId = sessionUser?.id?.trim();
  const rawEmail = sessionUser?.email?.trim() || "";
  const rawName = sessionUser?.name?.trim() || "Developer";

  const user: GoogleUser | null = sessionUser
    ? {
        id: rawId || rawEmail || `${provider || "oauth"}:${rawName}`,
        email: rawEmail,
        name: rawName,
        givenName: rawName.split(/\s+/)[0] || "Developer",
        picture: sessionUser.image || undefined,
        emailVerified: Boolean(rawEmail)
      }
    : null;

  const hasGithubToken = Boolean(session?.hasGithubToken);
  const loading = status === "loading";
  const isConfigured = providerFlags.github || providerFlags.google;

  const signInWithGoogle = useCallback(async (returnUrl: string = "/") => {
    await signIn("google", { callbackUrl: returnUrl });
  }, []);

  const signInWithGitHub = useCallback(async (returnUrl: string = "/") => {
    await signIn("github", { callbackUrl: returnUrl });
  }, []);

  const signOut = useCallback(async () => {
    await nextAuthSignOut({ callbackUrl: "/" });
  }, []);

  const refreshSession = useCallback(async () => {
    await update();
  }, [update]);

  return (
    <AuthContext.Provider
      value={{
        user,
        provider,
        hasGithubToken,
        loading,
        isConfigured,
        googleConfigured: providerFlags.google,
        githubConfigured: providerFlags.github,
        githubAppOAuthConfigured: providerFlags.githubAppOAuth,
        capabilitiesLoading,
        signInWithGoogle,
        signInWithGitHub,
        signOut,
        refreshSession
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <SessionProvider>
      <AuthInnerProvider>{children}</AuthInnerProvider>
    </SessionProvider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
