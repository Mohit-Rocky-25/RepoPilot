"use client";

import React from "react";
import { Github } from "lucide-react";

const BASE_BLACK_WIDGET_CLASSES =
  "inline-flex items-center justify-center rounded-xl font-semibold text-white bg-neutral-950 hover:bg-neutral-900 active:scale-[0.985] border border-neutral-800 hover:border-neutral-700 dark:border-white/15 dark:hover:border-white/25 ring-1 ring-inset ring-white/10 shadow-sm transition-all duration-150 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue focus-visible:ring-offset-2 focus-visible:ring-offset-theme-bg disabled:opacity-50 disabled:cursor-not-allowed";

export interface OAuthWidgetButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: "sm" | "md" | "lg";
  compactMobileLabel?: boolean;
  quotaLabel?: string | null;
  quotaDesktopOnly?: boolean;
  fullWidth?: boolean;
}

export const GoogleLogoMark: React.FC<{ className?: string }> = ({
  className = "w-5 h-5"
}) => (
  <span
    aria-hidden="true"
    className={`rounded-full bg-white flex items-center justify-center shrink-0 p-[3px] shadow-xs ${className}`}
  >
    <svg className="w-full h-full" viewBox="0 0 24 24" fill="none">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        className="fill-theme-blue"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        className="fill-theme-green"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
        className="fill-theme-yellow"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
        className="fill-theme-red"
      />
    </svg>
  </span>
);

export const GitHubLoginButton: React.FC<OAuthWidgetButtonProps> = ({
  size = "md",
  compactMobileLabel = false,
  quotaLabel = "5,000 req/hr personal quota",
  quotaDesktopOnly = false,
  fullWidth = false,
  className = "",
  children,
  ...props
}) => {
  const sizeClasses = {
    sm: "px-2.5 py-1.5 min-h-[36px] text-xs gap-1.5",
    md: "px-4 py-2.5 min-h-[44px] text-xs sm:text-sm gap-2",
    lg: "px-4 py-3 min-h-[48px] text-sm gap-3"
  }[size];

  return (
    <button
      type="button"
      className={`${BASE_BLACK_WIDGET_CLASSES} ${sizeClasses} ${
        fullWidth ? "w-full justify-between" : ""
      } shrink-0 ${className}`}
      {...props}
    >
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        <Github
          aria-hidden="true"
          className={size === "sm" ? "w-3.5 h-3.5 text-white shrink-0" : "w-4 h-4 text-white shrink-0"}
        />
        {children ? (
          children
        ) : compactMobileLabel ? (
          <>
            <span className="hidden sm:inline">Sign in with GitHub</span>
            <span className="sm:hidden">GitHub</span>
          </>
        ) : (
          <span>Sign in with GitHub</span>
        )}
      </span>

      {quotaLabel && (
        <span
          className={`${
            quotaDesktopOnly ? "hidden lg:inline-flex" : "inline-flex"
          } items-center font-mono text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 shrink-0`}
        >
          {quotaLabel}
        </span>
      )}
    </button>
  );
};

export const GoogleLoginButton: React.FC<OAuthWidgetButtonProps> = ({
  size = "md",
  compactMobileLabel = false,
  fullWidth = false,
  className = "",
  children,
  ...props
}) => {
  const sizeClasses = {
    sm: "px-2.5 py-1.5 min-h-[36px] text-xs gap-1.5",
    md: "px-4 py-2.5 min-h-[44px] text-xs sm:text-sm gap-2",
    lg: "px-4 py-3 min-h-[48px] text-sm gap-2.5"
  }[size];

  return (
    <button
      type="button"
      className={`${BASE_BLACK_WIDGET_CLASSES} ${sizeClasses} ${
        fullWidth ? "w-full" : ""
      } shrink-0 ${className}`}
      {...props}
    >
      <GoogleLogoMark className={size === "sm" ? "w-4 h-4" : "w-5 h-5"} />
      {children ? (
        children
      ) : compactMobileLabel ? (
        <>
          <span className="hidden sm:inline">Sign in with Google</span>
          <span className="sm:hidden">Google</span>
        </>
      ) : (
        <span>Sign in with Google</span>
      )}
    </button>
  );
};
