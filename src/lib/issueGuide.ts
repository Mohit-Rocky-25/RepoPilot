import { resolveImports } from "@repopilot/analysis";
import type { IndexedSymbol, RepositoryFile } from "@repopilot/core";
import { StackTraceParser } from "@repopilot/debugging";
import { filePriority } from "@repopilot/github";
import { Bm25Index, tokenizeCode } from "@repopilot/search";
import { getRepoSymbols } from "@/lib/repoSymbolIndex";

export type GuideConfidence = "high" | "medium" | "none";

export interface IssueGuideFile {
  filePath: string;
  startLine: number;
  endLine: number;
  /** The exact line a stack trace points at, when there is one. */
  focusLine?: number;
  symbolName?: string;
  reasons: string[];
  snippet: string;
}

export interface IssueGuide {
  confidence: GuideConfidence;
  files: IssueGuideFile[];
  /** The same files, ordered so that a file comes after the ones it imports. */
  readingOrder: string[];
  tests: string[];
  errors: string[];
}

export interface IssueSignals {
  text: string;
  frames: { filePath: string; line: number; functionName?: string }[];
  paths: string[];
  identifiers: string[];
  /** The subset written as code: in backticks, called, dotted or in snake/camel case. */
  codeNames: string[];
  errors: string[];
}

export const GUIDE_FILE_COUNT = 5;
const MAX_ISSUE_CHARS = 40_000;
const SNIPPET_LINES = 24;
const CODE_EXT = "py|pyx|ts|tsx|js|jsx|mjs|cjs|go|rs|java|kt|rb|php|cs|c|cc|cpp|h|hpp|swift|scala|vue|svelte";
const CODE_FILE = new RegExp(`\\.(${CODE_EXT})$`, "i");
const PATH_TOKEN = new RegExp(`[\\w@~.\\-/\\\\]*[\\w\\-]\\.(?:${CODE_EXT})\\b`, "gi");
const PATH_WITH_LINE = new RegExp(`([\\w@~.\\-/\\\\]*[\\w\\-]\\.(?:${CODE_EXT})):(\\d+)`, "gi");
const ERROR_LINE = /^\s*(?:E\s+)?((?:[\w.]*(?:Error|Exception|Warning)|panic)\b(?::\s*.{0,200})?)\s*$/gm;

