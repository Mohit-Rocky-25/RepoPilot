"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  GitBranch,
  FolderArchive,
  GitCommit,
  Plus,
  ArrowLeft,
  Home,
  ChevronRight,
  ShieldCheck,
  Menu,
  X,
  FolderTree,
  Search,
  Cpu,
  Bot,
  Bug,
  GitPullRequest,
  Activity,
  Settings as SettingsIcon,
  BookOpen,
  Compass
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ThemeSwitcher } from "@/components/ui/ThemeSwitcher";
import { FourDots } from "@/components/ui/signature/FourDots";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { GoogleUserNav } from "@/components/auth/GoogleUserNav";
import { probePythonEngineHealth } from "@/lib/engineClient";
import { APP_VERSION_LABEL } from "@/lib/version";

interface HeaderProps {
  currentRepo?: {
    owner: string;
    repo: string;
    defaultBranch?: string;
    commitSha?: string;
    isLocal?: boolean;
    visibility?: "public" | "private";
    ownership?: {
      isOwner: boolean;
      accessLevel: "admin" | "write" | "read" | "public";
      authenticatedUser?: string;
      isPrivate: boolean;
    };
  } | null;
  onOpenImport?: () => void;
  rateLimit?: {
    remaining: number;
    limit: number;
  };
  aiStatus?: "ready" | "offline" | "connecting";
  authStatus?: {
    authenticated: boolean;
    user?: string;
    checking?: boolean;
  };
}

