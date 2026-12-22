"use client";

import React, { useState, useEffect, useRef, useId, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LogOut,
  LogIn,
  FolderArchive,
  Settings as SettingsIcon,
  ChevronDown,
  CheckCircle2
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useWorkspace } from "@/context/WorkspaceContext";
import { GitHubLoginButton, GoogleLoginButton } from "@/components/auth/OAuthButtons";

export interface GoogleUserNavProps {
  size?: "sm" | "md";
  className?: string;
}

export const GoogleUserNav: React.FC<GoogleUserNavProps> = ({
  size = "md",
  className = ""
}) => {
  const pathname = usePathname();
  const menuId = useId();
  const { snapshots } = useWorkspace();
  const {
    user,
    provider,
    hasGithubToken,
    loading,
    githubConfigured,
    googleConfigured,
    capabilitiesLoading,
    signInWithGitHub,
    signInWithGoogle,
    signOut
  } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef(false);

  const closeMenu = useCallback((returnFocus: boolean) => {
    restoreFocusRef.current = returnFocus;
    setDropdownOpen(false);
  }, []);

  useEffect(() => {
    setDropdownOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!dropdownOpen) {
      if (restoreFocusRef.current) {
        restoreFocusRef.current = false;
        triggerRef.current?.focus();
      }
      return;
    }

    // Move initial focus to the first menu item
    const getItems = () =>
      Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

    const focusTimer = window.setTimeout(() => {
      const items = getItems();
      items[0]?.focus();
    }, 0);

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        closeMenu(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const items = getItems();
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu(true);
        return;
      }
      if (e.key === "Tab") {
        closeMenu(false);
        return;
      }
      if (items.length === 0) return;

      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
        items[nextIndex]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prevIndex = currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1;
        items[prevIndex]?.focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === "End") {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dropdownOpen, closeMenu]);

  const returnUrl = pathname || "/";
  const loginHref = `/login?returnUrl=${encodeURIComponent(returnUrl)}`;

  const triggerSizeClasses =
    size === "sm"
      ? "px-2 py-1 min-h-[32px] text-xs gap-1.5"
      : "px-2.5 py-1.5 min-h-[36px] text-xs gap-2";
  const avatarSizeClass = size === "sm" ? "w-5 h-5" : "w-6 h-6";
  const avatarPx = size === "sm" ? 20 : 24;

  if (loading) {
    return (
      <div
        aria-hidden="true"
        className={`h-8 w-20 rounded-xl bg-theme-surface-alt border border-theme-border animate-pulse shrink-0 ${className}`}
      />
    );
  }

  if (!user) {
    const anyConfigured = githubConfigured || googleConfigured;

    return (
      <div className={`flex items-center gap-1.5 shrink-0 ${className}`}>
        {/* Compact trigger below xl: prevents two full OAuth buttons crowding 768px/1024px headers */}
        <Link
          href={loginHref}
          aria-label="Sign in"
          className={`xl:hidden inline-flex items-center justify-center rounded-xl font-semibold text-theme-text bg-theme-surface hover:bg-theme-surface-alt border border-theme-border hover:border-theme-border-hover transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue focus-visible:ring-offset-2 focus-visible:ring-offset-theme-bg ${triggerSizeClasses}`}
        >
          <LogIn className="w-3.5 h-3.5 text-theme-blue shrink-0" aria-hidden="true" />
          <span>Sign In</span>
        </Link>

        {/* Desktop controls: reflect live provider configuration */}
        <div className="hidden xl:flex items-center gap-1.5">
          {capabilitiesLoading ? (
            <div
              aria-hidden="true"
              className="h-8 w-24 rounded-xl bg-theme-surface-alt border border-theme-border animate-pulse"
            />
          ) : anyConfigured ? (
            <>
              {githubConfigured && (
                <GitHubLoginButton
                  size={size === "sm" ? "sm" : "sm"}
                  compactMobileLabel
                  quotaLabel="5,000 req/hr"
                  quotaDesktopOnly
                  onClick={() => void signInWithGitHub(returnUrl)}
                  title="Sign in with GitHub — 5,000 req/hr personal quota (read-only user profile)"
                />
              )}
              {googleConfigured && (
                <GoogleLoginButton
                  size={size === "sm" ? "sm" : "sm"}
                  compactMobileLabel
                  onClick={() => void signInWithGoogle(returnUrl)}
                  title="Sign in with Google"
                />
              )}
            </>
          ) : (
            <Link
              href={loginHref}
              className={`inline-flex items-center justify-center rounded-xl font-semibold text-theme-text bg-theme-surface hover:bg-theme-surface-alt border border-theme-border hover:border-theme-border-hover transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue focus-visible:ring-offset-2 focus-visible:ring-offset-theme-bg ${triggerSizeClasses}`}
            >
              <LogIn className="w-3.5 h-3.5 text-theme-blue shrink-0" aria-hidden="true" />
              <span>Sign In</span>
            </Link>
          )}
        </div>
      </div>
    );
  }

  const firstName = user.givenName || user.name.split(/\s+/)[0] || "Developer";
  const providerLabel = provider === "github" ? "GitHub" : "Google";

  return (
    <div className={`relative inline-block text-left shrink-0 ${className}`} ref={dropdownRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setDropdownOpen((prev) => !prev)}
        aria-expanded={dropdownOpen}
        aria-haspopup="menu"
        aria-controls={menuId}
        className={`inline-flex items-center rounded-xl bg-theme-surface hover:bg-theme-surface-alt border border-theme-border hover:border-theme-blue/40 transition-all cursor-pointer shadow-xs group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue focus-visible:ring-offset-2 focus-visible:ring-offset-theme-bg ${triggerSizeClasses}`}
      >
        <div className={`relative shrink-0 ${avatarSizeClass}`}>
          {user.picture ? (
            <Image
              src={user.picture}
              alt={user.name}
              width={avatarPx}
              height={avatarPx}
              unoptimized
              className={`${avatarSizeClass} rounded-full border border-theme-border object-cover`}
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              className={`${avatarSizeClass} rounded-full bg-theme-blue-surface border border-theme-blue/30 text-theme-blue font-bold text-[10px] flex items-center justify-center`}
            >
              {firstName.charAt(0).toUpperCase()}
            </div>
          )}
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-theme-green border border-theme-surface"
          />
        </div>

        <span className="font-semibold text-theme-text group-hover:text-theme-blue transition-colors max-w-[90px] truncate hidden sm:inline">
          {firstName}
        </span>

        <span className="hidden md:inline text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-blue-surface text-theme-blue border border-theme-blue/30">
          {providerLabel}
        </span>

        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 text-theme-text-muted transition-transform duration-200 ${
            dropdownOpen ? "rotate-180 text-theme-blue" : ""
          }`}
        />
      </button>

      {dropdownOpen && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-orientation="vertical"
          aria-label="Account menu"
          className="absolute right-0 mt-2 w-64 rounded-2xl bg-theme-surface border border-theme-border shadow-card z-50 p-2 space-y-1.5"
        >
          <div
            role="none"
            className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border flex items-center gap-3"
          >
            {user.picture ? (
              <Image
                src={user.picture}
                alt={user.name}
                width={36}
                height={36}
                unoptimized
                className="w-9 h-9 rounded-full border border-theme-border object-cover shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-theme-blue-surface border border-theme-blue/30 text-theme-blue font-bold text-xs flex items-center justify-center shrink-0">
                {firstName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-xs text-theme-text truncate">{user.name}</span>
                <CheckCircle2 className="w-3 h-3 text-theme-blue shrink-0" aria-hidden="true" />
              </div>
              <span className="text-[11px] text-theme-text-muted truncate block">
                Signed in as {user.email || `${providerLabel} Session`}
              </span>
              <span className="inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-surface border border-theme-border text-theme-text-muted">
                {providerLabel}
                {hasGithubToken ? " · 5,000 req/hr" : ""}
              </span>
              <span className="block mt-1 text-[10px] text-theme-text-subtle">
                Drafts stored locally in this browser
              </span>
            </div>
          </div>

          <div role="none" className="py-1 space-y-0.5 text-xs">
            <Link
              href="/workplace"
              role="menuitem"
              tabIndex={-1}
              onClick={() => closeMenu(false)}
              className="flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none text-theme-text hover:text-theme-blue transition-colors"
            >
              <div className="flex items-center gap-2">
                <FolderArchive className="w-4 h-4 text-theme-blue" aria-hidden="true" />
                <span className="font-medium">My Workplace &amp; Drafts</span>
              </div>
              {snapshots.length > 0 && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-blue-surface text-theme-blue border border-theme-blue/30">
                  {snapshots.length}
                </span>
              )}
            </Link>

            <Link
              href="/settings"
              role="menuitem"
              tabIndex={-1}
              onClick={() => closeMenu(false)}
              className="flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-theme-surface-alt focus:bg-theme-surface-alt focus:outline-none text-theme-text hover:text-theme-blue transition-colors"
            >
              <SettingsIcon className="w-4 h-4 text-theme-text-muted" aria-hidden="true" />
              <span className="font-medium">Settings</span>
            </Link>
          </div>

          <div role="none" className="border-t border-theme-border pt-1">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                closeMenu(false);
                void signOut().catch((err) => {
                  console.warn("Sign out failed:", err);
                });
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-theme-danger-surface focus:bg-theme-danger-surface focus:outline-none text-theme-text-muted hover:text-theme-danger-text transition-colors text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
