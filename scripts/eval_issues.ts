/**
 * Issue guide test: 300 real bug reports from SWE-bench Lite, each with the commit it was
 * reported against and the file the merged fix changed. A guide counts as right when that
 * file is among the five it suggests.
 *
 *   npm run eval:issues            the 237 reports that were never used for tuning
 *   npm run eval:issues -- tuning  the 63 reports the weights were set on
 *   npm run eval:issues -- quick   13 of those, from small repositories; CI runs this one
 *
 * The full run downloads about 3 GB of archives and keeps them in eval/.cache.
 */
import fs from "fs";
import path from "path";
import { extractTarballSafely } from "../packages/github/src/tarballExtractor";
import { Bm25Index } from "../packages/search/src/bm25";
import { filePriority } from "../packages/github/src/fileSelection";
import { buildIssueGuide } from "../src/lib/issueGuide";

interface Report {
  instance_id: string;
  repo: string;
  base_commit: string;
  problem_statement: string;
  golden_patch: string;
}

const DATASET =
  "https://raw.githubusercontent.com/aorwall/moatless-tools/e47eab26fb867473f678c44f9a37c5fd55e8e608/moatless/evaluation/swebench_lite_all_evaluations.json";
const HELD_OUT = new Set(["django/django", "sympy/sympy", "scikit-learn/scikit-learn", "matplotlib/matplotlib"]);
const QUICK = new Set(["psf/requests", "pallets/flask", "mwaskom/seaborn"]);
const QUICK_MIN_TOP5 = 0.85;
const CACHE = process.env.ISSUE_EVAL_CACHE ?? path.resolve(__dirname, "../eval/.cache");

async function cached(name: string, url: string): Promise<Buffer> {
  const file = path.join(CACHE, name);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, data);
  return data;
}

async function main() {
  const quick = process.argv.includes("quick");
  const tuning = quick || process.argv.includes("tuning");
  const reports = (JSON.parse((await cached("swebench_lite.json", DATASET)).toString("utf8")) as Report[]).filter(
    (r) => (quick ? QUICK.has(r.repo) : HELD_OUT.has(r.repo) !== tuning)
  );
  const [shard, shards] = (process.env.SHARD ?? "0/1").split("/").map(Number);
  const rows: { id: string; repo: string; guide: number; keyword: number; confidence: string; indexed: boolean }[] = [];

  for (const report of reports.filter((_, i) => i % shards === shard)) {
    const { repo, base_commit: sha } = report;
    const archive = extractTarballSafely(
      await cached(`${repo.replace("/", "__")}-${sha}.tar.gz`, `https://codeload.github.com/${repo}/legacy.tar.gz/${sha}`),
      { skipSymlinksAndHardlinks: true, skipOversizedFiles: true, truncateOnFileCap: true }
    );
    const fixed = report.golden_patch.match(/^\+\+\+ b\/(\S+)/m)![1];
    const [title, ...rest] = report.problem_statement.split("\n");
    const guide = await buildIssueGuide({ title, body: rest.join("\n"), tree: archive.files, contents: archive.contents });
    const sources = Array.from(archive.contents).filter(([p]) => /\.py$/.test(p) && filePriority(p) === 0);
    const keyword = new Bm25Index(sources).score(report.problem_statement).map((r) => r.filePath);
    rows.push({
      id: report.instance_id,
      repo,
      guide: guide.files.findIndex((f) => f.filePath === fixed) + 1,
      keyword: keyword.indexOf(fixed) + 1,
      confidence: guide.confidence,
      indexed: archive.contents.has(fixed)
    });
    const r = rows[rows.length - 1];
    if (process.env.VERBOSE) console.log(`${r.guide || "-"}\t${r.keyword}\t${r.confidence}\t${r.id}\t${fixed}\t${guide.files.map((f) => f.filePath).join(" ")}`);
  }

  const pct = (n: number, of: number) => `${of ? Math.round((1000 * n) / of) / 10 : 0}%`;
  const line = (name: string, list: typeof rows, key: "guide" | "keyword") => {
    const within = (k: number) => pct(list.filter((r) => r[key] > 0 && r[key] <= k).length, list.length);
    console.log(`${name.padEnd(34)} n=${String(list.length).padEnd(4)} first ${within(1).padEnd(6)} top 3 ${within(3).padEnd(6)} top 5 ${within(5)}`);
  };
  console.log();
  line("Issue guide", rows, "guide");
  line("Plain keyword search", rows, "keyword");
  for (const c of ["high", "medium", "none"]) line(`Issue guide, ${c} confidence`, rows.filter((r) => r.confidence === c), "guide");
  for (const repo of new Set(rows.map((r) => r.repo))) line(repo, rows.filter((r) => r.repo === repo), "guide");
  console.log(`Fixed file missing from the index: ${rows.filter((r) => !r.indexed).length}`);
  const top5 = rows.filter((r) => r.guide > 0).length / rows.length;
  if (quick && top5 < QUICK_MIN_TOP5) throw new Error(`Top-5 accuracy fell below ${QUICK_MIN_TOP5 * 100}%`);
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(rows));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
