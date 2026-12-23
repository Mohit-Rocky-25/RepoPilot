import { execFileSync } from "child_process";
import path from "path";
import { buildSync } from "esbuild";
import { describe, expect, it } from "vitest";

/**
 * Node 24 optimises the large TypeScript grammar with a compiler that needs over 2 GB,
 * which is more than a serverless function has. The peak has to be read in a fresh process.
 */
const script = `
import { extractSymbols } from "./packages/indexer/src";
import fs from "fs";
import path from "path";
(async () => {
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\\.tsx?$/.test(entry.name)) files.push(full);
  }
};
walk("src");
walk("packages");
let symbols = 0;
for (let round = 0; round < 3; round++) {
  for (const f of files) symbols += (await extractSymbols(f, fs.readFileSync(f, "utf8"), "TypeScript")).length;
}
console.log(JSON.stringify({ symbols, peakMb: Math.round(process.resourceUsage().maxRSS / 1024) }));
})();
`;

describe("Tree-sitter memory", () => {
  it("parses a TypeScript codebase well inside a 2 GB function", () => {
    const root = path.resolve(__dirname, "../..");
    const { outputFiles } = buildSync({
      stdin: { contents: script, resolveDir: root, loader: "ts" },
      bundle: true,
      write: false,
      platform: "node",
      external: ["web-tree-sitter"],
      tsconfig: path.join(root, "tsconfig.json")
    });
    const out = execFileSync(process.execPath, ["-"], { cwd: root, encoding: "utf8", input: outputFiles[0].text });
    const { symbols, peakMb } = JSON.parse(out.trim().split("\n").pop()!);
    expect(symbols).toBeGreaterThan(1000);
    expect(peakMb).toBeLessThan(900);
  }, 60_000);
});
