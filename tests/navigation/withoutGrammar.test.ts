import { expect, it, vi } from "vitest";

vi.mock("@repopilot/indexer", async (original) => ({
  ...(await original<typeof import("@repopilot/indexer")>()),
  withSyntaxTree: async () => undefined
}));
import { lookupSymbol } from "@repopilot/navigation";

it("falls back to matching names when a grammar could not be loaded", async () => {
  const contents = new Map([
    ["add.go", "package calc\n\nfunc Add(a int) int {\n\treturn a\n}\n"],
    ["main.go", "package calc\n\nfunc Run() int {\n\treturn Add(1)\n}\n"]
  ]);
  expect(await lookupSymbol({ contents, filePath: "main.go", line: 4, column: 10 })).toMatchObject({
    name: "Add",
    certain: false,
    definitions: [{ filePath: "add.go", line: 3 }],
    possibleUses: [{ filePath: "main.go", line: 4 }]
  });
});
