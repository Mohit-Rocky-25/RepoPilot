import { describe, expect, it, vi } from "vitest";
import type { RepositoryFile } from "@repopilot/core";
import { answerFromLocalFiles, filesForQuestion } from "@/lib/localAnswer";

const code: Record<string, string> = {
  "package.json": '{"name":"shop"}',
  "src/discount.ts": "export function applyDiscount(total: number) {\n  return total * 0.9;\n}\n",
  "src/cart.ts": 'import { applyDiscount } from "./discount";\nexport class Cart {\n  total() {\n    return applyDiscount(10);\n  }\n}\n',
  "src/secret.ts": "export const unrelated = 'nothing to see';\n"
};
const files = Object.entries(code).map(
  ([path, content]) => ({ path, content, size: content.length, type: "blob", isBinary: false, language: "TypeScript" }) as RepositoryFile
);
const base = { repoFullName: "local/shop", files, tokenBudget: 4000, learningMode: "learn" as const };

describe("answerFromLocalFiles", () => {
  it("answers with lines from the folder and makes no request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const answer = await answerFromLocalFiles({ ...base, question: "Where is applyDiscount defined?" });
    expect(answer.citations![0]).toMatchObject({ filePath: "src/discount.ts", commitSha: "LOCAL" });
    expect(answer).toMatchObject({ confidence: "high", modelUsed: "deterministic-knowledge-base" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("is not confident about a name that is not in the folder", async () => {
    const answer = await answerFromLocalFiles({ ...base, question: "Where is zebraMigration defined?" });
    expect(answer.confidence).not.toBe("high");
  });

  it("prepares a prompt for a model on this computer", async () => {
    const answer = await answerFromLocalFiles({ ...base, question: "How does Cart total work?", contextOnly: true });
    expect(answer.contextOnly).toBe(true);
    expect(answer.userPrompt).toContain("applyDiscount");
    expect(answer.fileContents!["src/cart.ts"]).toBe(code["src/cart.ts"]);
  });
});

describe("filesForQuestion", () => {
  it("picks only the files a cloud model needs", async () => {
    const chosen = await filesForQuestion({ ...base, question: "Where is applyDiscount defined?" });
    const withText = chosen.filter((f) => f.content).map((f) => f.path);
    expect(withText).toContain("src/discount.ts");
    expect(withText).not.toContain("src/secret.ts");
  });
});
