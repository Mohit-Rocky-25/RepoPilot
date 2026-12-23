/**
 * "Tests to run first" test: past commits that changed one to three source files together with
 * one to three existing tests, each read as it was before the commit. A list is right when it
 * holds a test that the commit changed. None of these projects was used while setting the weights.
 *
 *   npm run eval:impact            all 229 commits from nine projects
 *   npm run eval:impact -- quick   15 commits from five small projects; CI runs this one
 */
import fs from "fs";
import path from "path";
import { extractTarballSafely } from "../packages/github/src/tarballExtractor";
import { fileImpact, isTestFile, type Change } from "../src/lib/changeImpact";

interface Commit {
  repo: string;
  commit: string;
  before: string;
  source: Change[];
  tests: string[];
}

const QUICK = ["pmndrs/zustand", "koajs/koa", "psf/requests", "spf13/cobra", "labstack/echo"];
const QUICK_PER_PROJECT = 3;
const QUICK_MIN = 0.8;

async function readBefore({ repo, before }: Commit): Promise<Map<string, string>> {
  const url = `https://codeload.github.com/${repo}/legacy.tar.gz/${before}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return extractTarballSafely(Buffer.from(await res.arrayBuffer()), {
    skipSymlinksAndHardlinks: true,
    skipOversizedFiles: true,
    truncateOnFileCap: true
  }).contents;
}

/** What people do by hand: look for a test with the file's name in it. */
function byName(contents: Map<string, string>, source: Change[]): string[] {
  const names = source.map((s) => path.basename(s.filePath).replace(/\.\w+$/, "").toLowerCase());
  return Array.from(contents.keys()).filter((p) => isTestFile(p) && names.some((n) => path.basename(p).toLowerCase().includes(n)));
}

async function main() {
  const quick = process.argv.includes("quick");
  const all: Commit[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../eval/impact.json"), "utf8"));
  const seen = new Map<string, number>();
  const commits = all.filter((c) => {
    if (!quick) return true;
    const n = seen.get(c.repo) ?? 0;
    seen.set(c.repo, n + 1);
    return QUICK.includes(c.repo) && n < QUICK_PER_PROJECT;
  });

  const totals = new Map<string, { n: number; first: number; five: number; nameFirst: number; nameFive: number }>();
  for (const commit of commits) {
    const contents = await readBefore(commit);
    const listed = (await fileImpact(contents, commit.source)).tests.map((t) => t.filePath);
    const named = byName(contents, commit.source);
    const hit = (list: string[], k: number) => Number(commit.tests.some((t) => list.slice(0, k).includes(t)));
    for (const key of [commit.repo, "Total"]) {
      const t = totals.get(key) ?? { n: 0, first: 0, five: 0, nameFirst: 0, nameFive: 0 };
      totals.set(key, {
        n: t.n + 1,
        first: t.first + hit(listed, 1),
        five: t.five + hit(listed, 5),
        nameFirst: t.nameFirst + hit(named, 1),
        nameFive: t.nameFive + hit(named, 5)
      });
    }
  }
  const total = totals.get("Total")!;
  totals.delete("Total");
  for (const [repo, t] of [...totals, ["Total", total] as const]) {
    const pct = (x: number) => `${Math.round((100 * x) / t.n)}%`.padEnd(5);
    console.log(`${repo.padEnd(18)} n=${String(t.n).padEnd(4)} first ${pct(t.first)} top 5 ${pct(t.five)} | by file name: first ${pct(t.nameFirst)} top 5 ${pct(t.nameFive)}`);
  }
  if (quick && total.five / total.n < QUICK_MIN) throw new Error(`The right test was in the first five less than ${QUICK_MIN * 100}% of the time`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
