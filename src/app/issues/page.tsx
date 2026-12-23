"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { clientFetch } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { githubLineUrl, guideToMarkdown, type GuideResponse } from "@/lib/issueGuideMarkdown";
import { parseIssueUrl } from "@/lib/issueUrl";

const EXAMPLES = [
  ["psf/requests", 7661],
  ["expressjs/express", 7350],
  ["gin-gonic/gin", 4993]
].map(([repo, number]) => `${repo}#${number}`);

/** Measured on 349 fixed issues; see "Issue guide" in the README. */
const CONFIDENCE = {
  high: "One file stands out. We tested this on 349 issues that are already fixed: lists like this one held the right file 94% of the time, and it was first 78% of the time.",
  medium:
    "Several files fit. We tested this on 349 issues that are already fixed: lists like this one held the right file 74% of the time, so be ready to look further."
} as const;

function IssueGuidePage() {
  const router = useRouter();
  const linked = useSearchParams().get("issue") ?? "";
  const [value, setValue] = useState(linked);
  const [result, setResult] = useState<GuideResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (input: string) => {
    request.current?.abort();
    const target = parseIssueUrl(input);
    setResult(null);
    if (!target) {
      setLoading(false);
      setError("That isn't a link to a GitHub issue. It should look like github.com/owner/repo/issues/123.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setLoading(true);
    try {
      const res = await clientFetch("/api/issues/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (res.ok) setResult(data);
      else setError(data.error ?? "The issue could not be read. Try again in a minute.");
    } catch {
      if (!controller.signal.aborted) setError("The request did not finish. Check your connection and try again.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!linked) return;
    setValue(linked);
    void load(linked);
    return () => request.current?.abort();
  }, [linked, load]);

  const open = (input: string) => {
    const target = parseIssueUrl(input);
    const short = target ? `${target.owner}/${target.repo}#${target.number}` : null;
    if (short && short !== linked) router.push(`/issues?issue=${encodeURIComponent(short)}`);
    else void load(input);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-theme-text">Start an issue</h1>
        <p className="text-sm text-theme-text-muted max-w-2xl leading-relaxed">
          Paste a GitHub issue. You get the files it is most likely about, the lines to look at, and why each one was
          picked. No AI is used, so nothing here is made up.
        </p>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          open(value);
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <Input
          aria-label="Link to a GitHub issue"
          placeholder="https://github.com/owner/repo/issues/123"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit" variant="primary" size="md" isLoading={loading} className="shrink-0">
          Find the files
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-sm text-theme-danger-text">
          {error}
        </p>
      )}

      {loading && (
        <p role="status" className="flex items-center gap-2 text-sm text-theme-text-muted">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Reading the issue and the whole repository. The first time takes up to 20 seconds.
        </p>
      )}

      {!result && !loading && (
        <p className="text-sm text-theme-text-muted">
          Try one:{" "}
          {EXAMPLES.map((example, i) => (
            <React.Fragment key={example}>
              {i > 0 && ", "}
              <button
                type="button"
                onClick={() => open(example)}
                className="font-mono text-theme-blue-text hover:underline cursor-pointer min-h-[28px]"
              >
                {example}
              </button>
            </React.Fragment>
          ))}
        </p>
      )}

      {result && (
        <Result
          result={result}
          copied={copied}
          onCopy={() =>
            void copyTextToClipboard(guideToMarkdown(result)).then((ok) => {
              if (!ok) return;
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            })
          }
        />
      )}
    </div>
  );
}

function Result({ result, copied, onCopy }: { result: GuideResponse; copied: boolean; onCopy: () => void }) {
  const { owner, repo, sha, issue, guide } = result;
  const explore = (file: string, line?: number) => {
    const params = new URLSearchParams({ owner, repo, sha, file });
    if (line) params.set("line", String(line));
    return `/explore?${params}`;
  };
  const warnings = [
    issue.state === "closed" && "This issue is closed.",
    issue.assignees.length > 0 && `${issue.assignees.join(", ")} is already assigned.`
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <section className="space-y-2 border-t border-theme-border pt-6">
        <p className="text-xs font-mono text-theme-text-muted">
          {owner}/{repo} #{issue.number}
        </p>
        <h2 className="text-lg font-semibold text-theme-text">
          <a href={issue.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
            {issue.title}
            <ExternalLink className="inline w-3.5 h-3.5 ml-1.5 text-theme-text-muted" aria-label="opens GitHub" />
          </a>
        </h2>
        {(warnings.length > 0 || (issue.openPullRequests?.length ?? 0) > 0) && (
          <div className="rounded-lg border border-theme-warning/30 bg-theme-warning-surface text-theme-warning-text text-sm p-3 space-y-1">
            {warnings.map((w) => (
              <p key={String(w)}>{w}</p>
            ))}
            {issue.openPullRequests?.map((pr) => (
              <p key={pr.number}>
                There is already an open pull request:{" "}
                <a href={pr.url} target="_blank" rel="noopener noreferrer" className="underline">
                  #{pr.number} {pr.title}
                </a>
              </p>
            ))}
          </div>
        )}
      </section>

      {guide.confidence === "none" ? (
        <Card className="p-5 space-y-2">
          <h2 className="text-base font-semibold text-theme-text">Not enough to go on</h2>
          <p className="text-sm text-theme-text-muted leading-relaxed">
            The issue doesn&apos;t name any code, file, error or message that appears in this repository. Ask the reporter
            for the full error or the function they called, or{" "}
            <Link href={`/explore?owner=${owner}&repo=${repo}`} className="text-theme-blue-text hover:underline">
              read the code
            </Link>{" "}
            yourself.
          </p>
        </Card>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-theme-text">Where to look</h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={onCopy}
                icon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              >
                {copied ? "Copied" : "Copy as Markdown"}
              </Button>
            </div>
            <p className="text-sm text-theme-text-muted">{CONFIDENCE[guide.confidence]}</p>

            <ol className="space-y-3">
              {guide.files.map((file, i) => (
                <li key={file.filePath}>
                  <Card className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="text-sm font-semibold text-theme-text-muted tabular-nums" aria-hidden="true">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <Link
                          href={explore(file.filePath, file.focusLine ?? file.startLine)}
                          className="block font-mono text-sm font-medium text-theme-blue-text hover:underline break-all"
                        >
                          {file.filePath}
                        </Link>
                        <p className="text-xs text-theme-text-muted">
                          {file.symbolName && <span className="font-mono">{file.symbolName}, </span>}
                          {file.focusLine ? `line ${file.focusLine}` : `lines ${file.startLine} to ${file.endLine}`} ·{" "}
                          <a
                            href={githubLineUrl(result, file)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline"
                          >
                            GitHub
                          </a>
                        </p>
                        <ul className="text-sm text-theme-text">
                          {file.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <details>
                      <summary className="text-xs text-theme-blue-text cursor-pointer min-h-[28px] w-fit">Show the code</summary>
                      <pre className="mt-2 p-3 rounded-lg border border-theme-border bg-theme-surface-alt overflow-x-auto text-xs font-mono text-theme-text leading-relaxed">
                        {file.snippet}
                      </pre>
                    </details>
                  </Card>
                </li>
              ))}
            </ol>
          </section>

          {guide.files.length > 1 && (
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-theme-text">Read them in this order</h2>
              <p className="text-sm text-theme-text-muted">Each file comes after the ones it imports.</p>
              <ol className="list-decimal pl-5 text-sm font-mono text-theme-text space-y-1">
                {guide.readingOrder.map((path) => (
                  <li key={path} className="break-all">
                    {path}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {guide.tests.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-base font-semibold text-theme-text">Tests that cover these files</h2>
              <ul className="text-sm space-y-1">
                {guide.tests.map((path) => (
                  <li key={path}>
                    <Link href={explore(path)} className="font-mono text-theme-blue-text hover:underline break-all">
                      {path}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {result.partial && (
        <p className="text-xs text-theme-text-muted">
          This repository has more files than RepoPilot reads. Source files were read first, so some tests and docs are
          missing.
        </p>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <IssueGuidePage />
    </Suspense>
  );
}
