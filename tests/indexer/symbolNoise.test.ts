import { describe, it, expect } from "vitest";
import { extractSymbols } from "@repopilot/indexer";

describe("TypeScript symbols", () => {
  it("lists each function once and skips local variables and destructuring", async () => {
    const symbols = await extractSymbols(
      "hook.ts",
      `export const LIMIT = 3;
export const useThing = () => {
  const { data, error } = load();
  const local = data + 1;
  const refresh = useCallback(() => {
    const inner = () => local;
    return inner();
  }, []);
  return refresh;
};`,
      "TypeScript"
    );
    expect(symbols.map((s) => `${s.kind} ${s.name}`)).toEqual([
      "constant LIMIT",
      "function useThing",
      "function refresh",
      "function inner"
    ]);
  });
});
