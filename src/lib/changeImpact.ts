import { resolveImports } from "@repopilot/analysis";
import type { RepositoryFile } from "@repopilot/core";
import { filePriority, isTestFile } from "@repopilot/github/fileSelection";
import { fileDefinitions, fileDependencies, type FileDependency } from "@repopilot/navigation";

export { isTestFile };

export interface ImpactTest {
  filePath: string;
  reasons: string[];
}

export interface Change {
  filePath: string;
  /** First and last changed line of each block; left out when the whole file is meant. */
  lines?: [number, number][];
}

export interface FileImpact {
  /** Files that use the changed ones, with the names they take. */
  direct: { filePath: string; names: string[] }[];
  /** Index files that hand the changed names on. */
  passedOnBy: string[];
  /** Files that depend on them only through other files. */
  indirect: string[];
  /** Best first. */
  tests: ImpactTest[];
}

export interface ImpactIndex {
  dependents: Map<string, FileDependency[]>;
  /** For each word, the tests that contain it. */
  testsByWord: Map<string, Set<string>>;
  tests: string[];
}

const indexes = new WeakMap<Map<string, string>, Promise<ImpactIndex>>();

async function buildIndex(contents: Map<string, string>): Promise<ImpactIndex> {
  const others = Array.from(contents, ([path, content]) => ({ path, content }) as RepositoryFile).filter((f) => /\.(go|rs)$|(^|\/)(go\.mod|Cargo\.toml)$/.test(f.path));
  const dependencies: FileDependency[] = [
    ...(await fileDependencies(contents)),
    ...resolveImports(others).map((e) => ({ ...e, names: [], passesOn: false }))
  ];
  const dependents = new Map<string, FileDependency[]>();
  for (const d of dependencies) {
    const list = dependents.get(d.target);
    if (list) list.push(d);
    else dependents.set(d.target, [d]);
  }
  const tests = Array.from(contents.keys()).filter(isTestFile);
  const testsByWord = new Map<string, Set<string>>();
  for (const path of tests) {
    for (const word of new Set(contents.get(path)!.match(/[A-Za-z_$][\w$]*/g))) {
      const list = testsByWord.get(word);
      if (list) list.add(path);
      else testsByWord.set(word, new Set([path]));
    }
  }
  return { dependents, testsByWord, tests };
}

export function getImpactIndex(contents: Map<string, string>): Promise<ImpactIndex> {
  let index = indexes.get(contents);
  if (!index) {
    index = buildIndex(contents);
    indexes.set(contents, index);
    index.catch(() => indexes.delete(contents));
  }
  return index;
}

const baseName = (path: string) => path.split("/").pop()!;
/** `test_url_for.py`, `urlFor.spec.ts` and `res.sendFile.js` as the words they are made of. */
const nameWords = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !/^(tests?|spec|unit|e2e|src|lib|index|init|main|core|type|types|js|ts|jsx|tsx|mjs|cjs|py|go|rs)$/.test(w));

/** What a changed file defines outside the changed lines still says something about its tests, but less. */
const UNCHANGED_WEIGHT = 0.3;

/** Definitions that a change touches: the innermost ones around each changed line. */
export async function changedDefinitions(contents: Map<string, string>, { filePath, lines }: Change): Promise<string[]> {
  if (!lines) return [];
  const all = await fileDefinitions(contents, filePath);
  const names = new Set<string>();
  for (const [start, end] of lines) {
    const around = all.filter((d) => d.line <= end && d.endLine >= start);
    // A class around a changed method is not itself what changed
    for (const d of around) {
      const holdsAnother = around.some((o) => o !== d && o.line >= d.line && o.endLine <= d.endLine && o.endLine - o.line < d.endLine - d.line);
      if (!holdsAnother) names.add(d.name);
    }
  }
  return Array.from(names);
}

