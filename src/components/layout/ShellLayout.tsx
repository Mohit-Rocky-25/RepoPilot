"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, Menu, X } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { BottomTabBar } from "./BottomTabBar";
import { ImportModal } from "@/components/modals/ImportModal";
import { CookieConsent } from "@/components/CookieConsent";
import { TopColorBar } from "@/components/ui/signature/TopColorBar";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { GoogleUserNav } from "@/components/auth/GoogleUserNav";
import { Button } from "@/components/ui/Button";
import { ThemeSwitcher } from "@/components/ui/ThemeSwitcher";
import { useRepository } from "@/context/RepositoryContext";
import { useAuth } from "@/context/AuthContext";

const LANDING_NAV_LINKS = [
  { label: "Explore", href: "/explore" },
  { label: "Architecture", href: "/architecture" },
  { label: "Docs", href: "/docs" },
  { label: "Workplace", href: "/workplace" }
];

export const ShellLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const isLandingPage = pathname === "/";
  const isLoginPage = pathname === "/login";
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const {
    currentRepo,
    setIsImportModalOpen,
    rateLimit,
    aiConfig,
    authStatus,
    treeTruncated,
    loadedFromShaCache
  } = useRepository();
  const { user } = useAuth();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  if (isLandingPage || isLoginPage) {
    return (
      <div className="min-h-[100dvh] w-full max-w-[100vw] overflow-x-hidden bg-theme-bg text-theme-text font-sans antialiased selection:bg-theme-blue/20 selection:text-theme-text flex flex-col pt-safe pb-safe">
        {/* Must remain the first div[aria-hidden="true"] on "/" for light-mode identity bar check */}
        <TopColorBar />

        <header className="sticky top-0 z-30 bg-theme-surface/95 backdrop-blur-sm border-b border-theme-border shrink-0 select-none">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-10 h-14 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-6 min-w-0">
              <Link
                href="/"
                className="min-h-[40px] flex items-center gap-2 shrink-0 group focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue rounded-md"
              >
                <RepoPilotLogo size={20} variant="mark" />
                <span className="font-bold text-[15px] tracking-tight text-theme-text group-hover:text-theme-blue-text transition-colors">
                  RepoPilot
                </span>
              </Link>

              <nav
                aria-label="Primary navigation"
                className="hidden lg:flex items-center gap-1 text-[13px] font-medium text-theme-text-muted"
              >
                {LANDING_NAV_LINKS.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                        active
                          ? "text-theme-blue-text bg-theme-blue-surface"
                          : "text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ThemeSwitcher size="sm" />

              {!isLoginPage && (
                user ? (
                  <div className="hidden sm:block">
                    <GoogleUserNav size="sm" />
                  </div>
                ) : (
                  <Link
                    href="/login"
                    className="hidden lg:inline-flex items-center justify-center px-3 h-8 rounded-lg text-xs font-medium text-theme-text-secondary hover:text-theme-text hover:bg-theme-surface-alt border border-transparent hover:border-theme-border transition-colors whitespace-nowrap"
                  >
                    Sign In
                  </Link>
                )
              )}

              <Button
                variant="primary"
                size="sm"
                className="hidden lg:inline-flex whitespace-nowrap"
                onClick={() => setIsImportModalOpen(true)}
              >
                Connect Repo
              </Button>

              <button
                type="button"
                aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileMenuOpen}
                aria-controls="landing-mobile-menu"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="lg:hidden inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-theme-text transition-colors cursor-pointer"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <div
              id="landing-mobile-menu"
              className="lg:hidden border-t border-theme-border bg-theme-surface px-4 py-3 space-y-3"
            >
              <nav aria-label="Mobile navigation" className="grid gap-1">
                {LANDING_NAV_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center px-3 min-h-[44px] rounded-lg text-sm font-medium text-theme-text hover:bg-theme-surface-alt transition-colors"
                  >
                    {item.label}
                  </Link>
                ))}
                <Link
                  href="/examples"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center px-3 min-h-[44px] rounded-lg text-sm font-medium text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors"
                >
                  Examples
                </Link>
                <Link
                  href="/settings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center px-3 min-h-[44px] rounded-lg text-sm font-medium text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors"
                >
                  Settings
                </Link>
              </nav>

              <div className="pt-2 border-t border-theme-border flex flex-col gap-2">
                {!isLoginPage && !user && (
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-sm font-medium text-theme-text transition-colors"
                  >
                    Sign In
                  </Link>
                )}
                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setIsImportModalOpen(true);
                  }}
                >
                  Connect Repo
                </Button>
              </div>
            </div>
          )}
        </header>

        <main className="flex-1">{children}</main>
        <ImportModal />
        <CookieConsent />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] min-h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-theme-bg text-theme-text font-sans antialiased selection:bg-theme-blue/20 selection:text-theme-text pt-safe">
      <TopColorBar />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />

        <div className="flex flex-col flex-1 min-w-0 overflow-hidden bg-theme-bg">
          <Header
            currentRepo={currentRepo}
            onOpenImport={() => setIsImportModalOpen(true)}
            rateLimit={rateLimit}
            aiStatus={aiConfig.isAvailable ? "ready" : "offline"}
            authStatus={authStatus}
          />

          <main className="flex-1 overflow-y-auto bg-theme-bg p-3 sm:p-4 md:p-6 lg:p-8 pb-20 md:pb-8">
            <div className="max-w-[1340px] mx-auto">
              {loadedFromShaCache && (
                <div className="mb-3 inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-theme-green-surface border border-theme-green/30 text-theme-green-text text-xs font-sans font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-theme-green" />
                  <span>Loaded from local SHA cache</span>
                </div>
              )}
              {treeTruncated && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-lg bg-theme-warning-surface border border-theme-warning/40 text-theme-warning-text text-xs font-sans flex items-center gap-2.5 shadow-xs"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Repository Tree Truncated:</strong> This repository exceeded
                    GitHub&apos;s recursive tree API limit (
                    <code className="font-mono">treeResponse.truncated === true</code>). Some deeply
                    nested files may be omitted from the index.
                  </span>
                </div>
              )}
              {children}
            </div>
          </main>
        </div>
      </div>

      <BottomTabBar />
      <ImportModal />
      <CookieConsent />
    </div>
  );
};
