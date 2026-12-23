"use client";

import { useEffect, useRef } from "react";
import { useRepository } from "@/context/RepositoryContext";
import { validateGitHubOwner, validateGitHubRepo, validateGitRevision } from "@/lib/validators";

/** The repository named in this page's address, if any. */
function linkedRepository(): { owner: string; repo: string; sha?: string } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const [owner, repo, sha] = ["owner", "repo", "sha"].map((name) => params.get(name) ?? undefined);
  if (!owner || !repo || !validateGitHubOwner(owner) || !validateGitHubRepo(repo) || !validateGitRevision(sha)) return null;
  return { owner, repo, sha };
}

/**
 * Opens the repository from a shared link in place of the current one. Returns false while
 * a link to another repository is still being opened.
 */
export function useLinkedRepository(): boolean {
  const { currentRepo, saveRecentRepo } = useRepository();
  const linked = linkedRepository();
  const opened = useRef("");
  const key = linked ? `${linked.owner}/${linked.repo}@${linked.sha ?? ""}` : "";

  const sameRepository = Boolean(linked && currentRepo?.owner === linked.owner && currentRepo.repo === linked.repo);
  // A branch or tag turns into a commit once it is loaded, so the two are not compared again
  const sameRevision = Boolean(linked && (!linked.sha || currentRepo?.selectedRevision?.startsWith(linked.sha) || opened.current === key));
  const isOpen = !linked || (sameRepository && sameRevision);

  useEffect(() => {
    if (!linked || isOpen) return;
    opened.current = key;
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
  }, [isOpen, key, saveRecentRepo]);

  return isOpen;
}
