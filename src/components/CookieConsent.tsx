"use client";

import React, { useState, useEffect } from "react";
import { ShieldCheck, Database, X, SlidersHorizontal } from "lucide-react";
import {
  COOKIE_CONSENT_OPEN_EVENT,
  getCookieConsent,
  setCookieConsent,
  type CookieConsentLevel
} from "@/lib/cookieConsent";
import { Button } from "@/components/ui/Button";

export const CookieConsent: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [optionalCacheEnabled, setOptionalCacheEnabled] = useState(true);
  const [currentLevel, setCurrentLevel] = useState<CookieConsentLevel | null>(null);

  useEffect(() => {
    const existing = getCookieConsent();
    setCurrentLevel(existing);
    if (existing) {
      setOptionalCacheEnabled(existing === "all");
    } else {
      setVisible(true);
    }

    const handleOpen = () => {
      const latest = getCookieConsent();
      setCurrentLevel(latest);
      setOptionalCacheEnabled(latest ? latest === "all" : true);
      setCustomizing(true);
      setVisible(true);
    };

    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
  }, []);

  if (!visible) return null;

  const choose = (level: CookieConsentLevel) => {
    setCookieConsent(level);
    setCurrentLevel(level);
    setOptionalCacheEnabled(level === "all");
    setCustomizing(false);
    setVisible(false);
  };

  return (
    <section
      role="region"
      aria-label="Privacy and cookie preferences"
      className="fixed bottom-20 md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:w-[372px] z-40 rounded-xl bg-theme-surface border border-theme-border shadow-lg p-4 text-theme-text"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-theme-text leading-snug">
            Privacy &amp; storage
          </h2>
          <p className="text-xs text-theme-text-muted leading-relaxed mt-1">
            Zero ad trackers or cross-site profiling. On Vercel deployments, cookieless aggregate
            metrics run via Vercel Analytics. Optional browser storage caches commit-SHA trees in
            IndexedDB.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="Dismiss cookie notice"
          className="flex items-center justify-center min-h-[36px] min-w-[36px] -mt-1 -mr-1 rounded-lg text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {customizing && (
        <div className="mt-3 pt-3 border-t border-theme-border space-y-2.5 text-xs">
          <div className="p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-theme-text inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-theme-green-text shrink-0" />
                Strictly necessary
              </span>
              <span className="text-[11px] font-medium text-theme-green-text">Always on</span>
            </div>
            <p className="text-[11.5px] text-theme-text-muted mt-1 leading-relaxed">
              Auth.js <code className="text-theme-text">HttpOnly</code> session cookie, theme
              choice, and <code className="text-theme-text">rp_cookie_consent</code>.
            </p>
          </div>

          <label className="flex items-start justify-between gap-3 p-2.5 rounded-lg bg-theme-surface-alt border border-theme-border cursor-pointer">
            <div className="min-w-0">
              <span className="font-medium text-theme-text inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-theme-blue-text shrink-0" />
                Optional IndexedDB cache
              </span>
              <span className="block text-[11.5px] text-theme-text-muted mt-1 leading-relaxed">
                Caches pinned commit trees and recent repositories locally for faster reloads.
              </span>
            </div>
            <input
              type="checkbox"
              checked={optionalCacheEnabled}
              onChange={(e) => setOptionalCacheEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 accent-theme-blue shrink-0 cursor-pointer"
            />
          </label>
        </div>
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {customizing ? (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => choose("essential")}
            >
              Essential Only
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="flex-1"
              onClick={() => choose(optionalCacheEnabled ? "all" : "essential")}
            >
              Save Preferences
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="flex-1"
              onClick={() => choose("all")}
            >
              Accept All
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => choose("essential")}
            >
              Essential Only
            </Button>
            <button
              type="button"
              onClick={() => setCustomizing(true)}
              aria-expanded={customizing}
              className="inline-flex items-center justify-center gap-1 px-2.5 min-h-[44px] sm:min-h-0 sm:h-8 rounded-lg text-xs font-medium text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Customize</span>
            </button>
          </>
        )}
      </div>

      {currentLevel && (
        <p className="mt-2 text-[11px] text-theme-text-muted">
          Current preference: {currentLevel === "all" ? "Accept All" : "Essential Only"}
        </p>
      )}
    </section>
  );
};
