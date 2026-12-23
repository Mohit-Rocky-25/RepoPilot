/**
 * Go to definition test: 400 names picked at random from the source of each of eight projects,
 * compared with what each language's own tools answer (TypeScript's language service, Go's
 * type checker, and Jedi for Python). None of the eight was used while writing the rules.
 *
 *   npm run eval:navigation            all eight projects
 *   npm run eval:navigation -- quick   the four smallest; CI runs this one
 */
import fs from "fs";
import path from "path";
import { extractTarballSafely } from "../packages/github/src/tarballExtractor";
import { lookupSymbol } from "../packages/navigation/src";

type Name = [file: string, line: number, column: number, name: string, definitions: string[]];

const QUICK = new Set(["pmndrs/zustand", "koajs/koa", "psf/requests", "spf13/cobra"]);
const QUICK_MIN = { found: 0.88, precision: 0.94 };
const CACHE = process.env.ISSUE_EVAL_CACHE ?? path.resolve(__dirname, "../eval/.cache");

async function archiveOf(repo: string, sha: string): Promise<Buffer> {
  const file = path.join(CACHE, `${repo.replace("/", "__")}-${sha}.tar.gz`);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const url = `https://codeload.github.com/${repo}/legacy.tar.gz/${sha}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, data);
  return data;
}

/** right: it says so and it is so. listed: among several with that name. wrong: it says so and it is not so. */
type Counts = { right: number; listed: number; wrong: number; missed: number };

async function main() {
  const quick = process.argv.includes("quick");
  const projects: Record<string, { sha: string; names: Name[] }> = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../eval/navigation.json"), "utf8")
  );
  const total: Counts = { right: 0, listed: 0, wrong: 0, missed: 0 };
  const share = (n: number, of: number) => `${of ? Math.round((1000 * n) / of) / 10 : 0}%`;
  const print = (label: string, c: Counts) =>
    console.log(
      `${label.padEnd(18)} n=${String(c.right + c.listed + c.wrong + c.missed).padEnd(5)} right ${share(c.right, c.right + c.listed + c.wrong + c.missed).padEnd(6)} ` +
        `in a list ${share(c.listed, c.right + c.listed + c.wrong + c.missed).padEnd(6)} correct when it is sure ${share(c.right, c.right + c.wrong)}`
    );

  for (const [repo, { sha, names }] of Object.entries(projects)) {
    if (quick && !QUICK.has(repo)) continue;
    const { contents } = extractTarballSafely(await archiveOf(repo, sha), {
      skipSymlinksAndHardlinks: true,
      skipOversizedFiles: true,
      truncateOnFileCap: true
    });
    const counts: Counts = { right: 0, listed: 0, wrong: 0, missed: 0 };
    for (const [filePath, line, column, name, expected] of names) {
      // Names from packages and the language itself have no place in the repository to find
      if (expected.length === 0) continue;
      const found = await lookupSymbol({ contents, filePath, line, column });
      const places = [...(found?.definitions ?? []), ...(found?.importedAt ? [found.importedAt] : [])];
      const hit = places.some((p) => expected.includes(`${p.filePath}:${p.line}`));
      const verdict = found?.certain && places.length > 0 ? (hit ? "right" : "wrong") : hit ? "listed" : "missed";
      counts[verdict]++;
      if (process.env.VERBOSE && verdict !== "right") {
        console.log(`${verdict}\t${filePath}:${line}:${column}\t${name}\twant ${expected}\tgot ${places.map((p) => `${p.filePath}:${p.line}`)}`);
      }
    }
    print(repo, counts);
    for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += counts[key];
  }
  print("Total", total);
  const all = total.right + total.listed + total.wrong + total.missed;
  if (quick && (total.right / all < QUICK_MIN.found || total.right / (total.right + total.wrong) < QUICK_MIN.precision)) {
    throw new Error(`Go to definition fell below ${QUICK_MIN.found * 100}% right or ${QUICK_MIN.precision * 100}% correct when sure`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
