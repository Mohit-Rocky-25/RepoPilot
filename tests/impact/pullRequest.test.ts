import { describe, expect, it } from "vitest";
import { oldLines, readPullRequest } from "@/lib/pullRequestReader";
import { parsePullUrl } from "@/lib/issueUrl";

describe("parsePullUrl", () => {
  it("reads links to any page of a pull request", () => {
    expect(parsePullUrl("https://github.com/pallets/flask/pull/5637/files#diff-1")).toEqual({ owner: "pallets", repo: "flask", number: 5637 });
    expect(parsePullUrl("https://github.com/pallets/flask/issues/5637")).toBeNull();
  });
});

describe("oldLines", () => {
  it("gives the lines that were changed, without the unchanged ones around them", () => {
    expect(oldLines("@@ -1,5 +1,5 @@\n a\n b\n-c\n+C\n d\n e\n@@ -20,2 +20,3 @@ fn\n x\n+y\n z")).toEqual([
      [3, 3],
      [20, 20]
    ]);
  });
});

describe("readPullRequest", () => {
  const contents = new Map(
    Object.entries({
      "src/price.ts": "export function price() {\n  return 1;\n}\nexport function tax() {\n  return 2;\n}\n",
      "src/cart.ts": 'import { price } from "./price";\nexport const cart = () => price();\n',
      "src/lonely.ts": "export const lonely = () => 1;\n",
      "test/price.test.ts": 'import { price } from "../src/price";\nprice();\n',
      "test/cart.test.ts": 'import { cart } from "../src/cart";\ncart();\n'
    })
  );
  const change = (filename: string, patch: string, status = "modified") => ({ filename, status, additions: 1, deletions: 1, patch });

  it("shows what each changed file affects and which tests to run", async () => {
    const report = await readPullRequest(contents, [
      change("src/price.ts", "@@ -2,1 +2,1 @@\n-  return 1;\n+  return 3;"),
      change("README.md", "@@ -1,1 +1,1 @@\n-a\n+b")
    ]);
    expect(report.files).toEqual([
      { filePath: "src/price.ts", status: "modified", additions: 1, deletions: 1, changed: ["price"], usedBy: ["src/cart.ts"], testChanged: false, tests: ["test/price.test.ts"] }
    ]);
    expect(report.tests.map((t) => t.filePath)).toEqual(["test/price.test.ts", "test/cart.test.ts"]);
    expect(report.otherFiles).toEqual(["README.md"]);
  });

  it("puts the most used file first, and knows when its test changed too", async () => {
    const report = await readPullRequest(contents, [
      change("src/lonely.ts", "@@ -1,1 +1,1 @@\n-a\n+b"),
      change("src/price.ts", "@@ -5,1 +5,1 @@\n-  return 2;\n+  return 3;"),
      change("test/price.test.ts", "@@ -2,1 +2,1 @@\n-a\n+b")
    ]);
    expect(report.files.map((f) => [f.filePath, f.testChanged])).toEqual([
      ["src/price.ts", true],
      ["src/lonely.ts", false]
    ]);
    expect(report.testsInPull).toEqual(["test/price.test.ts"]);
  });

  it("lists a new file without guessing what uses it", async () => {
    const report = await readPullRequest(contents, [change("src/new.ts", "@@ -0,0 +1,1 @@\n+x", "added")]);
    expect(report.files[0]).toMatchObject({ filePath: "src/new.ts", status: "added", usedBy: [], changed: [] });
  });
});
