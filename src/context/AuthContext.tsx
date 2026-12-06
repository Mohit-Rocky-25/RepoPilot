"use client";

import React, { createContext, useContext, useCallback } from "react";
import { SessionProvider, useSession, signIn, signOut as nextAuthSignOut } from "next-auth/react";
import type { GoogleUser } from "@/lib/googleAuth";

export type AuthProviderKind = "github" | "google";

interface AuthContextType {
  user: GoogleUser | null;
  provider?: AuthProviderKind;
  hasGithubToken: boolean;
  loading: boolean;
  isConfigured: boolean;
  googleConfigured: boolean;
  signInWithGoogle: (returnUrl?: string) => Promise<void>;
  signInWithGitHub: (returnUrl?: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AuthInnerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { data: session, status, update } = useSession();

  const user: GoogleUser | null = session?.user
    ? {
        id: session.user.email || session.user.name || "user",
        email: session.user.email || "",
        name: session.user.name || "Developer",
        givenName: (session.user.name || "Developer").split(" ")[0],
        picture: session.user.image || undefined,
        emailVerified: true
      }
    : null;

  const provider: AuthProviderKind | undefined = session?.provider;
  const hasGithubToken = Boolean(session?.hasGithubToken);
  const loading = status === "loading";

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
        isConfigured: true,
        googleConfigured: true,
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
