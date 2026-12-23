import { describe, expect, it } from "vitest";
import { readingPath } from "@/lib/readingPath";

const body = (n: number) => Array.from({ length: n }, (_, i) => `// step ${i}`).join("\n");
const repo = new Map(
  Object.entries({
    "README.md": "# Shop",
    "package.json": '{"name":"shop","main":"src/index.ts"}',
    "src/index.ts": 'export { Store } from "./store";\nexport { checkout } from "./checkout";\n',
    "src/store.ts": `import { log } from "./utils";\nexport class Store { add() { log(); } }\n${body(60)}`,
    "src/checkout.ts": `import { Store } from "./store";\nexport function checkout() { return new Store(); }\n${body(40)}`,
    "src/admin.ts": `import { Store } from "./store";\nexport const admin = new Store();\n${body(40)}`,
    "src/utils.ts": "export const log = () => {};\n",
    "src/alone.ts": body(200),
    "test/store.test.ts": 'import { Store } from "../src";\nnew Store().add();\n'
  })
);

describe("readingPath", () => {
  it("starts at the front door, then the files others build on, and ends with a test", async () => {
    const { steps } = await readingPath(repo);
    expect(steps[0]).toMatchObject({ filePath: "src/index.ts", reason: "The way in: package.json points here" });
    expect(steps[1]).toMatchObject({ filePath: "src/store.ts", reason: "Used by 2 other files" });
    expect(steps[steps.length - 1]).toMatchObject({ filePath: "test/store.test.ts", reason: "Shows store.ts being used" });
  });

  it("never lists more than seven files or one that nothing connects to", async () => {
    const { steps } = await readingPath(repo);
    expect(steps.length).toBeLessThanOrEqual(7);
    expect(steps.map((s) => s.filePath)).not.toContain("src/alone.ts");
  });

  it("gives nothing for a repository without code", async () => {
    expect((await readingPath(new Map([["README.md", "# Notes"]]))).steps).toEqual([]);
  });
});
