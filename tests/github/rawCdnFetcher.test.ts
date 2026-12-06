import { describe, it, expect, vi } from "vitest";
import {
  filterIngestionTree,
  buildRawGitHubUrl,
  RawCdnFetchQueue,
  TieredRepoLoader,
  isTier1File,
  MAX_INGEST_FILE_BYTES
} from "@/lib/rawCdnFetcher";
import type { RepositoryFile } from "@repopilot/core";

describe("rawCdnFetcher (Phase 2)", () => {
  it("filters out binaries, images, lockfiles, node_modules, .git, and >500KB files", () => {
    const input: Pick<RepositoryFile, "path" | "size" | "isBinary">[] = [
      { path: "src/index.ts", size: 1200, isBinary: false },
      { path: "package.json", size: 600, isBinary: false },
      { path: "package-lock.json", size: 120000, isBinary: false },
      { path: "yarn.lock", size: 80000, isBinary: false },
      { path: "node_modules/react/index.js", size: 500, isBinary: false },
      { path: ".git/HEAD", size: 40, isBinary: false },
      { path: "assets/logo.png", size: 4000, isBinary: false },
      { path: "assets/archive.bin", size: 200, isBinary: true },
      { path: "data/huge.json", size: MAX_INGEST_FILE_BYTES + 1, isBinary: false }
    ];

    const filtered = filterIngestionTree(input);
    expect(filtered.map((f) => f.path)).toEqual(["src/index.ts", "package.json"]);
  });

  it("identifies Tier 1 manifests and entry points", () => {
    expect(isTier1File("package.json")).toBe(true);
    expect(isTier1File("pyproject.toml")).toBe(true);
    expect(isTier1File("README.md")).toBe(true);
    expect(isTier1File("src/index.ts")).toBe(true);
    expect(isTier1File("src/utils/helper.ts")).toBe(false);
  });

  it("builds encoded raw.githubusercontent.com URLs", () => {
    expect(buildRawGitHubUrl("vercel", "swr", "abc123", "src/core/use-swr.ts")).toBe(
      "https://raw.githubusercontent.com/vercel/swr/abc123/src/core/use-swr.ts"
    );
  });

  it("enforces max 10 concurrent requests and backs off on HTTP 429", async () => {
    let inFlight = 0;
    let maxSeen = 0;
    const attempts = new Map<string, number>();
    const sleeps: number[] = [];

    const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
      inFlight += 1;
      maxSeen = Math.max(maxSeen, inFlight);
      const key = String(url);
      const count = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, count);

      await new Promise((r) => setTimeout(r, 10));
      inFlight -= 1;

      if (key.endsWith("f0.ts") && count <= 2) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(`// content for ${key}`, { status: 200 });
    }) as unknown as typeof fetch;

    const queue = new RawCdnFetchQueue({
      maxConcurrency: 10,
      maxRetries: 3,
      baseBackoffMs: 50,
      fetchImpl: mockFetch,
      sleepImpl: async (ms) => {
        sleeps.push(ms);
      }
    });

    const paths = Array.from({ length: 18 }, (_, i) => `src/f${i}.ts`);
    const results = await queue.fetchBatch("vercel", "swr", "sha1", paths);

    expect(maxSeen).toBeLessThanOrEqual(10);
    expect(Object.keys(results)).toHaveLength(18);
    expect(sleeps).toEqual([50, 100]);
  });

  it("supports Tier 1 -> Tier 2 -> Tier 3 lazy loading", async () => {
    const fetchedOrder: string[] = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      fetchedOrder.push(s.split("/").pop() || s);
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const tree: RepositoryFile[] = [
      { path: "package.json", type: "blob", sha: "s1", size: 100, isBinary: false, language: "json" },
      { path: "src/utils.ts", type: "blob", sha: "s2", size: 100, isBinary: false, language: "typescript" },
      { path: "src/target.ts", type: "blob", sha: "s3", size: 100, isBinary: false, language: "typescript" }
    ];

    const loader = new TieredRepoLoader({ fetchImpl: mockFetch });
    await loader.loadTier1("vercel", "swr", "sha1", tree);
    expect(loader.getCachedContent("package.json")).toBe("ok");
    expect(loader.getCachedContent("src/target.ts")).toBeUndefined();

    await loader.prioritizePaths("vercel", "swr", "sha1", ["src/target.ts"]);
    expect(loader.getCachedContent("src/target.ts")).toBe("ok");

    await loader.trickleRemaining("vercel", "swr", "sha1", tree);
    expect(loader.getCachedContent("src/utils.ts")).toBe("ok");
  });
});
