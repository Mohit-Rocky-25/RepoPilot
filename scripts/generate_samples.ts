/**
 * Builds the home page sample from a real commit, using RepoPilot's own parser.
 *
 *   npm run samples         rewrite src/data/swrSample.json
 *   npm run samples:check   fail if the committed file differs from GitHub
 */
import fs from "fs";
import path from "path";
import type { RepositoryFile } from "@repopilot/core";
import { resolveImports } from "../packages/analysis/src/importResolver";
import { StackTraceParser } from "../packages/debugging/src/stackTraceParser";
import { extractSymbols } from "../packages/indexer/src/symbolExtractor";
import { DEMO_REPO } from "../src/lib/demoRepo";
import { verifyUnifiedDiff } from "../src/lib/diffVerifier";

const OUTPUT = path.resolve(__dirname, "../src/data/swrSample.json");
const EXCERPT = "src/_internal/utils/web-preset.ts";
const SHOWN_SYMBOLS = ["isVisible", "initFocus", "initReconnect"];
const MAP_FILES = [
  "src/index/index.ts",
  "src/index/use-swr.ts",
  "src/index/config.ts",
  "src/index/serialize.ts",
  "src/_internal/index.ts",
  "src/_internal/utils/serialize.ts",
  EXCERPT
];
const MISSING_PATH = "src/core/legacy-cache.ts";

const TRACE = [
  "TypeError: callback is not a function",
  `    at onOnline (${EXCERPT}:47:5)`,
  `    at initReconnect (${EXCERPT}:53:3)`,
  "    at commitHookEffectListMount (node_modules/react-dom/cjs/react-dom.development.js:23150:26)",
  "    at processTicksAndRejections (node:internal/process/task_queues:95:5)"
].join("\n");

const DIFF = [
  `--- a/${EXCERPT}`,
  `+++ b/${EXCERPT}`,
  "@@ -45,4 +45,4 @@",
  "   const onOnline = () => {",
  "     online = true",
  "-    callback()",
  "+    if (typeof callback === 'function') callback()",
  "   }"
].join("\n");

async function fetchFile(filePath: string): Promise<string | null> {
  const url = `https://raw.githubusercontent.com/${DEMO_REPO.owner}/${DEMO_REPO.repo}/${DEMO_REPO.selectedRevision}/${filePath}`;
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

async function build() {
  const files: RepositoryFile[] = [];
  for (const filePath of MAP_FILES) {
    const content = await fetchFile(filePath);
    if (content === null) throw new Error(`${filePath} does not exist at ${DEMO_REPO.selectedRevision}`);
    files.push({ path: filePath, content, type: "blob", size: content.length, language: "TypeScript", isBinary: false } as RepositoryFile);
  }
  if ((await fetchFile(MISSING_PATH)) !== null) throw new Error(`${MISSING_PATH} exists; choose another missing path`);

  const excerpt = files.find((f) => f.path === EXCERPT)!.content!;
  const lines = excerpt.split("\n");
  const symbols = (await extractSymbols(EXCERPT, excerpt, "TypeScript"))
    .filter((s) => SHOWN_SYMBOLS.includes(s.name))
    .map((s) => ({ name: s.name, startLine: s.startLine, endLine: s.endLine, preview: lines[s.startLine - 1].trim() }));
  if (symbols.length !== SHOWN_SYMBOLS.length) throw new Error("A sample symbol was not found");

  const diff = verifyUnifiedDiff(excerpt, DIFF);
  if (diff.status !== "VERIFIED_CLEAN") throw new Error(`Sample diff: ${diff.status} ${diff.errorReason ?? ""}`);

  const trace = StackTraceParser.parse(TRACE, MAP_FILES);
  const serializer = files.find((f) => f.path === "src/_internal/utils/serialize.ts")!.content!;
  const serialize = (await extractSymbols("serialize.ts", serializer, "TypeScript")).find((s) => s.name === "serialize")!;
  const focus = symbols.find((s) => s.name === "initFocus")!;

  return {
    repo: DEMO_REPO.fullName,
    sha: DEMO_REPO.selectedRevision,
    excerpt: { path: EXCERPT, code: excerpt.trimEnd() },
    symbols,
    imports: resolveImports(files),
    citations: [
      { path: EXCERPT, startLine: focus.startLine, endLine: focus.endLine, symbol: "initFocus", exists: true },
      { path: "src/_internal/utils/serialize.ts", startLine: serialize.startLine, endLine: serialize.endLine, symbol: "serialize", exists: true },
      { path: MISSING_PATH, startLine: 4, endLine: 4, symbol: null, exists: false }
    ],
    trace: {
      error: `${trace.errorType}: ${trace.errorMessage}`,
      frames: trace.frames.map((f) => ({ fn: f.functionName ?? "", location: `${f.filePath}:${f.lineNumber}`, vendor: f.isDependency }))
    },
    diff: DIFF.split("\n").slice(2)
  };
}

build()
  .then((sample) => {
    const next = JSON.stringify(sample, null, 2) + "\n";
    if (process.argv.includes("--check")) {
      if (fs.readFileSync(OUTPUT, "utf8") !== next) throw new Error("src/data/swrSample.json is out of date. Run: npm run samples");
      console.log("Samples match GitHub.");
      return;
    }
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, next);
    console.log(`Wrote ${OUTPUT}`);
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