/** Files that use the changed ones, and the tests to run after changing them. */
export async function fileImpact(contents: Map<string, string>, changes: Change[]): Promise<FileImpact> {
  const changed = changes.map((c) => c.filePath);
  const { dependents, testsByWord, tests } = await getImpactIndex(contents);
  const own = new Set(changed);

  const direct = new Map<string, Set<string>>();
  const passedOnBy = new Set<string>();
  for (const file of changed) {
    for (const d of dependents.get(file) ?? []) {
      if (own.has(d.source)) continue;
      if (d.passesOn) passedOnBy.add(d.source);
      else direct.set(d.source, new Set([...(direct.get(d.source) ?? []), ...d.names]));
    }
  }

  const distance = new Map<string, number>(Array.from(direct.keys(), (f) => [f, 1]));
  let edge = Array.from(direct.keys());
  for (let depth = 2; edge.length > 0; depth++) {
    const next: string[] = [];
    for (const file of edge) {
      // Nothing is reached through a test
      if (isTestFile(file)) continue;
      for (const d of dependents.get(file) ?? []) {
        if (d.passesOn || own.has(d.source) || distance.has(d.source)) continue;
        distance.set(d.source, depth);
        next.push(d.source);
      }
    }
    edge = next;
  }

  const weights = new Map<string, number>();
  for (const change of changes) {
    const touched = new Set(await changedDefinitions(contents, change));
    for (const { name } of await fileDefinitions(contents, change.filePath)) {
      const weight = touched.size === 0 || touched.has(name) ? 1 : UNCHANGED_WEIGHT;
      weights.set(name, Math.max(weights.get(name) ?? 0, weight));
    }
  }
  const wordPoints = new Map<string, number>();
  const wordsOf = new Map<string, { name: string; points: number }[]>();
  for (const [name, weight] of weights) {
    const found = testsByWord.get(name);
    if (!found || name.length < 3 || /^__\w+__$/.test(name)) continue;
    const points = weight * Math.log((tests.length + 1) / found.size);
    for (const path of found) {
      wordPoints.set(path, (wordPoints.get(path) ?? 0) + points);
      wordsOf.set(path, [...(wordsOf.get(path) ?? []), { name, points }]);
    }
  }
  const topWords = Math.max(...wordPoints.values(), Number.EPSILON);

  const scored = tests
    .filter((path) => !own.has(path))
    .map((path) => {
      const reasons: string[] = [];
      const testWords = nameWords(baseName(path));
      const match = changed
        .map((file) => {
          const words = nameWords(baseName(file).replace(/\.\w+$/, ""));
          const shared = words.filter((w) => testWords.includes(w)).length;
          return { file, share: words.length ? shared / Math.max(words.length, testWords.length) : 0 };
        })
        .sort((a, b) => b.share - a.share)[0];
      if (match?.share === 1) reasons.push(`Named after ${baseName(match.file)}`);
      const used = (wordsOf.get(path) ?? []).sort((a, b) => b.points - a.points).slice(0, 3);
      const steps = distance.get(path);
      if (used.length > 0) reasons.push(`Uses ${used.map((u) => u.name).join(", ")}`);
      else if (steps === 1) reasons.push("Imports it");
      else if (steps) reasons.push(`Reaches it through ${steps - 1} other file${steps === 2 ? "" : "s"}`);
      const score = 1.5 * (match?.share ?? 0) + (wordPoints.get(path) ?? 0) / topWords + (steps ? 0.6 / steps : 0);
      return { filePath: path, reasons, score };
    })
    .filter((t) => t.reasons.length > 0)
    .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath));

  const isTestLike = (path: string) => filePriority(path) === 2;
  return {
    direct: Array.from(direct, ([filePath, set]) => ({ filePath, names: Array.from(set).sort() }))
      .filter((d) => !isTestLike(d.filePath))
      .sort((a, b) => a.filePath.localeCompare(b.filePath)),
    passedOnBy: Array.from(passedOnBy).sort(),
    indirect: Array.from(distance)
      .filter(([path, steps]) => steps > 1 && !isTestLike(path))
      .map(([path]) => path)
      .sort(),
    tests: scored.map(({ filePath, reasons }) => ({ filePath, reasons }))
  };
}
