"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LogOut,
  FolderArchive,
  Settings as SettingsIcon,
  ChevronDown,
  Github,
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
  const { snapshots } = useWorkspace();
  const { user, provider, hasGithubToken, signInWithGitHub, signInWithGoogle, signOut } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDropdownOpen(false);
  }, [pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDropdownOpen(false);
    };

    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dropdownOpen]);

  const returnUrl = pathname || "/";

  if (!user) {
    return (
      <div className={`flex items-center gap-1.5 shrink-0 ${className}`}>
        <GitHubLoginButton
          size="sm"
          compactMobileLabel
          quotaLabel="5,000 req/hr"
          quotaDesktopOnly
          onClick={() => signInWithGitHub(returnUrl)}
          title="Sign in with GitHub — 5,000 req/hr personal quota (read-only user profile)"
        />
        <GoogleLoginButton
          size="sm"
          compactMobileLabel
          onClick={() => signInWithGoogle(returnUrl)}
          title="Sign in with Google"
        />
      </div>
    );
  }

  const firstName = user.givenName || user.name.split(" ")[0];
  const providerLabel = provider === "github" ? "GitHub" : "Google";

  return (
    <div className={`relative inline-block text-left shrink-0 ${className}`} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setDropdownOpen((prev) => !prev)}
        aria-expanded={dropdownOpen}
        aria-haspopup="true"
        className="inline-flex items-center gap-2 px-2.5 py-1.5 min-h-[36px] rounded-xl bg-theme-surface hover:bg-theme-surface-alt border border-theme-border hover:border-theme-blue/40 transition-all cursor-pointer shadow-xs group"
      >
        <div className="relative w-6 h-6 shrink-0">
          {user.picture ? (
            <Image
              src={user.picture}
              alt={user.name}
              width={24}
              height={24}
              unoptimized
              className="w-6 h-6 rounded-full border border-theme-border object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-6 h-6 rounded-full bg-theme-blue-surface border border-theme-blue/30 text-theme-blue font-bold text-[10px] flex items-center justify-center">
              {firstName.charAt(0).toUpperCase()}
            </div>
          )}
          <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-theme-green border border-theme-surface" />
        </div>

        <span className="text-xs font-semibold text-theme-text group-hover:text-theme-blue transition-colors max-w-[90px] truncate hidden sm:inline">
          {firstName}
        </span>

        <span className="hidden md:inline text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-blue-surface text-theme-blue border border-theme-blue/30">
          {providerLabel}
        </span>

        <ChevronDown
          className={`w-3.5 h-3.5 text-theme-text-muted transition-transform duration-200 ${
            dropdownOpen ? "rotate-180 text-theme-blue" : ""
          }`}
        />
      </button>

      {dropdownOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          className="absolute right-0 mt-2 w-64 rounded-2xl bg-theme-surface border border-theme-border shadow-card z-50 p-2 space-y-1.5"
        >
          <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border flex items-center gap-3">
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
                <CheckCircle2 className="w-3 h-3 text-theme-blue shrink-0" />
              </div>
              <span className="text-[11px] text-theme-text-muted truncate block">
                {user.email || `${providerLabel} Session`}
              </span>
              <span className="inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-surface border border-theme-border text-theme-text-muted">
                {providerLabel}{hasGithubToken ? " · 5,000 req/hr" : ""}
              </span>
            </div>
          </div>

          <div className="py-1 space-y-0.5 text-xs">
            <Link
              href="/workplace"
              onClick={() => setDropdownOpen(false)}
              className="flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-theme-surface-alt text-theme-text hover:text-theme-blue transition-colors"
            >
              <div className="flex items-center gap-2">
                <FolderArchive className="w-4 h-4 text-theme-blue" />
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
              onClick={() => setDropdownOpen(false)}
              className="flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-theme-surface-alt text-theme-text hover:text-theme-blue transition-colors"
            >
              <SettingsIcon className="w-4 h-4 text-theme-text-muted" />
              <span className="font-medium">Settings</span>
            </Link>
          </div>

          <div className="border-t border-theme-border pt-1">
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                void signOut();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-theme-danger-surface text-theme-text-muted hover:text-theme-danger-text transition-colors text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