const getSectionDetails = (path: string) => {
  if (!path || path === "/") return { name: "Home", href: "/" };
  const segment = path.replace(/^\//, "").split("/")[0];
  switch (segment) {
    case "explore":
      return { name: "Code Explorer", href: "/explore" };
    case "architecture":
      return { name: "Architecture", href: "/architecture" };
    case "debugging":
      return { name: "Debugging", href: "/debugging" };
    case "assistant":
      return { name: "Assistant", href: "/assistant" };
    case "patches":
      return { name: "Patch Review", href: "/patches" };
    case "search":
      return { name: "Search", href: "/search" };
    case "settings":
      return path.includes("/ai")
        ? { name: "Local AI", href: "/settings/ai" }
        : { name: "Settings", href: "/settings" };
    case "workplace":
      return { name: "Workplace", href: "/workplace" };
    case "history":
      return { name: "History", href: "/history" };
    case "docs":
      return { name: "Docs", href: "/docs" };
    case "examples":
      return { name: "Examples", href: "/examples" };
    case "forbidden":
      return { name: "Access Restricted", href: "/forbidden" };
    case "login":
      return { name: "Sign In", href: "/login" };
    default:
      return { name: "Not Found", href: "/" };
  }
};

const DRAWER_NAV_SECTIONS = [
  {
    title: "Workspace",
    items: [
      { name: "Home", href: "/", icon: Home },
      { name: "My Workplace", href: "/workplace", icon: FolderArchive },
      { name: "Code Explorer", href: "/explore", icon: FolderTree },
      { name: "Search & Symbols", href: "/search", icon: Search },
      { name: "Architecture Map", href: "/architecture", icon: Cpu },
      { name: "Saved Workspaces", href: "/history", icon: FolderArchive }
    ]
  },
  {
    title: "Analysis",
    items: [
      { name: "Code Assistant", href: "/assistant", icon: Bot },
      { name: "Bug Investigation", href: "/debugging", icon: Bug },
      { name: "Patch Review", href: "/patches", icon: GitPullRequest }
    ]
  },
  {
    title: "Resources",
    items: [
      { name: "Examples", href: "/examples", icon: Compass },
      { name: "Local AI (Ollama)", href: "/settings/ai", icon: Activity },
      { name: "Settings & Token", href: "/settings", icon: SettingsIcon },
      { name: "Documentation", href: "/docs", icon: BookOpen }
    ]
  }
];

export const Header: React.FC<HeaderProps> = ({
  currentRepo,
  onOpenImport,
  rateLimit,
  aiStatus = "offline",
  authStatus
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const section = getSectionDetails(pathname);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [pythonEngineConnected, setPythonEngineConnected] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const quotaRef = useRef<HTMLDivElement>(null);

  // Never misrepresent unauthenticated quota as 5,000/hr before the API confirms it
  const effectiveQuota =
    rateLimit && (authStatus?.authenticated || rateLimit.limit <= 60)
      ? rateLimit
      : rateLimit && rateLimit.limit > 0 && !authStatus?.checking
        ? rateLimit
        : { remaining: 60, limit: 60 };

  useEffect(() => {
    let cancelled = false;
    probePythonEngineHealth(1000).then((ok) => {
      if (!cancelled) setPythonEngineConnected(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
    setQuotaOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!quotaOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (quotaRef.current && !quotaRef.current.contains(e.target as Node)) {
        setQuotaOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuotaOpen(false);
    };
    document.addEventListener("mousedown", onOutsideClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutsideClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [quotaOpen]);

  useEffect(() => {
    if (!drawerOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
      } else if (e.key === "Tab" && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length > 0) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [drawerOpen]);

  return (
    <>
      <header className="h-14 bg-theme-surface border-b border-theme-border px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 select-none">
        {/* MOBILE VIEW */}
        <div className="flex md:hidden items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            className="flex items-center justify-center min-h-[40px] min-w-[40px] -ml-1 rounded-lg text-theme-text hover:bg-theme-surface-alt transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-theme-text min-w-0">
            <RepoPilotLogo size={18} variant="mark" />
            <span className="truncate">{section.name}</span>
          </Link>
        </div>

        {/* DESKTOP VIEW */}
        <div className="hidden md:flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
          <div className="flex items-center gap-1 pr-2 border-r border-theme-border shrink-0">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  router.back();
                } else {
                  router.push("/");
                }
              }}
              aria-label="Go back"
              title="Go back to previous page"
              className="flex items-center justify-center h-8 w-8 rounded-md text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <Link
              href="/"
              title="Go to RepoPilot Home"
              className="flex items-center gap-1.5 px-2 h-8 rounded-md text-xs font-medium text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors"
            >
              <Home className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Home</span>
            </Link>
          </div>

          <div className="hidden 2xl:flex items-center gap-1.5 text-xs text-theme-text-muted shrink-0">
            <span className="font-medium text-theme-text">{section.name}</span>
            <ChevronRight className="w-3 h-3 text-theme-border-hover" />
          </div>

          {currentRepo ? (
            <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
              <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-md bg-theme-surface-alt border border-theme-border text-xs font-mono min-w-0 max-w-full">
                <span className="text-theme-text font-semibold truncate max-w-[140px] xl:max-w-[220px]">
                  {currentRepo.owner}/{currentRepo.repo}
                </span>
                {currentRepo.isLocal ? (
                  <span className="text-theme-green-text flex items-center gap-1 font-sans font-medium bg-theme-green-surface px-1.5 py-0.5 rounded text-[11px] shrink-0">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Local</span>
                  </span>
                ) : (
                  <>
                    <span className="text-theme-text-muted hidden sm:inline">@</span>
                    <span className="text-theme-blue-text hidden sm:flex items-center gap-1 font-medium shrink-0">
                      <GitBranch className="w-3 h-3" />
                      {currentRepo.defaultBranch || "main"}
                    </span>
                    {currentRepo.commitSha && (
                      <span className="text-theme-text-muted hidden lg:flex items-center gap-0.5 ml-1 pl-1.5 border-l border-theme-border shrink-0 tabular-nums">
                        <GitCommit className="w-3 h-3" />
                        {currentRepo.commitSha.slice(0, 7)}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-theme-text-muted truncate hidden lg:inline">
                No repository active
              </span>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={onOpenImport}
              >
                Connect Repo
              </Button>
            </div>
          )}
        </div>

        {/* GLOBAL ACTIONS */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            href="/workplace"
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-xs font-medium text-theme-text transition-colors shrink-0"
            title="View saved workplace drafts and history"
          >
            <FolderArchive className="w-3.5 h-3.5 text-theme-blue-text shrink-0" />
            <span>Workplace</span>
          </Link>

          {/* Compact Quota Indicator (click for details; honest 60/hr unauth default) */}
          <div className="relative hidden xl:block" ref={quotaRef}>
            <button
              type="button"
              onClick={() => setQuotaOpen((prev) => !prev)}
              aria-expanded={quotaOpen}
              aria-haspopup="true"
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md bg-theme-surface-alt hover:bg-theme-surface border border-theme-border text-[11px] font-mono text-theme-text-muted hover:text-theme-text transition-colors cursor-pointer tabular-nums"
              title="GitHub API quota details"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  authStatus?.authenticated
                    ? "bg-theme-green"
                    : effectiveQuota.remaining < 15
                      ? "bg-theme-red"
                      : "bg-theme-text-subtle"
                }`}
              />
              <span>
                {effectiveQuota.remaining}/{effectiveQuota.limit}
              </span>
            </button>

            {quotaOpen && (
              <div
                role="dialog"
                aria-label="API quota and engine status"
                className="absolute right-0 mt-2 w-64 rounded-lg bg-theme-surface border border-theme-border shadow-md p-3 z-50 text-xs space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-theme-text">GitHub API Quota</span>
                  <span className="font-mono text-theme-text-secondary tabular-nums">
                    {effectiveQuota.remaining}/{effectiveQuota.limit}/hr
                  </span>
                </div>
                <p className="text-[11.5px] text-theme-text-muted leading-relaxed">
                  {authStatus?.authenticated
                    ? `Signed in as @${authStatus.user || "user"}. Using authenticated quota.`
                    : "Unauthenticated public limit is 60 req/hr. Sign in with GitHub or add a token in Settings for 5,000 req/hr."}
                </p>
                <div className="pt-2 border-t border-theme-border flex items-center justify-between text-[11.5px]">
                  <span className="text-theme-text-muted">AI Mode</span>
                  <span className={aiStatus === "ready" ? "text-theme-green-text font-medium" : "text-theme-text"}>
                    {aiStatus === "ready" ? "Ollama ready" : "Offline deterministic"}
                  </span>
                </div>
                {pythonEngineConnected && (
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-theme-text-muted">Python Engine</span>
                    <span className="text-theme-green-text font-medium">Connected</span>
                  </div>
                )}
                <Link
                  href="/settings"
                  onClick={() => setQuotaOpen(false)}
                  className="block text-center py-1.5 rounded-md border border-theme-border hover:bg-theme-surface-alt text-theme-blue-text font-medium transition-colors"
                >
                  Manage Quota &amp; Settings
                </Link>
              </div>
            )}
          </div>

          <ThemeSwitcher size="sm" />

          <div className="hidden sm:block">
            <GoogleUserNav size="sm" />
          </div>

          {currentRepo && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={onOpenImport}
              className="hidden sm:inline-flex"
            >
              Switch
            </Button>
          )}
        </div>
      </header>

      {/* ACCESSIBLE MOBILE DRAWER */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />

          <div
            ref={drawerRef}
            className="relative w-[300px] max-w-[85vw] h-full bg-theme-surface border-r border-theme-border flex flex-col shadow-lg z-10 pt-safe pb-safe"
          >
            <div className="h-14 flex items-center justify-between px-4 border-b border-theme-border shrink-0">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className="flex items-center gap-2"
              >
                <RepoPilotLogo size={20} variant="mark" />
                <span className="font-semibold text-sm tracking-tight text-theme-text">
                  RepoPilot
                </span>
              </Link>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {currentRepo ? (
              <div className="p-3 mx-3 mt-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs font-mono space-y-1.5 shrink-0">
                <div className="flex items-center justify-between">
                  <span className="text-theme-text-muted font-sans text-[11px]">
                    Active Repository
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenImport?.();
                    }}
                    className="text-theme-blue-text hover:underline text-[11px] font-sans font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Switch</span>
                  </button>
                </div>
                <div className="font-semibold text-theme-text truncate">
                  {currentRepo.owner}/{currentRepo.repo}
                </div>
                <div className="flex items-center gap-2 text-theme-text-muted text-[11px]">
                  <GitBranch className="w-3 h-3 text-theme-blue-text" />
                  <span>{currentRepo.defaultBranch || "main"}</span>
                  {currentRepo.commitSha && (
                    <span className="tabular-nums">({currentRepo.commitSha.slice(0, 7)})</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-3 mx-3 mt-3 rounded-lg bg-theme-surface-alt border border-theme-border text-xs space-y-2 shrink-0">
                <span className="text-theme-text-muted text-[11px] block">
                  No repository connected
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenImport?.();
                  }}
                >
                  Connect Repository
                </Button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {DRAWER_NAV_SECTIONS.map((sec) => (
                <div key={sec.title}>
                  <div className="px-2 pb-1.5 text-[11px] tracking-wider text-theme-text-muted uppercase font-semibold">
                    {sec.title}
                  </div>
                  <div className="space-y-0.5">
                    {sec.items.map((item) => {
                      const isActive =
                        item.href === "/"
                          ? pathname === "/"
                          : pathname.startsWith(item.href);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => setDrawerOpen(false)}
                          className={`flex items-center gap-3 px-3 min-h-[44px] text-sm font-medium rounded-lg border-l-2 transition-colors ${
                            isActive
                              ? "bg-theme-blue-surface border-theme-blue text-theme-blue-text font-semibold"
                              : "border-transparent text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt"
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-theme-border bg-theme-surface shrink-0 space-y-2.5">
              <GoogleUserNav size="sm" />
              <div className="flex items-center justify-between text-xs pt-2 border-t border-theme-border">
                <span className="text-theme-text-muted">Theme</span>
                <ThemeSwitcher size="sm" showLabels />
              </div>
              <div className="flex items-center justify-between text-[11px] text-theme-text-muted pt-1 border-t border-theme-border">
                <div className="flex items-center gap-1.5">
                  <FourDots size="xs" />
                  <span>RepoPilot {APP_VERSION_LABEL}</span>
                </div>
                <span className="text-theme-green-text font-medium">Read-only core</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
