import type { RepositoryReference } from "@repopilot/core";

/** Public repository used by every "try it" button. Always loaded live from this commit. */
export const DEMO_REPO: RepositoryReference & { selectedRevision: string } = {
  owner: "vercel",
  repo: "swr",
  fullName: "vercel/swr",
  url: "https://github.com/vercel/swr",
  defaultBranch: "main",
  selectedRevision: "8148ef012fd5b317d1e8ec2da4b2ca0673f63c0f",
  visibility: "public",
  isLocal: false
};
