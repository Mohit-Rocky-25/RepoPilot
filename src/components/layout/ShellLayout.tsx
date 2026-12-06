"use client";

import React from "react";
import Link from "next/link";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { BottomTabBar } from "./BottomTabBar";
import { ImportModal } from "@/components/modals/ImportModal";
import { CookieConsent } from "@/components/CookieConsent";
import { TopColorBar } from "@/components/ui/signature/TopColorBar";
import { FourDots } from "@/components/ui/signature/FourDots";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { GoogleUserNav } from "@/components/auth/GoogleUserNav";
import { Button } from "@/components/ui/Button";
import { ThemeSwitcher } from "@/components/ui/ThemeSwitcher";
import { useRepository, type UserIntent } from "@/context/RepositoryContext";
import { usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";

export const ShellLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const isLandingPage = pathname === "/";
  const isLoginPage = pathname === "/login";
  const {
    currentRepo,
    setIsImportModalOpen,
    rateLimit,
    aiConfig,
    authStatus,
    treeTruncated,
    userIntent,
    setUserIntent,
    loadedFromShaCache
  } = useRepository();

  if (isLandingPage || isLoginPage) {
    return (
      <div className="min-h-[100dvh] w-full max-w-[100vw] overflow-x-hidden bg-theme-bg text-theme-text font-sans antialiased selection:bg-theme-blue/20 selection:text-theme-blue flex flex-col pt-safe pb-safe">
        <TopColorBar />
        {/* Landing / Auth Top Navigation Bar */}
        <header className="h-14 bg-theme-surface border-b border-theme-border px-3 sm:px-6 flex items-center justify-between gap-2 shrink-0 select-none shadow-xs">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link href="/" aria-label="RepoPilot Home" className="min-h-[44px] flex items-center gap-2 py-2 group cursor-pointer shrink-0">
              <RepoPilotLogo size={22} variant="mark" withGlow />
              <span className="hidden min-[440px]:inline font-bold text-[15px] tracking-tight text-theme-text font-sans group-hover:text-theme-blue transition-colors">
                RepoPilot
              </span>
            </Link>
            <nav className="hidden md:flex items-center gap-1 ml-4 text-[13px] font-medium text-theme-text-muted">
              <Link href="/workplace" className="px-2.5 py-1 rounded hover:text-theme-text hover:bg-theme-surface-alt transition-colors">
                My Workplace
              </Link>
              <Link href="/explore" className="px-2.5 py-1 rounded hover:text-theme-text hover:bg-theme-surface-alt transition-colors">
                Explorer
              </Link>
              <Link href="/architecture" className="px-2.5 py-1 rounded hover:text-theme-text hover:bg-theme-surface-alt transition-colors">
                Architecture
              </Link>
              <Link href="/docs" className="px-2.5 py-1 rounded hover:text-theme-text hover:bg-theme-surface-alt transition-colors">
                Docs
              </Link>
              <Link href="/settings" className="px-2.5 py-1 rounded hover:text-theme-text hover:bg-theme-surface-alt transition-colors">
                Settings
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {!isLoginPage && <GoogleUserNav size="sm" />}
            <ThemeSwitcher size="sm" />
            <Button
              variant="primary"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => setIsImportModalOpen(true)}
            >
              Connect Repo
            </Button>
          </div>
        </header>

        <main className="flex-1">
          {children}
        </main>
        <ImportModal />
        <CookieConsent />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] min-h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-theme-bg text-theme-text font-sans antialiased selection:bg-theme-blue/20 selection:text-theme-blue pt-safe">
      {/* Signature Top 4-Color Bar */}
      <TopColorBar />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Pinned Left Sidebar */}
        <Sidebar />

        {/* Main Content Area */}
        <div className="flex flex-col flex-1 min-w-0 overflow-hidden bg-theme-bg">
          {/* Top Header */}
          <Header
            currentRepo={currentRepo}
            onOpenImport={() => setIsImportModalOpen(true)}
            rateLimit={rateLimit}
            aiStatus={aiConfig.isAvailable ? "ready" : "offline"}
            authStatus={authStatus}
          />

          {/* Guided Workspace Pathway Bar */}
          <nav
            aria-label="Workspace workflow pathway"
            className="hidden md:flex items-center gap-1.5 px-4 py-2 bg-theme-surface-alt/80 border-b border-theme-border text-xs font-sans overflow-x-auto shrink-0"
          >
            <span className="text-theme-text-muted font-semibold mr-1 shrink-0">Workflow:</span>
            {[
              { step: "1", label: "Explore Code", href: "/explore" },
              { step: "2", label: "Architecture Map", href: "/architecture" },
              { step: "3", label: "Code Assistant", href: "/assistant" },
              { step: "4", label: "Debug & Patch", href: "/debugging" },
              { step: "5", label: "My Workplace", href: "/workplace" }
            ].map((item, idx) => {
              const active = pathname === item.href;
              return (
                <React.Fragment key={item.href}>
                  {idx > 0 && <span className="text-theme-border shrink-0">→</span>}
                  <Link
                    href={item.href}
                    className={`px-2.5 py-1 rounded-full transition-colors shrink-0 ${
                      active
                        ? "bg-theme-blue/15 text-theme-blue font-semibold border border-theme-blue/30"
                        : "text-theme-text-muted font-medium hover:text-theme-text hover:bg-theme-surface"
                    }`}
                  >
                    {item.step}. {item.label}
                  </Link>
                </React.Fragment>
              );
            })}

            <div className="ml-auto flex items-center gap-1.5 shrink-0 pl-3 border-l border-theme-border">
              <span className="text-theme-text-muted font-semibold mr-1 shrink-0">Goal:</span>
              {(
                [
                  { id: "contributor", label: "First-Time Contributor" },
                  { id: "bug_hunter", label: "Bug Hunter" },
                  { id: "architecture", label: "Architecture Review" }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setUserIntent(opt.id as UserIntent)}
                  className={`px-2.5 py-1 rounded-full transition-colors shrink-0 cursor-pointer ${
                    userIntent === opt.id
                      ? "bg-theme-purple/15 text-theme-purple font-semibold border border-theme-purple/30"
                      : "text-theme-text-muted font-medium hover:text-theme-text hover:bg-theme-surface"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </nav>

          {/* Dynamic Page Content */}
          <main className="flex-1 overflow-y-auto bg-theme-bg p-3 sm:p-4 md:p-6 lg:p-8 pb-20 md:pb-8">
            <div className="max-w-[1340px] mx-auto">
              {loadedFromShaCache && (
                <div className="mb-3 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-theme-green-surface border border-theme-green/30 text-theme-green-text text-xs font-sans font-medium">
                  <span className="w-2 h-2 rounded-full bg-theme-green" />
                  <span>Loaded from local SHA cache</span>
                </div>
              )}
              {treeTruncated && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-lg bg-theme-warning-surface border border-theme-warning/40 text-theme-warning-text text-xs font-mono flex items-center gap-2.5 shadow-xs"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Repository Tree Truncated:</strong> This repository exceeded GitHub&apos;s recursive tree API limit (<code>treeResponse.truncated === true</code>). Some deeply nested files may be omitted from the index.
                  </span>
                </div>
              )}
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Persistent Mobile Bottom Navigation Bar */}
      <BottomTabBar />

      {/* Modals */}
      <ImportModal />
      <CookieConsent />
    </div>
  );
};
