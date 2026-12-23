"use client";

import { useEffect } from "react";
import { useRepository } from "@/context/RepositoryContext";
import { validateGitHubOwner, validateGitHubRepo, validateGitRevision } from "@/lib/validators";

/** The repository named in this page's address, if any. */
export function linkedRepository(): { owner: string; repo: string; sha?: string } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const [owner, repo, sha] = ["owner", "repo", "sha"].map((name) => params.get(name) ?? undefined);
  if (!owner || !repo || !validateGitHubOwner(owner) || !validateGitHubRepo(repo) || !validateGitRevision(sha)) return null;
  return { owner, repo, sha };
}

/** Opens the repository from a shared link in place of the current one. */
export function useLinkedRepository() {
  const { currentRepo, saveRecentRepo } = useRepository();
  const linked = linkedRepository();
  const isOpen =
    !linked ||
    (currentRepo?.owner === linked.owner && currentRepo.repo === linked.repo && (!linked.sha || currentRepo.selectedRevision === linked.sha));

  useEffect(() => {
    if (isOpen || !linked) return;
    saveRecentRepo({
      owner: linked.owner,
      repo: linked.repo,
      fullName: `${linked.owner}/${linked.repo}`,
      url: `https://github.com/${linked.owner}/${linked.repo}`,
      defaultBranch: "main",
      selectedRevision: linked.sha,
      stars: 0,
      forks: 0,
      openIssuesCount: 0
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, linked?.owner, linked?.repo, linked?.sha]);

  /** False while a link to another repository is still being opened. */
  return isOpen;
}
