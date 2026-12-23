import { describe, expect, it } from "vitest";
import { tokenize } from "@/lib/codeTokens";

const names = (line: string, file?: string) =>
  tokenize(line, file)
    .filter((t) => t.name)
    .map((t) => `${t.text}@${t.column}`);

describe("tokenize", () => {
  it("keeps every character, in order", () => {
    const line = '  const total = add(items, 1); // "sum" of a_b';
    expect(tokenize(line).map((t) => t.text).join("")).toBe(line);
  });

  it("marks names with their 1-based column, and nothing inside strings, comments or numbers", () => {
    expect(names('  const total = add(items, "x y", 0x1f); // later')).toEqual(["total@9", "add@17", "items@21"]);
  });

  it("treats words that are only sometimes keywords as names where they are used as names", () => {
    expect(names("app.use(match(type))", "a.js")).toEqual(["app@1", "use@5", "match@9"]);
    expect(names("if (ready) return from.map(x)", "a.ts")).toEqual(["ready@5", "map@24", "x@28"]);
  });

  it("starts a comment at # only where the language does", () => {
    expect(names("this.#count = next", "a.ts")).toEqual(["#count@6", "next@15"]);
    expect(names("count = 1  # next", "a.py")).toEqual(["count@1"]);
    expect(names("half = a // b", "a.py")).toEqual(["half@1", "a@8", "b@13"]);
  });
});
