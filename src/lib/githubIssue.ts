import { GitHubApiError } from "@repopilot/github";

export interface GuideIssue {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  url: string;
  labels: string[];
  assignees: string[];
  /** Open pull requests in the same repository that mention the issue; null when GitHub did not tell us. */
  openPullRequests: { number: number; title: string; url: string }[] | null;
}

interface TimelineEvent {
  event?: string;
  source?: {
    issue?: {
      number: number;
      state: string;
      title: string;
      html_url: string;
      pull_request?: unknown;
      repository?: { full_name?: string };
    };
  };
}

const API = "https://api.github.com";
const TIMEOUT_MS = 10_000;

export async function fetchIssue(
  owner: string,
  repo: string,
  number: number,
  headers: Record<string, string>
): Promise<GuideIssue> {
  const base = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}`;
  const request = (url: string) =>
    fetch(url, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "RepoPilot-OSS-Client/1.1", ...headers },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });

  const [res, timelineRes] = await Promise.all([
    request(base),
    request(`${base}/timeline?per_page=100`).catch(() => null)
  ]);
  if (res.status === 403 || res.status === 429) {
    throw new GitHubApiError("GitHub's request limit is used up. Sign in or add a token in Settings, then try again.", 429, "RATE_LIMIT");
  }
  if (res.status === 404 || res.status === 410) {
    throw new GitHubApiError(`There is no issue #${number} in ${owner}/${repo} that this site can read.`, 404, "NOT_FOUND");
  }
  if (!res.ok) throw new GitHubApiError(`GitHub could not return issue #${number}.`, res.status);

  const issue = await res.json();
  if (issue.pull_request) {
    throw new GitHubApiError(`#${number} is a pull request, not an issue. Paste a link to an issue.`, 400, "IS_PULL_REQUEST");
  }

  let openPullRequests: GuideIssue["openPullRequests"] = null;
  if (timelineRes?.ok) {
    const events = (await timelineRes.json()) as TimelineEvent[];
    const fullName = `${owner}/${repo}`.toLowerCase();
    openPullRequests = events
      .filter((e) => e.event === "cross-referenced")
      .flatMap((e) => e.source?.issue ?? [])
      .filter((pr) => pr.pull_request && pr.state === "open" && pr.repository?.full_name?.toLowerCase() === fullName)
      .map((pr) => ({ number: pr.number, title: pr.title, url: pr.html_url }));
  }

  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? "",
    state: issue.state === "closed" ? "closed" : "open",
    url: issue.html_url,
    labels: (issue.labels ?? []).map((l: string | { name: string }) => (typeof l === "string" ? l : l.name)),
    assignees: (issue.assignees ?? []).map((a: { login: string }) => a.login),
    openPullRequests
  };
}
