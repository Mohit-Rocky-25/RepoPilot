import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const contents = new Map(
  Object.entries({
    "package.json": '{"main":"src/index.ts"}',
    "src/index.ts": 'export * from "./price";\n',
    "src/price.ts": "export function applyDiscount(total: number) {\n  return total * 0.9;\n}\n",
    "src/cart.ts": 'import { applyDiscount } from "./price";\nexport const total = () => applyDiscount(10);\n',
    "test/price.test.ts": 'import { applyDiscount } from "../src/price";\napplyDiscount(1);\n'
  })
);
vi.mock("@/lib/serverRepository", async (original) => ({
  ...(await original<typeof import("@/lib/serverRepository")>()),
  readRepository: vi.fn(async (_req: unknown, { owner, repo }: { owner: string; repo: string }) => ({
    owner, repo, sha: "abc1234", contents, partial: false,
    tree: Array.from(contents.keys(), (path) => ({ path, type: "blob", size: 1, isBinary: false }))
  }))
}));
import { GET, POST } from "@/app/api/mcp/route";

const send = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest("https://site.test/api/mcp", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { host: "site.test", ...headers } }));
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { repository: "acme/shop", ...args } } });
  const { result, error } = await res.json();
  return { text: result?.content[0].text as string, isError: result?.isError, error };
};

describe("/api/mcp", () => {
  beforeEach(() => vi.clearAllMocks());

  it("agrees on a version the client asked for, or offers its newest", async () => {
    const init = async (protocolVersion: string) =>
      (await (await send({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: { name: "t", version: "1" } } })).json()).result;
    expect(await init("2025-06-18")).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "repopilot" } });
    expect((await init("1999-01-01")).protocolVersion).toBe("2025-11-25");
  });

  it("follows the transport rules", async () => {
    expect((await send({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    expect((await GET()).status).toBe(405);
    expect((await send({ jsonrpc: "2.0", id: 1, method: "ping" }, { "mcp-protocol-version": "1999-01-01" })).status).toBe(400);
    expect((await send({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin: "https://evil.test" })).status).toBe(403);
    expect((await (await send("{nope")).json()).error.code).toBe(-32700);
    expect((await (await send({ jsonrpc: "2.0", id: 1, method: "nope" })).json()).error.code).toBe(-32601);
  });

  it("lists read-only tools with a schema each", async () => {
    const { tools } = (await (await send({ jsonrpc: "2.0", id: 1, method: "tools/list" })).json()).result;
    expect(tools.map((t: { name: string }) => t.name)).toEqual(["search_code", "find_definition", "what_depends_on", "where_to_start", "files_for_issue"]);
    for (const t of tools) expect(t).toMatchObject({ inputSchema: { type: "object", required: expect.arrayContaining(["repository"]) }, annotations: { readOnlyHint: true } });
  });

  it("answers with links to the exact commit", async () => {
    const definition = await call("find_definition", { name: "applyDiscount" });
    expect(definition.text).toContain("https://github.com/acme/shop/blob/abc1234/src/price.ts#L1");
    expect(definition.text).toContain("src/cart.ts:2");
    expect((await call("search_code", { query: "applyDiscount" })).text).toContain("src/price.ts");
    const impact = await call("what_depends_on", { file: "src/price.ts" });
    expect(impact.text).toMatch(/src\/cart\.ts[\s\S]*test\/price\.test\.ts/);
    expect((await call("where_to_start", {})).text).toContain("1. src/index.ts");
  });

  it("tells the agent what went wrong instead of failing", async () => {
    expect(await call("what_depends_on", { file: "src/none.ts" })).toMatchObject({ isError: true, text: expect.stringContaining("src/none.ts") });
    expect(await call("search_code", {})).toMatchObject({ isError: true });
    expect((await call("nope", {})).error.code).toBe(-32602);
  });
});
