import { filePriority } from "@repopilot/github/fileSelection";
import { changedDefinitions, fileImpact, isTestFile, type Change, type ImpactTest } from "@/lib/changeImpact";

export interface PullFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

export interface PullFileReport {
  filePath: string;
  status: string;
  additions: number;
  deletions: number;
  /** Functions, classes and methods the change touches. */
  changed: string[];
  usedBy: string[];
  /** One of its likeliest tests is changed in the same pull request. */
  testChanged: boolean;
  tests: string[];
}

export interface PullReport {
  /** Source files, the ones most others depend on first. */
  files: PullFileReport[];
  tests: ImpactTest[];
  testsInPull: string[];
  otherFiles: string[];
}

const MAX_TESTS = 10;
const TESTS_PER_FILE = 3;

/** Lines of the old file that a patch removes, or inserts next to. */
export function oldLines(patch: string): [number, number][] {
  const found: [number, number][] = [];
  let line = 0;
  const add = (n: number) => {
    const last = found[found.length - 1];
    if (last && n <= last[1] + 1) last[1] = Math.max(last[1], n);
    else found.push([n, n]);
  };
  for (const row of patch.split("\n")) {
    const hunk = row.match(/^@@ -(\d+)(?:,\d+)? \+/);
    if (hunk) line = Number(hunk[1]);
    else if (row.startsWith("-")) add(line++);
    else if (row.startsWith("+")) {
      // An added line right after a removed one replaces it
      const last = found[found.length - 1];
      if (!last || last[1] !== line - 1) add(Math.max(1, line - 1));
    } else if (!row.startsWith("\\")) line++;
  }
  return found;
}

/** `contents` is the repository before the pull request. */
export async function readPullRequest(contents: Map<string, string>, pull: PullFile[]): Promise<PullReport> {
  const testsInPull = pull.map((f) => f.filename).filter(isTestFile);
  const isSource = (path: string) => filePriority(path) === 0;
  const source = pull.filter((f) => isSource(f.filename));
  const changes: Change[] = [];
  const files: PullFileReport[] = [];

  for (const f of source) {
    const before = f.previous_filename ?? f.filename;
    const known = f.status !== "added" && contents.has(before);
    const change: Change = { filePath: before, lines: f.patch ? oldLines(f.patch) : undefined };
    if (known) changes.push(change);
    const impact = known ? await fileImpact(contents, [change]) : undefined;
    const likely = impact?.tests.slice(0, TESTS_PER_FILE).map((t) => t.filePath) ?? [];
    files.push({
      filePath: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      changed: known ? await changedDefinitions(contents, change) : [],
      usedBy: impact?.direct.map((d) => d.filePath) ?? [],
      testChanged: likely.some((t) => testsInPull.includes(t)),
      tests: likely.filter((t, i) => i === 0 || !testsInPull.includes(t)).slice(0, 1)
    });
  }
  files.sort((a, b) => b.usedBy.length - a.usedBy.length || b.additions + b.deletions - (a.additions + a.deletions));

  const { tests } = changes.length > 0 ? await fileImpact(contents, changes) : { tests: [] };
  return {
    files,
    tests: tests.slice(0, MAX_TESTS),
    testsInPull,
    otherFiles: pull.map((f) => f.filename).filter((f) => !isSource(f) && !isTestFile(f))
  };
}
