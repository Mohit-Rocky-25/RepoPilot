import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const contents = new Map([
  ["src/add.ts", "export function add(a: number) {\n  return a;\n}\n"],
  ["src/app.ts", 'import { add } from "./add";\nadd(1);\n']
]);
const client = {
  resolveRevision: vi.fn(async () => ({ commitSha: "abc1234" })),
  fetchTree: vi.fn(async () => []),
  getCachedContents: vi.fn((): Map<string, string> | null => contents)
};
vi.mock("@/lib/resolveServerGitHubAuth", () => ({ createServerGitHubClient: async () => ({ client }) }));

import { POST } from "@/app/api/symbols/lookup/route";

const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/symbols/lookup", { method: "POST", body: JSON.stringify(body) }));
const valid = { owner: "acme", repo: "shop", sha: "abc1234", file: "src/app.ts", line: 2, column: 1 };

describe("POST /api/symbols/lookup", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the definition and uses of the name at a position", async () => {
    const res = await post(valid);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      sha: "abc1234",
      symbol: { name: "add", certain: true, definitions: [{ filePath: "src/add.ts", line: 1 }], uses: [{ line: 1 }, { line: 2 }] }
    });
    expect(client.resolveRevision).not.toHaveBeenCalled();
  });

  it("returns no symbol where there is no name", async () => {
    expect(await (await post({ ...valid, column: 5 })).json()).toMatchObject({ symbol: null });
  });

  it("rejects bad input before anything is downloaded", async () => {
    for (const bad of [{ owner: "../x" }, { file: "../../etc/passwd" }, { line: 0 }, { column: "1" }, { sha: "a..b" }]) {
      expect((await post({ ...valid, ...bad })).status).toBe(400);
    }
    expect(client.fetchTree).not.toHaveBeenCalled();
  });

  it("says when the repository or file could not be read", async () => {
    expect((await post({ ...valid, file: "src/none.ts" })).status).toBe(404);
    client.getCachedContents.mockReturnValueOnce(null);
    expect((await post(valid)).status).toBe(413);
  });
});
