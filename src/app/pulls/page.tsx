"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { clientFetch } from "@/lib/api";
import type { PullInfo } from "@/lib/githubPull";
import { parseIssueUrl, parsePullUrl, shortReference } from "@/lib/issueUrl";
import type { PullReport } from "@/lib/pullRequestReader";

interface PullResponse {
  owner: string;
  repo: string;
  pull: PullInfo;
  report: PullReport;
  partial: boolean;
}

const EXAMPLES = [
  ["pallets/flask", 5637],
  ["honojs/hono", 4000],
  ["gin-gonic/gin", 4227]
].map(([repo, number]) => `${repo}#${number}`);

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
/** A link, or the short `owner/repo#12` form. */
const readTarget = (input: string) => parsePullUrl(input) ?? (input.includes("/issues/") ? null : parseIssueUrl(input));

function PullRequestPage() {
  const router = useRouter();
  const linked = useSearchParams().get("pull") ?? "";
  const [value, setValue] = useState(linked);
  const [result, setResult] = useState<PullResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (input: string) => {
    request.current?.abort();
    const target = readTarget(input);
    setResult(null);
    if (!target) {
      setLoading(false);
      setError("That isn't a link to a GitHub pull request. It should look like github.com/owner/repo/pull/123.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setLoading(true);
    try {
      const res = await clientFetch("/api/pulls/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (res.ok) setResult(data);
      else setError(data.error ?? "The pull request could not be read. Try again in a minute.");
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
    const target = readTarget(input);
    const short = target ? shortReference(target) : null;
    if (short && short !== linked) router.push(`/pulls?pull=${encodeURIComponent(short)}`);
    else void load(input);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-theme-text">Read a pull request</h1>
        <p className="text-sm text-theme-text-muted max-w-2xl leading-relaxed">
          Paste a GitHub pull request. You see what each changed file affects, which changes have no test alongside them,
          and which tests to run. No AI is used.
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
          aria-label="Link to a GitHub pull request"
          placeholder="https://github.com/owner/repo/pull/123"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit" variant="primary" size="md" isLoading={loading} className="shrink-0">
          Read it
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
          Reading the changes and the whole repository. The first time takes up to 20 seconds.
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
      {result && <Report result={result} />}
    </div>
  );
}

function Report({ result: { owner, repo, pull, report, partial } }: { result: PullResponse }) {
  const explore = (file: string) => `/explore?${new URLSearchParams({ owner, repo, sha: pull.baseSha, file })}`;
  const untested = report.files.filter((f) => !f.testChanged && f.status !== "removed");
  const fileLink = "font-mono text-sm text-theme-blue-text hover:underline break-all";

  return (
    <div className="space-y-6">
      <section className="space-y-2 border-t border-theme-border pt-6">
        <p className="text-xs font-mono text-theme-text-muted">
          {owner}/{repo} #{pull.number} · {pull.state} · by {pull.author}
        </p>
        <h2 className="text-lg font-semibold text-theme-text">
          <a href={pull.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
            {pull.title}
            <ExternalLink className="inline w-3.5 h-3.5 ml-1.5 text-theme-text-muted" aria-label="opens GitHub" />
          </a>
        </h2>
        <p className="text-sm text-theme-text-muted">
          {plural(pull.changedFiles, "file")} changed, {plural(pull.additions, "line")} added, {plural(pull.deletions, "line")}{" "}
          removed. {plural(report.files.length, "source file")}, {plural(report.testsInPull.length, "test file")}
          {report.files.length > 0 &&
            (untested.length > 0
              ? `. ${untested.length} of the source files changed without one of their likeliest tests.`
              : ". Every source file changed together with one of its likeliest tests.")}
        </p>
      </section>

      {report.files.length === 0 ? (
        <Card className="p-5">
          <p className="text-sm text-theme-text-muted">
            No source code changes here, only tests, docs or settings.
          </p>
        </Card>
      ) : (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-theme-text">What it changes</h2>
          <p className="text-sm text-theme-text-muted">The files that most other code depends on come first. Read those with the most care.</p>
          <ul className="space-y-3">
            {report.files.map((f) => (
              <li key={f.filePath}>
                <Card className="p-4 space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    {f.status === "added" ? (
                      <a href={`${pull.url}/files`} target="_blank" rel="noopener noreferrer" className={fileLink}>
                        {f.filePath}
                      </a>
                    ) : (
                      <Link href={explore(f.filePath)} className={fileLink}>
                        {f.filePath}
                      </Link>
                    )}
                    <span className="text-xs font-mono tabular-nums text-theme-text-muted">
                      {f.status !== "modified" && `${f.status}, `}+{f.additions} −{f.deletions}
                    </span>
                  </div>
                  {f.changed.length > 0 && (
                    <p className="text-sm text-theme-text">
                      Changes <span className="font-mono text-xs">{f.changed.slice(0, 6).join(", ")}</span>
                      {f.changed.length > 6 && ` and ${f.changed.length - 6} more`}
                    </p>
                  )}
                  {f.usedBy.length > 0 ? (
                    <details>
                      <summary className="text-sm text-theme-text cursor-pointer w-fit min-h-[28px]">
                        Used by {plural(f.usedBy.length, "other file")}
                      </summary>
                      <ul className="mt-1 pl-4 space-y-1">
                        {f.usedBy.map((path) => (
                          <li key={path}>
                            <Link href={explore(path)} className="font-mono text-xs text-theme-blue-text hover:underline break-all">
                              {path}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p className="text-sm text-theme-text-muted">
                      {f.status === "added" ? "New file" : "No other source file uses it directly"}
                    </p>
                  )}
                  {!f.testChanged && f.status !== "removed" && (
                    <p className="text-sm text-theme-warning-text">
                      {f.tests[0] ? (
                        <>
                          Its likeliest test did not change: <span className="font-mono text-xs break-all">{f.tests[0]}</span>
                        </>
                      ) : (
                        "No test for it was found"
                      )}
                    </p>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      {report.tests.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-theme-text">Tests to run first</h2>
          <p className="text-sm text-theme-text-muted">
            Best first. On 270 past changes from nine projects, a test that changed with the code was in the first five
            82% of the time. Run the whole suite before merging.
          </p>
          <ol className="text-sm space-y-1.5">
            {report.tests.map((t) => (
              <li key={t.filePath}>
                <Link href={explore(t.filePath)} className="font-mono text-theme-blue-text hover:underline break-all">
                  {t.filePath}
                </Link>
                <span className="block text-xs text-theme-text-muted">{t.reasons.join(". ")}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {report.otherFiles.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-theme-text">Also changed</h2>
          <ul className="text-xs font-mono text-theme-text-muted space-y-1">
            {report.otherFiles.slice(0, 20).map((path) => (
              <li key={path} className="break-all">
                {path}
              </li>
            ))}
            {report.otherFiles.length > 20 && <li>and {report.otherFiles.length - 20} more</li>}
          </ul>
        </section>
      )}

      {partial && (
        <p className="text-xs text-theme-text-muted">
          This repository or pull request has more files than RepoPilot reads, so some uses and tests can be missing.
        </p>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <PullRequestPage />
    </Suspense>
  );
}