/** Section titles that issue forms add for everybody; they say nothing about this bug. */
const TEMPLATE_HEADING =
  /^\s*(?:#{1,6}\s*|\*\*\s*)(?:describe|description|summary|steps?( to)? reproduc\w*|to reproduce|reproduc\w*|(expected|actual|current|observed) (behaviou?r|results?|outcome|output)|screenshots?|additional (context|info\w*)|your project|minimal \w+|(code|mcve)\b|bug (report|summary)|what (happened|did you)|problem description|possible solution|suggested|code sample|proposed|alternatives?)[^\n]{0,60}$/i;
const ENVIRONMENT_HEADING =
  /^\s*(?:#{1,6}\s*|\*\*\s*)?(?:(system|environment|versions?|operating system|platform)\b[^\n]{0,40}|output of [^\n]{0,40}(show_versions|version)[^\n]{0,20}|[\w ]{0,20}version[^\n]{0,20}:?\**)\s*:?\**\s*$/i;
const ANY_HEADING = /^\s*(?:#{1,6}\s+\S|\*\*[^*]+\*\*\s*:?\s*$)/;
const VERSION_BULLET = /^\s*[-*]\s*(os|python|node|browser|version|platform|[\w ]+ version|extra tools)\b[^\n]{0,80}:/i;

/** Words people use when reporting bugs that rarely describe the code itself. */
const REPORT_WORDS = new Set(
  ("about after again all also always am any because been before being believe bug but currently did didn don each even " +
    "example expect expected fine following found get gets getting give go going good got happen happens has have here hi however " +
    "issue just know let like ll look looks make makes maybe me might more most my need new no not now only other our please " +
    "possible problem report same seem seems see should show shows since so some something still sure than thank thanks them then " +
    "there these they thing think those too tried try trying understand use used using ve very want was way we were while without " +
    "work working works would wrong yet you your").split(" ")
);

/** Set on 63 reports from eight repositories; `npm run eval:issues` checks them on 237 reports from four others. */
const WEIGHTS = { frame: 1, path: 1, definition: 1, message: 1, fileText: 0.5, chunkText: 2 };

/** Finds repository files from paths as they appear on somebody else's machine. */
class PathResolver {
  private byName = new Map<string, string[]>();
  private modules = new Map<string, string>();

  constructor(paths: string[]) {
    const all = new Set(paths);
    for (const path of paths) {
      const name = path.split("/").pop()!.toLowerCase();
      this.byName.set(name, [...(this.byName.get(name) ?? []), path]);
      if (!path.endsWith(".py")) continue;
      const parts = path.replace(/(\/__init__)?\.py$/, "").split("/");
      let root = parts.length - 1;
      while (root > 0 && all.has(`${parts.slice(0, root).join("/")}/__init__.py`)) root--;
      this.modules.set(parts.slice(root).join("."), path);
    }
  }

  file(raw: string): string | undefined {
    const wanted = raw.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase().split("/").filter(Boolean);
    const candidates = this.byName.get(wanted[wanted.length - 1] ?? "") ?? [];
    let best: string | undefined;
    let bestShared = 0;
    let tied = false;
    for (const path of candidates) {
      const own = path.toLowerCase().split("/");
      let shared = 0;
      while (shared < own.length && shared < wanted.length && own[own.length - 1 - shared] === wanted[wanted.length - 1 - shared]) shared++;
      // Either side may carry extra leading folders: "/site-packages/" outside, "src/" inside the repository.
      if (shared < wanted.length && shared < own.length - 1) continue;
      if (shared === 1 && wanted.length > 1 && own.length > 1) continue;
      if (shared > bestShared) [best, bestShared, tied] = [path, shared, false];
      else if (shared === bestShared) tied = true;
    }
    return tied ? undefined : best;
  }

  module(dotted: string): string | undefined {
    const parts = dotted.split(".");
    for (let n = parts.length; n > 1; n--) {
      const hit = this.modules.get(parts.slice(0, n).join("."));
      if (hit) return hit;
    }
    return undefined;
  }
}

function stripTemplate(body: string): string {
  const kept: string[] = [];
  let skipping = false;
  let inCode = false;
  for (const line of body.split("\n")) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    if (!inCode && ANY_HEADING.test(line)) skipping = false;
    if (!inCode && ENVIRONMENT_HEADING.test(line)) skipping = true;
    if (skipping || (!inCode && (TEMPLATE_HEADING.test(line) || VERSION_BULLET.test(line)))) continue;
    kept.push(line);
  }
  return kept.join("\n");
}

const plainWords = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ");

/** Runs of four words from quoted text and error lines, plus option names, the way they appear in source. */
function messageWindows(text: string): string[] {
  const quoted = [
    ...Array.from(text.matchAll(/(?<!`)`([^`\n]{12,200})`(?!`)/g), (m) => m[1]),
    ...Array.from(text.matchAll(/"([^"\n]{12,200})"/g), (m) => m[1]),
    ...Array.from(text.matchAll(/(?:^|\s)'([^'\n]{12,200})'/g), (m) => m[1]),
    ...Array.from(text.matchAll(/(?:error|exception|warning|panic)\w*:\s*([^\n]{12,200})/gi), (m) => m[1])
  ];
  const windows: string[] = [];
  for (const message of quoted) {
    if (!/[a-z]{2,} [a-z]{2,} [a-z]{2,}/i.test(message)) continue;
    const words = plainWords(message).split(" ");
    for (let i = 0; i + 4 <= words.length; i++) windows.push(words.slice(i, i + 4).join(" "));
  }
  // "--max-results" in the issue is max_results, or "max-results", in the code
  for (const m of text.matchAll(/(?:^|[\s`'"(])--([a-z0-9]+(?:-[a-z0-9]+)+)/g)) windows.push(m[1].replace(/-/g, " "));
  return unique(windows).slice(0, 60);
}

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

export function extractIssueSignals(title: string, body: string, repoPaths: string[]): IssueSignals {
  const resolver = new PathResolver(repoPaths);
  const cleaned = body.slice(0, MAX_ISSUE_CHARS).replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, " ");
  const raw = `${title}\n${stripTemplate(cleaned)}`;

  const paths: string[] = [];
  const text = raw.replace(/https?:\/\/[^\s)>\]"']+/g, (url) => {
    const blob = url.match(/^https?:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[^/]+\/([^#?]+)/);
    const file = blob && resolver.file(decodeURIComponentSafe(blob[1]));
    if (file) paths.push(file);
    return " ";
  });

  const frames: IssueSignals["frames"] = [];
  const seenFrames = new Set<string>();
  const addFrame = (rawPath: string, line: number, functionName?: string) => {
    const filePath = resolver.file(rawPath);
    if (!filePath || !Number.isFinite(line) || line < 1) return;
    const key = `${filePath}:${line}`;
    if (seenFrames.has(key)) return;
    seenFrames.add(key);
    frames.push({ filePath, line, functionName });
  };
  for (const f of StackTraceParser.parse(text).frames) addFrame(f.filePath, f.lineNumber, f.functionName);
  for (const m of text.matchAll(PATH_WITH_LINE)) addFrame(m[1], Number(m[2]));
  // IPython prints "path/file.py in name(args)" and marks the line with an arrow.
  for (const m of text.matchAll(/^\s*(\S+\.py) in (\w+)\([^\n]*\n(?:(?!^\S+\.py in )[^\n]*\n){0,12}?-+> ?(\d+)/gm)) {
    addFrame(m[1], Number(m[3]), m[2]);
  }
  // Python prints the deepest call last; every other supported runtime prints it first.
  if (/most recent call last|^\s*File "/m.test(text)) frames.reverse();

  for (const m of text.matchAll(PATH_TOKEN)) {
    const file = resolver.file(m[0]);
    if (file) paths.push(file);
  }
  for (const m of text.matchAll(/\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+/g)) {
    const file = resolver.module(m[0]);
    if (file) paths.push(file);
  }

  const identifiers: string[] = [];
  const looksLikeCode = (w: string) => w.length > 2 && (/[a-z0-9]_[a-z0-9]|^_+\w/i.test(w) || /[a-z][A-Z]|[A-Z]{2,}[a-z]/.test(w));
  for (const m of text.matchAll(/[A-Za-z_]\w*/g)) if (looksLikeCode(m[0])) identifiers.push(m[0]);
  for (const m of text.matchAll(/\b([A-Za-z_]\w{2,})\(/g)) identifiers.push(m[1]);
  for (const m of text.matchAll(/\.([A-Za-z_]\w{2,})/g)) identifiers.push(m[1]);
  for (const m of text.matchAll(/(?<!`)`([^`\n]{3,80})`(?!`)/g)) identifiers.push(...(m[1].match(/[A-Za-z_]\w{2,}/g) ?? []));
  const codeNames = unique(identifiers);
  for (const m of text.matchAll(/\b[A-Z][a-z]+[a-z0-9]*\b/g)) identifiers.push(m[0]);

  return {
    text,
    frames,
    paths: unique(paths),
    identifiers: unique(identifiers),
    codeNames,
    errors: unique(Array.from(text.matchAll(ERROR_LINE), (m) => m[1].trim())).slice(0, 5)
  };
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

interface RepoIndex {
  files: Bm25Index;
  chunks: Bm25Index;
  chunkOf: Map<string, IndexedSymbol>;
  symbolsByFile: Map<string, IndexedSymbol[]>;
  definitions: Map<string, IndexedSymbol[]>;
  edges: { source: string; target: string }[];
  plainText: Map<string, string>;
}

const indexes = new WeakMap<Map<string, string>, Promise<RepoIndex>>();

function getIndex(tree: RepositoryFile[], contents: Map<string, string>): Promise<RepoIndex> {
  const existing = indexes.get(contents);
  if (existing) return existing;
  const pending = buildIndex(tree, contents);
  indexes.set(contents, pending);
  pending.catch(() => indexes.delete(contents));
  return pending;
}

async function buildIndex(tree: RepositoryFile[], contents: Map<string, string>): Promise<RepoIndex> {
  const isSource = (path: string) => CODE_FILE.test(path) && filePriority(path) === 0;
  const symbols = (await getRepoSymbols(tree, contents)).filter((s) => isSource(s.filePath));
  const symbolsByFile = new Map<string, IndexedSymbol[]>();
  const definitions = new Map<string, IndexedSymbol[]>();
  const chunkOf = new Map<string, IndexedSymbol>();
  const chunkDocs: [string, string][] = [];
  const linesOf = new Map<string, string[]>();
  for (const s of symbols) {
    symbolsByFile.set(s.filePath, [...(symbolsByFile.get(s.filePath) ?? []), s]);
    const key = s.name.toLowerCase();
    definitions.set(key, [...(definitions.get(key) ?? []), s]);
    if (s.kind !== "function" && s.kind !== "method" && s.kind !== "class") continue;
    if (!linesOf.has(s.filePath)) linesOf.set(s.filePath, contents.get(s.filePath)!.split("\n"));
    const end = s.kind === "class" ? Math.min(s.endLine, s.startLine + 30) : s.endLine;
    const id = `${s.filePath} ${s.name} ${s.startLine}`;
    chunkOf.set(id, s);
    chunkDocs.push([id, linesOf.get(s.filePath)!.slice(s.startLine - 1, end).join("\n")]);
  }
  const sources = Array.from(contents).filter(([path]) => isSource(path));
  return {
    files: new Bm25Index(sources),
    chunks: new Bm25Index(chunkDocs),
    chunkOf,
    symbolsByFile,
    definitions,
    plainText: new Map(sources.map(([path, content]) => [path, ` ${plainWords(content)} `])),
    edges: resolveImports(Array.from(contents, ([path, content]) => ({ path, content }) as RepositoryFile))
  };
}

export async function buildIssueGuide(input: {
  title: string;
  body: string;
  tree: RepositoryFile[];
  contents: Map<string, string>;
}): Promise<IssueGuide> {
  const { title, body, tree, contents } = input;
  const index = await getIndex(tree, contents);
  const signals = extractIssueSignals(title, body, Array.from(contents.keys()));
  const isTest = (path: string) => filePriority(path) === 2;

  const score = new Map<string, number>();
  const reasons = new Map<string, string[]>();
  /** `points` runs from 0 to 1 within each kind of evidence. */
  const add = (path: string, kind: keyof typeof WEIGHTS, points: number, reason?: string) => {
    if (filePriority(path) !== 0 || !CODE_FILE.test(path)) return;
    score.set(path, (score.get(path) ?? 0) + WEIGHTS[kind] * points);
    if (reason) reasons.set(path, unique([...(reasons.get(path) ?? []), reason]));
  };

  const frames = signals.frames.slice(0, 12);
  frames.forEach((f, i) => {
    const lines = frames.filter((other) => other.filePath === f.filePath).map((other) => other.line);
    const where = lines.length > 1 ? `lines ${lines.slice(0, -1).join(", ")} and ${lines[lines.length - 1]}` : `line ${f.line}`;
    add(f.filePath, "frame", 1 / (i + 1), `The stack trace passes through ${where}`);
  });
  signals.paths.slice(0, 12).forEach((p) => add(p, "path", 1 / Math.sqrt(signals.paths.length), "Named in the issue"));

  const inTitle = new Set(title.match(/[A-Za-z_]\w*/g) ?? []);
  const definedHere = new Map<string, IndexedSymbol[]>();
  const defPoints = new Map<string, number>();
  const projectNames = new Set(tree.map((f) => f.path.match(/^(?:src\/|lib\/)?([^/]+)\/__init__\.py$/)?.[1].toLowerCase()));
  for (const name of signals.identifiers) {
    if (projectNames.has(name.toLowerCase())) continue;
    const defs = index.definitions.get(name.toLowerCase())?.filter((s) => s.name === name) ?? [];
    const files = unique(defs.map((s) => s.filePath));
    if (files.length === 0 || files.length > 12) continue;
    const points = (inTitle.has(name) ? 2 : 1) / files.length;
    for (const path of files) {
      defPoints.set(path, (defPoints.get(path) ?? 0) + points);
      definedHere.set(path, [...(definedHere.get(path) ?? []), defs.find((s) => s.filePath === path)!]);
    }
  }
  const messagePoints = new Map<string, number>();
  const messageSeen = new Map<string, string>();
  for (const window of messageWindows(signals.text)) {
    const files: string[] = [];
    for (const [path, plain] of index.plainText) if (plain.includes(` ${window} `)) files.push(path);
    if (files.length === 0 || files.length > 4) continue;
    for (const path of files) {
      messagePoints.set(path, (messagePoints.get(path) ?? 0) + 1 / files.length);
      messageSeen.set(path, joinWindows(messageSeen.get(path), window));
    }
  }
  // Rare names first, and a method before the class around it: that is the code to open
  const definers = (s: IndexedSymbol) => new Set(index.definitions.get(s.name.toLowerCase())!.map((d) => d.filePath)).size;
  for (const symbols of definedHere.values()) {
    symbols.sort((a, b) => definers(a) - definers(b) || a.endLine - a.startLine - (b.endLine - b.startLine));
  }

  const maxMessage = Math.max(...messagePoints.values(), 1);
  for (const [path, points] of messagePoints) {
    add(path, "message", points / maxMessage, `Contains the text "${messageSeen.get(path)}"`);
  }

  const maxDef = Math.max(...defPoints.values(), 1);
  for (const [path, points] of defPoints) {
    const names = unique(definedHere.get(path)!.map((s) => s.name)).slice(0, 3);
    add(path, "definition", points / maxDef, `Defines ${names.join(", ")}`);
  }

  const query = new Map<string, number>();
  for (const token of tokenizeCode(signals.text)) if (!REPORT_WORDS.has(token)) query.set(token, 1);
  for (const token of tokenizeCode(title)) if (!REPORT_WORDS.has(token)) query.set(token, 2);
  const fileHits = index.files.score(query);
  const topFile = fileHits[0]?.score ?? 1;
  for (const hit of fileHits.slice(0, 60)) add(hit.filePath, "fileText", hit.score / topFile);
  const chunkHits = index.chunks.score(query).slice(0, 200);
  const topChunk = chunkHits[0]?.score ?? 1;
  const bestChunk = new Map<string, IndexedSymbol>();
  for (const hit of chunkHits) {
    const symbol = index.chunkOf.get(hit.filePath)!;
    if (bestChunk.has(symbol.filePath)) continue;
    bestChunk.set(symbol.filePath, symbol);
    add(symbol.filePath, "chunkText", hit.score / topChunk);
  }

  /** Code names from the issue that at most this share of the source files contains. */
  const usedNames = (share: number) =>
    signals.codeNames.filter((name) => {
      const token = name.toLowerCase();
      const df = index.files.documentFrequency(token);
      return df > 0 && df <= Math.max(2, index.plainText.size * share) && !REPORT_WORDS.has(token) && !projectNames.has(token);
    });
  const rareNames = usedNames(0.15);
  const tellingNames = usedNames(0.6);
  const usesIn = (path: string, names: string[]) => names.filter((name) => index.files.has(path, name.toLowerCase()));

  const ranked = Array.from(score).sort((a, b) => b[1] - a[1]).map(([path]) => path);
  return finish();

  function finish(): IssueGuide {
    const confidence = judge();
    const top = confidence === "none" ? [] : ranked.slice(0, GUIDE_FILE_COUNT);
    const files = top.map((path) => describe(path));
    return {
      confidence,
      files,
      readingOrder: orderForReading(top, index.edges),
      tests: unique(index.edges.filter((e) => top.includes(e.target) && isTest(e.source)).map((e) => e.source)).slice(0, 5),
      errors: signals.errors
    };
  }

  /** Thresholds come from pairing the tuning reports with their own and with unrelated repositories. */
  function judge(): GuideConfidence {
    const [first, second] = ranked;
    if (!first) return "none";
    const { matched, total, rarest } = index.files.overlap(query, first);
    const share = matched / Math.max(total, Number.EPSILON);
    const pointed = signals.frames.length > 0 || signals.paths.length > 0 || messagePoints.size > 0;
    if (!pointed && definedHere.size === 0 && usesIn(first, rareNames).length === 0 && (share < 0.25 || matched < 2.3 * rarest)) return "none";
    return reasons.has(first) && score.get(first)! >= 1.3 * (score.get(second) ?? 0) ? "high" : "medium";
  }

  function describe(path: string): IssueGuideFile {
    const lines = contents.get(path)!.split("\n");
    const symbols = index.symbolsByFile.get(path) ?? [];
    const focusLine = signals.frames.find((f) => f.filePath === path)?.line;
    const enclosing = focusLine
      ? symbols.filter((s) => s.startLine <= focusLine && s.endLine >= focusLine).sort((a, b) => b.startLine - a.startLine)[0]
      : undefined;
    const symbol = enclosing ?? definedHere.get(path)?.[0] ?? bestChunk.get(path);
    const startLine = symbol?.startLine ?? Math.max(1, (focusLine ?? 1) - 5);
    const endLine = Math.min(lines.length, symbol?.endLine ?? startLine + SNIPPET_LINES);
    return {
      filePath: path,
      startLine,
      endLine,
      focusLine,
      symbolName: symbol?.name,
      reasons: reasons.get(path) ?? [
        usesIn(path, tellingNames).length > 0 ? `Uses ${usesIn(path, tellingNames).slice(0, 3).join(", ")}` : "Its text matches the wording of the issue"
      ],
      snippet: lines.slice(startLine - 1, Math.min(endLine, startLine - 1 + SNIPPET_LINES)).join("\n")
    };
  }
}

/** "a b c d" followed by "b c d e" reads as "a b c d e". */
function joinWindows(seen: string | undefined, next: string): string {
  if (!seen) return next;
  const words = next.split(" ");
  const overlap = words.slice(0, 3).join(" ");
  return words.length === 4 && seen.endsWith(overlap) ? `${seen} ${words[3]}` : seen;
}

function orderForReading(files: string[], edges: { source: string; target: string }[]): string[] {
  const wanted = new Set(files);
  const imports = new Map(files.map((f) => [f, edges.filter((e) => e.source === f && wanted.has(e.target)).map((e) => e.target)]));
  const done = new Set<string>();
  const visit = (file: string, trail: Set<string>) => {
    if (done.has(file) || trail.has(file)) return;
    trail.add(file);
    for (const next of imports.get(file)!) visit(next, trail);
    done.add(file);
  };
  for (const file of files) visit(file, new Set());
  return Array.from(done);
}

