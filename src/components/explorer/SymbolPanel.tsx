"use client";

import React from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import type { Place, SymbolLookup } from "@repopilot/navigation";

export type SymbolPanelState = { name: string } & (
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; result: SymbolLookup | null }
);

interface SymbolPanelProps {
  state: SymbolPanelState;
  /** The file being shown, listed first. */
  currentFile?: string;
  onOpen: (place: Place) => void;
  onClose: () => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function PlaceList({ places, currentFile, onOpen }: { places: Place[]; currentFile?: string; onOpen: (place: Place) => void }) {
  const byFile = new Map<string, Place[]>();
  for (const p of places) byFile.set(p.filePath, [...(byFile.get(p.filePath) ?? []), p]);
  const groups = Array.from(byFile).sort(([a], [b]) => Number(b === currentFile) - Number(a === currentFile));
  return (
    <ul className="space-y-2">
      {groups.map(([filePath, list]) => (
        <li key={filePath}>
          <p className="font-mono text-xs text-theme-text-muted break-all px-1">{filePath}</p>
          <ul>
            {list.map((p) => (
              <li key={`${p.line}:${p.column}`}>
                <button
                  type="button"
                  onClick={() => onOpen(p)}
                  aria-label={`${p.filePath}, line ${p.line}: ${p.text}`}
                  className="w-full min-h-[40px] md:min-h-[28px] px-1 py-1 flex items-baseline gap-2 rounded-md text-left font-mono text-xs text-theme-text hover:bg-theme-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue cursor-pointer"
                >
                  <span className="w-9 shrink-0 text-right tabular-nums text-theme-text-muted">{p.line}</span>
                  <span className="truncate">{p.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold text-theme-text">{title}</h3>
      {note && <p className="text-xs text-theme-text-muted leading-relaxed">{note}</p>}
      {children}
    </section>
  );
}

function Result({ result, ...list }: { result: SymbolLookup } & Pick<SymbolPanelProps, "currentFile" | "onOpen">) {
  const { name, scope, from, importedAt, certain, definitions, uses, possibleUses, partial } = result;
  if (scope === "external" && definitions.length === 0) {
    return (
      <>
        <p className="text-xs text-theme-text-muted leading-relaxed">
          {from
            ? `Comes from ${from}, which is outside this repository.`
            : "Not defined in this repository. It is part of the language, or of code this repository depends on."}
        </p>
        {importedAt && (
          <Section title="Imported in">
            <PlaceList places={[importedAt]} {...list} />
          </Section>
        )}
        {uses.length > 0 && (
          <Section title={`Used in ${plural(uses.length, "place")} in this file`}>
            <PlaceList places={uses} {...list} />
          </Section>
        )}
      </>
    );
  }
  return (
    <>
      {certain ? (
        <Section title="Defined in">
          <PlaceList places={definitions} {...list} />
        </Section>
      ) : (
        <Section
          title={`${plural(definitions.length, "possible definition")}`}
          note={`The code doesn't say which ${name} this is. These have the same name.`}
        >
          <PlaceList places={definitions} {...list} />
        </Section>
      )}
      {uses.length > 0 && (
        <Section title={`Used in ${plural(uses.length, "place")}`}>
          <PlaceList places={uses} {...list} />
        </Section>
      )}
      {certain && uses.length === 0 && possibleUses.length === 0 && (
        <p className="text-xs text-theme-text-muted">No other uses found.</p>
      )}
      {possibleUses.length > 0 && (
        <Section
          title={`${plural(possibleUses.length, "possible use")}`}
          note={certain ? `Same name, but the code doesn't say if it is this ${name}.` : undefined}
        >
          <PlaceList places={possibleUses} {...list} />
        </Section>
      )}
      {partial && <p className="text-xs text-theme-text-muted">This name is very common, so the list is not complete.</p>}
    </>
  );
}

/** Where a name is defined and used. Stays open while its places are visited. */
export function SymbolPanel({ state, currentFile, onOpen, onClose }: SymbolPanelProps) {
  return (
    <section
      aria-labelledby="symbol-panel-name"
      className="fixed inset-x-2 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 max-h-[45dvh] shadow-lg md:static md:max-h-[45%] md:shadow-sm xl:max-h-none xl:h-full xl:w-72 min-[1400px]:w-96 flex flex-col min-h-0 shrink-0 border border-theme-border rounded-lg bg-theme-surface"
    >
      <div className="flex items-center justify-between gap-2 pl-3 pr-1 py-1 border-b border-theme-border shrink-0">
        <h2 id="symbol-panel-name" className="font-mono text-sm font-semibold text-theme-text truncate">
          {state.name}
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
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4" aria-live="polite" aria-busy={state.status === "loading"}>
        {state.status === "loading" && (
          <p className="flex items-center gap-2 text-xs text-theme-text-muted">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Looking through the repository…
          </p>
        )}
        {state.status === "error" && (
          <p role="alert" className="flex items-start gap-2 text-xs text-theme-danger-text">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            {state.message}
          </p>
        )}
        {state.status === "done" &&
          (state.result ? (
            <Result result={state.result} currentFile={currentFile} onOpen={onOpen} />
          ) : (
            <p className="text-xs text-theme-text-muted leading-relaxed">
              Nothing found for this word. Words inside comments and text aren&apos;t looked up.
            </p>
          ))}
      </div>
    </section>
  );
}
