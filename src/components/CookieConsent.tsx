"use client";

import React, { useState, useEffect } from "react";
import { ShieldCheck, Cookie, X } from "lucide-react";
import {
  COOKIE_CONSENT_OPEN_EVENT,
  getCookieConsent,
  setCookieConsent,
  type CookieConsentLevel
} from "@/lib/cookieConsent";
import { Button } from "@/components/ui/Button";

export const CookieConsent: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [currentLevel, setCurrentLevel] = useState<CookieConsentLevel | null>(null);

  useEffect(() => {
    const existing = getCookieConsent();
    setCurrentLevel(existing);
    if (!existing) {
      setVisible(true);
    }

    const handleOpen = () => {
      setCurrentLevel(getCookieConsent());
      setVisible(true);
    };

    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
  }, []);

  if (!visible) return null;

  const choose = (level: CookieConsentLevel) => {
    setCookieConsent(level);
    setCurrentLevel(level);
    setVisible(false);
  };

  return (
    <aside
      role="dialog"
      aria-label="Cookie & Local Storage Preferences"
      className="fixed bottom-4 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] rounded-2xl bg-theme-surface border border-theme-border shadow-card p-5 space-y-3.5 animate-in fade-in slide-in-from-bottom-3 duration-200"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue shrink-0">
            <Cookie className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-theme-text leading-tight">
              Cookie &amp; Storage Preferences
            </h2>
            {currentLevel && (
              <span className="text-[11px] font-medium text-theme-text-muted">
                Current: {currentLevel === "all" ? "Accept All" : "Essential Only"}
              </span>
            )}
          </div>
        </div>
        {currentLevel && (
          <button
            type="button"
            onClick={() => setVisible(false)}
            aria-label="Close cookie preferences"
            className="text-theme-text-muted hover:text-theme-text p-1 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="space-y-2 text-xs text-theme-text-muted leading-relaxed">
        <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border">
          <div className="font-semibold text-theme-text flex items-center gap-1.5 mb-0.5">
            <ShieldCheck className="w-3.5 h-3.5 text-theme-green" />
            <span>Essential Cookies (Always Active)</span>
          </div>
          <p>Encrypted JWT login session, theme preference, and consent choice.</p>
        </div>

        <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border">
          <div className="font-semibold text-theme-text mb-0.5">
            Optional Storage (Accept All)
          </div>
          <p>Local IndexedDB commit-SHA cache and recent repository history.</p>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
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
      </div>
    </aside>
  );
};
