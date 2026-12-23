"use client";

import React from "react";
import type { Place, SymbolLookup } from "@repopilot/navigation";
import { PanelSection as Section, SidePanel } from "@/components/explorer/SidePanel";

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
    <SidePanel
      title={state.name}
      code
      loading={state.status === "loading" ? "Looking through the repository…" : undefined}
      error={state.status === "error" ? state.message : undefined}
      onClose={onClose}
    >
      {state.status === "done" &&
        (state.result ? (
          <Result result={state.result} currentFile={currentFile} onOpen={onOpen} />
        ) : (
          <p className="text-xs text-theme-text-muted leading-relaxed">
            Nothing found for this word. Words inside comments and text aren&apos;t looked up.
          </p>
        ))}
    </SidePanel>
  );
}
