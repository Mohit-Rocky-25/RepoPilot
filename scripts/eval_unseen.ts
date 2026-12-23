/**
 * Retrieval test on repositories that were never used for tuning.
 *
 * Runs the exact path the live assistant uses: download and unpack the archive
 * with the production limits, then call retrieveGroundedCodeContext.
 * Do not tune ranking against these questions; add new ones instead.
 *
 *   npm run eval:unseen
 */
import fs from "fs";
import path from "path";
import { extractTarballSafely } from "../packages/github/src/tarballExtractor";
import type { GitHubClient } from "../packages/github/src/client";
import { Bm25Index } from "../packages/search/src/bm25";
import { retrieveGroundedCodeContext } from "../src/lib/codeContextRetriever";

interface Question {
  repo: string;
  kind: "name" | "behaviour";
  question: string;
  expectedFiles: string[];
}
interface Tally {
  n: number;
  top1: number;
  top5: number;
}

const { repos, questions } = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../eval/unseen.json"), "utf8")
) as { repos: Record<string, { owner: string; repo: string; sha: string }>; questions: Question[] };

const MIN_TOP5 = 0.85;
const TEST_OR_EXAMPLE = /(^|\/)(tests?|examples?)\/|_test\.|\.test\./;
const pct = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;

async function main() {
  const tallies = new Map<string, Tally>();
  const record = (key: string, rank: number) => {
    const t = tallies.get(key) ?? { n: 0, top1: 0, top5: 0 };
    t.n++;
    if (rank === 1) t.top1++;
    if (rank >= 1 && rank <= 5) t.top5++;
    tallies.set(key, t);
  };

  for (const [id, { owner, repo, sha }] of Object.entries(repos)) {
    const res = await fetch(`https://codeload.github.com/${owner}/${repo}/legacy.tar.gz/${sha}`);
    if (!res.ok) throw new Error(`${owner}/${repo}@${sha}: HTTP ${res.status}`);
    const archive = extractTarballSafely(Buffer.from(await res.arrayBuffer()), {
      skipSymlinksAndHardlinks: true,
      skipOversizedFiles: true,
      truncateOnFileCap: true
    });
    const client = { getCachedContents: () => archive.contents } as unknown as GitHubClient;
    const baseline = new Bm25Index(archive.contents.entries());

    for (const q of questions.filter((item) => item.repo === id)) {
      const rankIn = (paths: string[]) => paths.findIndex((p) => q.expectedFiles.includes(p)) + 1;
      const result = await retrieveGroundedCodeContext({
        question: q.question,
        tree: archive.files,
        ghClient: client,
        owner,
        repo,
        sha,
        tokenBudget: 4000
      });
      const rank = rankIn(result.chunks.map((c) => c.filePath));
      record("RepoPilot, all", rank);
      record(`RepoPilot, ${q.kind}`, rank);
      record(
        "Keyword search only, all",
        rankIn(baseline.score(q.question, (p) => (TEST_OR_EXAMPLE.test(p) ? 0.25 : 1)).map((r) => r.filePath))
      );
      if (rank < 1 || rank > 5) console.log(`miss  ${owner}/${repo}  ${q.question}`);
    }
  }

  console.log();
  for (const [key, t] of tallies) {
    console.log(`${key.padEnd(28)} n=${t.n}  first ${pct(t.top1, t.n)}  top 5 ${pct(t.top5, t.n)}`);
  }
  const all = tallies.get("RepoPilot, all")!;
  if (all.top5 / all.n < MIN_TOP5) throw new Error(`Top-5 accuracy fell below ${MIN_TOP5 * 100}%`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
