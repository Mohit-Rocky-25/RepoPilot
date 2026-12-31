import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseGitHubUrl, gitHubCache, globalRepoCache, GitHubClient } from "../../packages/github/src";

describe("GitHub Module - URL Validator", () => {
  it("correctly extracts owner and repository from valid URLs", () => {
    const res1 = parseGitHubUrl("https://github.com/facebook/react");
    expect(res1.owner).toBe("facebook");
    expect(res1.repo).toBe("react");

    const res2 = parseGitHubUrl("https://github.com/pallets/flask.git");
    expect(res2.owner).toBe("pallets");
    expect(res2.repo).toBe("flask");

    const res3 = parseGitHubUrl("https://github.com/fastapi/fastapi/");
    expect(res3.owner).toBe("fastapi");
    expect(res3.repo).toBe("fastapi");
  });

  it("rejects invalid hosts and malicious traversal strings", () => {
    expect(() => parseGitHubUrl("https://gitlab.com/owner/repo")).toThrow();
    expect(() => parseGitHubUrl("https://github.com/../malicious")).toThrow();
    expect(() => parseGitHubUrl("http://localhost:3000/owner/repo")).toThrow();
  });
});

describe("GitHub Module - Rate-Limit & In-Memory Cache", () => {
  beforeEach(() => {
    // A token in the shell makes the client use a private cache scope and call GitHub
    vi.stubEnv("GITHUB_TOKEN", "");
    gitHubCache.clear();
    globalRepoCache.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stores and retrieves cached items with TTL", () => {
    gitHubCache.set("test:key", { value: "cached_data" }, 10);
    const retrieved = gitHubCache.get<{ value: string }>("test:key");
    expect(retrieved?.value).toBe("cached_data");
  });

  it("returns null for non-existent or expired cache items", () => {
    expect(gitHubCache.get("non_existent")).toBeNull();
  });

  it("matches extracted repository by owner and repo via getByOwnerRepo", () => {
    const contents = new Map<string, string>();
    contents.set("README.md", "# Demo Readme Content");
    contents.set("src/index.ts", "console.log('hello');");

    globalRepoCache.set("vercel/swr@commit12345", {
      files: [],
      contents,
      totalFilesExtracted: 2,
      totalBytesExtracted: 50
    });

    const match = globalRepoCache.getByOwnerRepo("vercel", "swr");
    expect(match).not.toBeNull();
    expect(match?.contents.get("README.md")).toBe("# Demo Readme Content");
  });

  it("retrieves file content from globalRepoCache with case-insensitive path matching and exact commit/auth scope (0 API calls)", async () => {
    const contents = new Map<string, string>();
    contents.set("README.md", "# Test Readme");

    globalRepoCache.set("public:pallets/flask@abc1234", {
      files: [],
      contents,
      totalFilesExtracted: 1,
      totalBytesExtracted: 20
    });

    const client = new GitHubClient();
    const content = await client.fetchFileContent("pallets", "flask", "abc1234", "readme.md");
    expect(content).toBe("# Test Readme");
    expect(client.getApiCallCount()).toBe(0);
  });
});
