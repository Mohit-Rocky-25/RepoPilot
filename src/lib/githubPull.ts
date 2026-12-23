import { GitHubApiError } from "@repopilot/github";
import type { PullFile } from "@/lib/pullRequestReader";

export interface PullInfo {
  number: number;
  title: string;
  author: string;
  state: "open" | "closed" | "merged";
  url: string;
  baseSha: string;
  headSha: string;
  additions: number;
  deletions: number;
  changedFiles: number;
}

const TIMEOUT_MS = 10_000;
const PER_PAGE = 100;
/** GitHub lists at most 3,000 files; past this many a pull request is not something to read file by file. */
const MAX_PAGES = 3;

export async function fetchPull(
  owner: string,
  repo: string,
  number: number,
  headers: Record<string, string>
): Promise<{ pull: PullInfo; files: PullFile[] }> {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}`;
  const get = async (url: string) => {
    const res = await fetch(url, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "RepoPilot-OSS-Client/1.1", ...headers },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (res.status === 403 || res.status === 429) {
      throw new GitHubApiError("GitHub's request limit is used up. Sign in or add a token in Settings, then try again.", 429, "RATE_LIMIT");
    }
    if (res.status === 404) {
      throw new GitHubApiError(`There is no pull request #${number} in ${owner}/${repo} that this site can read.`, 404, "NOT_FOUND");
    }
    if (!res.ok) throw new GitHubApiError(`GitHub could not return pull request #${number}.`, res.status);
    return res.json();
  };

  const [data, first] = await Promise.all([get(base), get(`${base}/files?per_page=${PER_PAGE}`)]);
  const files: PullFile[] = first;
  for (let page = 2; page <= MAX_PAGES && files.length === (page - 1) * PER_PAGE; page++) {
    files.push(...(await get(`${base}/files?per_page=${PER_PAGE}&page=${page}`)));
  }
  return {
    pull: {
      number: data.number,
      title: data.title,
      author: data.user?.login ?? "ghost",
      state: data.merged ? "merged" : data.state === "closed" ? "closed" : "open",
      url: data.html_url,
      baseSha: data.base.sha,
      headSha: data.head.sha,
      additions: data.additions,
      deletions: data.deletions,
      changedFiles: data.changed_files
    },
    files
  };
}
