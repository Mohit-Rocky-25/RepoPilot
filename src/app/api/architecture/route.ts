import { NextRequest, NextResponse } from "next/server";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  sanitizeErrorMessage
} from "@/lib/security";
import { enforceRateLimit } from "@/lib/rateLimiter";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";

const ROOT_MANIFEST_NAMES = new Set([
  "package.json",
  "cargo.toml",
  "pyproject.toml",
  "go.mod",
  "go.work",
  "requirements.txt",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "pnpm-workspace.yaml",
  "lerna.json",
  "turbo.json",
  "nx.json"
]);

const PRIMARY_MANIFEST_PRIORITY = [
  "package.json",
  "cargo.toml",
  "pyproject.toml",
  "go.mod",
  "requirements.txt",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts"
];

// A cold instance downloads and parses the whole archive first
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    // 1. IP Rate Limiting (60 req/min)
    const rateCheck = await enforceRateLimit(req, "general");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const body = await req.json();
    const { owner, repo, sha } = body;

    // 2. Strict Input Validation
    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid repository identifier. Owner and repo must be valid alphanumeric names." },
        { status: 400 }
      );
    }

    if (sha && !validateGitRevision(sha)) {
      return NextResponse.json(
        { error: "Invalid git revision or commit SHA format." },
        { status: 400 }
      );
    }

    const targetSha = sha || "HEAD";
    const { client } = await createServerGitHubClient(req);
    const tree = await client.fetchTree(owner, repo, targetSha);

    // Select root manifests + shallow workspace manifests (up to 5 total)
    const rootManifests = tree.filter(
      (f) => !f.path.includes("/") && ROOT_MANIFEST_NAMES.has(f.path.toLowerCase())
    );
    const workspaceManifests = tree
      .filter((f) => {
        const parts = f.path.split("/");
        if (parts.length < 2 || parts.length > 3) return false;
        const base = parts[parts.length - 1].toLowerCase();
        return PRIMARY_MANIFEST_PRIORITY.includes(base);
      })
      .slice(0, 4);

    const candidates = [...rootManifests, ...workspaceManifests].slice(0, 5);
    const extraManifests: Record<string, string> = {};

    await Promise.allSettled(
      candidates.map(async (manifestFile) => {
        try {
          const content = await client.fetchFileContent(
            owner,
            repo,
            targetSha,
            manifestFile.path
          );
          extraManifests[manifestFile.path] = content;
        } catch {
          // Continue even if an individual manifest retrieval fails
        }
      })
    );

    let primaryManifestPath: string | undefined;
    for (const candidateName of PRIMARY_MANIFEST_PRIORITY) {
      const exactRoot = Object.keys(extraManifests).find(
        (p) => p.toLowerCase() === candidateName
      );
      if (exactRoot) {
        primaryManifestPath = exactRoot;
        break;
      }
    }
    if (!primaryManifestPath) {
      primaryManifestPath = Object.keys(extraManifests)[0];
    }

    const manifestContent = primaryManifestPath ? extraManifests[primaryManifestPath] : undefined;

    // The archive is already unpacked in memory; attach text so imports can be parsed.
    const contents = client.getCachedContents(owner, repo, targetSha);
    const treeWithText = contents
      ? tree.map((f) => (contents.has(f.path) ? { ...f, content: contents.get(f.path) } : f))
      : tree;

    const summary = ArchitectureAnalyzer.analyze(treeWithText, manifestContent, extraManifests);
    const graph = ArchitectureAnalyzer.generateGraph(treeWithText, `${owner}/${repo}`);

    return NextResponse.json({
      success: true,
      summary,
      graph,
      rateLimit: client.lastRateLimit
    });
  } catch (error: any) {
    const status =
      typeof error?.status === "number" && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    return NextResponse.json(
      { error: sanitizeErrorMessage(error?.message, "Architecture analysis failed.") },
      { status }
    );
  }
}
