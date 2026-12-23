"use client";

import React, { useId } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";

export function PanelSection({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold text-theme-text">{title}</h3>
      {note && <p className="text-xs text-theme-text-muted leading-relaxed">{note}</p>}
      {children}
    </section>
  );
}

interface SidePanelProps {
  title: string;
  /** The title is a name from the code. */
  code?: boolean;
  loading?: string;
  error?: string;
  onClose: () => void;
  children?: React.ReactNode;
}

/** Sits beside the code, below it on narrow screens, and over the lower half on phones. */
export function SidePanel({ title, code, loading, error, onClose, children }: SidePanelProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="fixed inset-x-2 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 max-h-[45dvh] shadow-lg md:static md:max-h-[45%] md:shadow-sm xl:max-h-none xl:h-full xl:w-72 min-[1400px]:w-96 flex flex-col min-h-0 shrink-0 border border-theme-border rounded-lg bg-theme-surface"
    >
      <div className="flex items-center justify-between gap-2 pl-3 pr-1 py-1 border-b border-theme-border shrink-0">
        <h2 id={id} className={`text-sm font-semibold text-theme-text truncate ${code ? "font-mono" : ""}`}>
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex items-center justify-center w-10 h-10 md:w-8 md:h-8 rounded-md text-theme-text-muted hover:text-theme-text hover:bg-theme-surface-alt cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4" aria-live="polite" aria-busy={Boolean(loading)}>
        {loading && (
          <p className="flex items-center gap-2 text-xs text-theme-text-muted">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {loading}
          </p>
        )}
        {error && (
          <p role="alert" className="flex items-start gap-2 text-xs text-theme-danger-text">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            {error}
          </p>
        )}
        {children}
      </div>
    </section>
  );
}
