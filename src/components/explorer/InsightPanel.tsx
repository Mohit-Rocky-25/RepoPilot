"use client";

import React, { useState } from "react";
import { PanelSection, SidePanel } from "@/components/explorer/SidePanel";
import type { FileImpact } from "@/lib/changeImpact";
import type { ReadingPath } from "@/lib/readingPath";

export type InsightPanelState = { kind: "impact" | "path"; file?: string } & (
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; impact?: FileImpact; path?: ReadingPath }
);

interface InsightPanelProps {
  state: InsightPanelState;
  currentFile?: string;
  onOpen: (filePath: string) => void;
  onClose: () => void;
}

const SHOWN = 8;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function FileList({
  files,
  currentFile,
  onOpen
}: {
  files: { filePath: string; note?: string }[];
  currentFile?: string;
  onOpen: (filePath: string) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul>
        {(all ? files : files.slice(0, SHOWN)).map(({ filePath, note }) => (
          <li key={filePath}>
            <button
              type="button"
              onClick={() => onOpen(filePath)}
              aria-current={filePath === currentFile ? "true" : undefined}
              className={`w-full min-h-[40px] md:min-h-[28px] px-1.5 py-1 rounded-md text-left cursor-pointer hover:bg-theme-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue ${
                filePath === currentFile ? "bg-theme-surface-alt" : ""
              }`}
            >
              <span className="block font-mono text-xs text-theme-text break-all">{filePath}</span>
              {note && <span className="block text-xs text-theme-text-muted">{note}</span>}
            </button>
          </li>
        ))}
      </ul>
      {files.length > SHOWN && !all && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="px-1.5 min-h-[40px] md:min-h-[28px] text-xs text-theme-blue-text hover:underline cursor-pointer"
        >
          Show {files.length - SHOWN} more
        </button>
      )}
    </>
  );
}

function Impact({ impact, ...list }: { impact: FileImpact } & Pick<InsightPanelProps, "currentFile" | "onOpen">) {
  const { direct, passedOnBy, indirect, tests } = impact;
  if (direct.length + passedOnBy.length + tests.length === 0) {
    return (
      <p className="text-xs text-theme-text-muted leading-relaxed">
        Nothing in this repository uses this file, as far as its imports show. It may be started directly, or loaded by name.
      </p>
    );
  }
  return (
    <>
      <PanelSection title={direct.length > 0 ? `Used by ${plural(direct.length, "file")}` : "No other source file uses it directly"}>
        {direct.length > 0 && (
          <FileList files={direct.map((d) => ({ filePath: d.filePath, note: d.names.slice(0, 4).join(", ") || undefined }))} {...list} />
        )}
      </PanelSection>
      {tests.length > 0 && (
        <PanelSection title="Tests to run first" note="The likeliest ones, best first. Run the whole suite before you open a pull request.">
          <FileList files={tests.map((t) => ({ filePath: t.filePath, note: t.reasons.join(". ") }))} {...list} />
        </PanelSection>
      )}
      {passedOnBy.length > 0 && (
        <PanelSection title="Offered to others by">
          <FileList files={passedOnBy.map((filePath) => ({ filePath }))} {...list} />
        </PanelSection>
      )}
      {indirect.length > 0 && (
        <PanelSection title={`Reached through those: ${plural(indirect.length, "file")}`}>
          <FileList files={indirect.map((filePath) => ({ filePath }))} {...list} />
        </PanelSection>
      )}
    </>
  );
}

function Path({ path, currentFile, onOpen }: { path: ReadingPath } & Pick<InsightPanelProps, "currentFile" | "onOpen">) {
  if (path.steps.length === 0) {
    return (
      <p className="text-xs text-theme-text-muted leading-relaxed">
        No path to suggest. This works for JavaScript, TypeScript, Python, Go and Rust projects whose files use each other.
      </p>
    );
  }
  return (
    <>
      <p className="text-xs text-theme-text-muted leading-relaxed">
        {path.steps.length} files that explain most of the project, picked by how much other code builds on them.
      </p>
      <ol className="space-y-1">
        {path.steps.map((step, i) => (
          <li key={step.filePath}>
            <button
              type="button"
              onClick={() => onOpen(step.filePath)}
              aria-current={step.filePath === currentFile ? "step" : undefined}
              className={`w-full flex items-start gap-2 px-1.5 py-1.5 rounded-md text-left cursor-pointer hover:bg-theme-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-blue ${
                step.filePath === currentFile ? "bg-theme-surface-alt" : ""
              }`}
            >
              <span className="w-4 shrink-0 text-xs font-semibold tabular-nums text-theme-text-muted">{i + 1}</span>
              <span className="min-w-0">
                <span className="block font-mono text-xs text-theme-text break-all">{step.filePath}</span>
                <span className="block text-xs text-theme-text-muted">
                  {step.reason} · {step.lines.toLocaleString("en-US")} lines
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

export function InsightPanel({ state, currentFile, onOpen, onClose }: InsightPanelProps) {
  return (
    <SidePanel
      title={state.kind === "path" ? "Where to start reading" : `If you change ${state.file?.split("/").pop()}`}
      loading={state.status === "loading" ? "Reading how the files use each other…" : undefined}
      error={state.status === "error" ? state.message : undefined}
      onClose={onClose}
    >
      {state.status === "done" && state.impact && <Impact impact={state.impact} currentFile={currentFile} onOpen={onOpen} />}
      {state.status === "done" && state.path && <Path path={state.path} currentFile={currentFile} onOpen={onOpen} />}
    </SidePanel>
  );
}
