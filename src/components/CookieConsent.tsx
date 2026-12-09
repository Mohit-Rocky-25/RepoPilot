"use client";

import React, { useState, useEffect, useRef } from "react";
import { ShieldCheck, Cookie, Database, Lock, X, Check, AlertCircle } from "lucide-react";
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
  const [gateNotice, setGateNotice] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const existing = getCookieConsent();
    setCurrentLevel(existing);
    if (!existing) {
      setVisible(true);
    }

    const handleOpen = () => {
      setCurrentLevel(getCookieConsent());
      setGateNotice(false);
      setVisible(true);
    };

    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (visible) {
      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }
    } else if (dialog.open && typeof dialog.close === "function") {
      dialog.close();
    }
  }, [visible]);

  const choose = (level: CookieConsentLevel) => {
    setCookieConsent(level);
    setCurrentLevel(level);
    setGateNotice(false);
    setVisible(false);
  };

  const handleCancel = (e: React.SyntheticEvent<HTMLDialogElement>) => {
    if (!currentLevel) {
      e.preventDefault();
      setGateNotice(true);
      return;
    }
    setVisible(false);
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target !== dialogRef.current) return;
    if (!currentLevel) {
      setGateNotice(true);
      return;
    }
    setVisible(false);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-description"
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      {...(!currentLevel ? ({ closedby: "none" } as Record<string, string>) : {})}
      className="rp-consent-dialog w-[min(32rem,calc(100vw-2rem))] focus:outline-none"
    >
      <div className="rounded-2xl bg-theme-surface border border-theme-border shadow-card overflow-hidden">
        <div className="px-6 pt-6 pb-4 border-b border-theme-border bg-theme-surface-alt/50">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue shrink-0 mt-0.5">
                <Cookie className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-theme-blue-surface text-theme-blue border border-theme-blue/25">
                    <Lock className="w-3 h-3" />
                    {currentLevel
                      ? `Active: ${currentLevel === "all" ? "Accept All" : "Essential Only"}`
                      : "Consent Required to Proceed"}
                  </span>
                </div>
                <h2
                  id="cookie-consent-title"
                  className="text-base sm:text-lg font-bold text-theme-text leading-snug tracking-tight"
                >
                  Privacy &amp; Browser Storage Settings
                </h2>
              </div>
            </div>

            {currentLevel && (
              <button
                type="button"
                onClick={() => setVisible(false)}
                aria-label="Close cookie preferences"
                className="text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt p-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <p
            id="cookie-consent-description"
            className="mt-2.5 text-xs sm:text-[13px] text-theme-text-muted leading-relaxed"
          >
            RepoPilot uses <span className="font-semibold text-theme-text">zero ad trackers</span>{" "}
            or third-party analytics. Before using the workspace or launching repositories, confirm
            your local storage preference below.
          </p>
        </div>

        <div className="p-6 space-y-3 max-h-[60dvh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="font-semibold text-xs sm:text-sm text-theme-text flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-theme-green shrink-0" />
                <span>Strictly Necessary Cookies</span>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-theme-green-surface text-theme-green-text">
                Always Active
              </span>
            </div>
            <p className="text-xs text-theme-text-muted leading-relaxed">
              Encrypted Auth.js v5 <code className="text-theme-text">HttpOnly</code> JWT sign-in
              session, Light/Dark theme selection, and saving this preference cookie (
              <code className="text-theme-text">rp_cookie_consent</code>).
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="font-semibold text-xs sm:text-sm text-theme-text flex items-center gap-2">
                <Database className="w-4 h-4 text-theme-blue shrink-0" />
                <span>Optional Performance Cache</span>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-theme-blue-surface text-theme-blue">
                Accept All
              </span>
            </div>
            <p className="text-xs text-theme-text-muted leading-relaxed">
              Enables local IndexedDB commit-SHA repository caching and recent repo history in your
              browser so repeated explorations load instantly without extra API calls.
            </p>
          </div>

          {!currentLevel && (
            <div
              role="status"
              aria-live="polite"
              className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs border transition-colors ${
                gateNotice
                  ? "bg-theme-warning-surface text-theme-warning-text border-theme-yellow/40 font-medium"
                  : "bg-theme-surface-alt/60 text-theme-text-muted border-theme-border"
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {gateNotice
                  ? "Please select Accept All & Continue or Essential Only below before interacting with RepoPilot."
                  : "Access to RepoPilot actions unlocks immediately once you confirm one of the two options below."}
              </span>
            </div>
          )}
        </div>

        <div className="px-6 pb-6 pt-3 border-t border-theme-border bg-theme-surface space-y-3">
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="flex-1"
              onClick={() => choose("essential")}
            >
              Essential Only
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              className="flex-1 gap-1.5 font-semibold"
              onClick={() => choose("all")}
            >
              <Check className="w-4 h-4" />
              Accept All &amp; Continue
            </Button>
          </div>

          <p className="text-[11px] text-center text-theme-text-muted">
            You can update or revoke optional storage anytime via{" "}
            <span className="font-medium text-theme-text">Cookie Settings</span> in the footer or
            workspace sidebar.
          </p>
        </div>
      </div>
    </dialog>
  );
};
