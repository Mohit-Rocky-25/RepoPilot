import { filePriority } from "@repopilot/github/fileSelection";
import { fileImpact, getImpactIndex } from "@/lib/changeImpact";

export interface ReadingStep {
  filePath: string;
  reason: string;
  lines: number;
}

export interface ReadingPath {
  steps: ReadingStep[];
}

const MAX_STEPS = 7;
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs)$/i;
/** Code around the project rather than the project itself. */
const ASIDE = /(^|\/)(playground|scripts?|tools?|website|site|build|ci)\//i;
/** Many files use these, but they say little about what the project does. */
const SUPPORTING = /(^|[/_.-])(utils?|helpers?|types?|typing|constants?|compat|errors?|exceptions?|globals?|common|shared|misc|logger|logging|version|config)([/_.-]|$)/i;
/** `models/__init__.py` rather than `__init__.py`, which every package has. */
const shortName = (path: string) => path.split("/").slice(/(^|\/)(__init__|index|mod)\.\w+$/.test(path) ? -2 : -1).join("/");

/** The file that people who use the project enter through. */
function frontDoor(contents: Map<string, string>, files: string[]): { filePath: string; reason: string } | undefined {
  const known = new Set(files);
  try {
    const pkg = JSON.parse(contents.get("package.json") ?? "{}");
    const main = [pkg.source, pkg.module, pkg.main].filter((m): m is string => typeof m === "string").map((m) => m.replace(/^\.\//, ""));
    const hit = main.flatMap((m) => [m, `${m}.js`, `${m}/index.js`]).find((m) => known.has(m));
    if (hit) return { filePath: hit, reason: "The way in: package.json points here" };
  } catch {
    // Not valid JSON; the usual names below still work
  }
  const goPackage = contents.get("go.mod")?.match(/^module\s+(?:\S+\/)?([\w-]+?)(?:\/v\d+)?\s*$/m)?.[1];
  if (goPackage && known.has(`${goPackage}.go`)) return { filePath: `${goPackage}.go`, reason: "The way in: named after the package" };
  // In a repository with several packages, the largest one
  const sizes = new Map<string, number>();
  const packageOf = (f: string) => (/^(packages|apps|crates|libs)\//.test(f) ? f.split("/").slice(0, 2).join("/") : "");
  for (const f of files) sizes.set(packageOf(f), (sizes.get(packageOf(f)) ?? 0) + 1);
  const shallow = [...files].sort(
    (a, b) => sizes.get(packageOf(b))! - sizes.get(packageOf(a))! || a.split("/").length - b.split("/").length || a.localeCompare(b)
  );
  const usual = [/^(src\/|lib\/)?(index|main)\.[cm]?[jt]sx?$/, /^(src\/|lib\/)?[^/]+\/__init__\.py$/, /(^|\/)main\.go$/, /^(src|crates\/[^/]+\/src)\/(lib|main)\.rs$/, /(^|\/)(index\.[cm]?[jt]sx?|__main__\.py)$/];
  for (const pattern of usual) {
    const hit = shallow.find((f) => pattern.test(f));
    if (hit) return { filePath: hit, reason: hit.endsWith("__init__.py") ? "The way in: what the package offers" : "The way in: the program starts here" };
  }
  return undefined;
}

/** Up to seven files to read, in order, to understand a repository. */
export async function readingPath(contents: Map<string, string>): Promise<ReadingPath> {
  const { dependents } = await getImpactIndex(contents);
  const files = Array.from(contents.keys()).filter((f) => CODE.test(f) && filePriority(f) === 0 && !ASIDE.test(f));
  const source = new Set(files);
  const lines = (f: string) => contents.get(f)!.split("\n").length;

  // Importance flows from a file to the ones it uses, as links do between web pages
  const uses = new Map<string, string[]>(files.map((f) => [f, []]));
  const usedBy = new Map<string, number>();
  for (const [target, list] of dependents) {
    if (!source.has(target)) continue;
    const users = new Set(list.filter((d) => source.has(d.source) && !d.passesOn).map((d) => d.source));
    usedBy.set(target, users.size);
    for (const user of users) uses.get(user)!.push(target);
  }
  let rank = new Map(files.map((f) => [f, 1 / files.length]));
  for (let round = 0; round < 25; round++) {
    const next = new Map(files.map((f) => [f, 0.15 / files.length]));
    for (const [f, targets] of uses) for (const t of targets) next.set(t, next.get(t)! + (0.85 * rank.get(f)!) / targets.length);
    rank = next;
  }

  const door = frontDoor(contents, files);
  const core = files
    .filter((f) => f !== door?.filePath && (usedBy.get(f) ?? 0) > 0 && lines(f) >= 15)
    .map((f) => ({ f, score: rank.get(f)! * Math.log2(lines(f)) * (SUPPORTING.test(f) ? 0.25 : 1) }))
    .sort((a, b) => b.score - a.score || a.f.localeCompare(b.f))
    .slice(0, MAX_STEPS - (door ? 2 : 1))
    .map((c) => c.f);

  const steps: ReadingStep[] = [];
  if (door) steps.push({ ...door, lines: lines(door.filePath) });
  for (const f of core) {
    const n = usedBy.get(f)!;
    steps.push({ filePath: f, reason: `Used by ${n} other file${n === 1 ? "" : "s"}`, lines: lines(f) });
  }
  if (core.length > 0) {
    const { tests } = await fileImpact(contents, [{ filePath: core[0] }]);
    if (tests[0]) steps.push({ filePath: tests[0].filePath, reason: `Shows ${shortName(core[0])} being used`, lines: lines(tests[0].filePath) });
  }
  return { steps };
}
