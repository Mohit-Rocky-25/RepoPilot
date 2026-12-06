import { describe, it, expect } from "vitest";
import { extractAstSymbols } from "@/lib/astWorkerClient";

describe("AST Web Worker Symbol Extraction (Phase 3)", () => {
  it("extracts multi-line TypeScript signatures and ignores commented-out functions", async () => {
    const tsSource = `
import { z } from "zod";

// export function commentedOutRegexTrap(x: string): void {}
/*
export class FakeCommentClass {
  ghost() {}
}
*/

export interface AuthConfig {
  token: string;
}

export type Mode = "strict" | "fuzzy";

export async function verifyUserSession(
  userId: string,
  options: {
    strict: boolean;
  }
): Promise<boolean> {
  return Boolean(userId && options.strict);
}
`;

    const symbols = await extractAstSymbols("src/auth/session.ts", tsSource);
    const names = symbols.map((s) => `${s.kind}:${s.name}`);

    expect(names).toContain("import:zod");
    expect(names).toContain("interface:AuthConfig");
    expect(names).toContain("type:Mode");
    expect(names).toContain("function:verifyUserSession");
    expect(names).not.toContain("function:commentedOutRegexTrap");
    expect(names).not.toContain("class:FakeCommentClass");
    expect(names).not.toContain("method:ghost");

    const fn = symbols.find((s) => s.name === "verifyUserSession");
    expect(fn?.parser).toBe("tree-sitter-ast");
    expect(fn?.startLine).toBe(17);
    expect(fn?.endLine).toBe(24);
  });

  it("extracts nested Python classes, decorators, and methods while ignoring comments", async () => {
    const pySource = `
# def commented_out_python_fn():
#     pass

from dataclasses import dataclass

@dataclass
class OuterPipeline:
    class InnerStage:
        def run(self, payload: dict) -> int:
            return len(payload)

    @staticmethod
    def validate(data: list[str]) -> bool:
        return len(data) > 0
`;

    const symbols = await extractAstSymbols("engine/pipeline.py", pySource);
    const names = symbols.map((s) => `${s.kind}:${s.name}`);

    expect(names).toContain("class:OuterPipeline");
    expect(names).toContain("class:InnerStage");
    expect(names).toContain("method:run");
    expect(names).toContain("method:validate");
    expect(names).not.toContain("function:commented_out_python_fn");
    expect(symbols.every((s) => s.parser === "tree-sitter-ast")).toBe(true);
  });

  it("falls back cleanly to lexical parser for unsupported extensions like Go", async () => {
    const goSource = `
package main

func HandleHealth(port int) string {
    return "ok"
}
`;
    const symbols = await extractAstSymbols("cmd/server.go", goSource);
    expect(symbols.length).toBeGreaterThanOrEqual(1);
    expect(symbols[0]?.name).toBe("HandleHealth");
    expect(symbols[0]?.parser).toBe("lexical");
  });
});
