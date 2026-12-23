import type { GuideIssue } from "@/lib/githubIssue";
import type { IssueGuide, IssueGuideFile } from "@/lib/issueGuide";

export interface GuideResponse {
  owner: string;
  repo: string;
  sha: string;
  issue: Omit<GuideIssue, "body">;
  guide: IssueGuide;
  /** True when the repository has more files than were read. */
  partial: boolean;
}

export function githubLineUrl(
  { owner, repo, sha }: Pick<GuideResponse, "owner" | "repo" | "sha">,
  file: Pick<IssueGuideFile, "filePath" | "startLine" | "endLine" | "focusLine">
): string {
  const path = file.filePath.split("/").map(encodeURIComponent).join("/");
  const lines = file.focusLine ? `L${file.focusLine}` : `L${file.startLine}-L${file.endLine}`;
  return `https://github.com/${owner}/${repo}/blob/${sha}/${path}#${lines}`;
}

export function guideToMarkdown(response: GuideResponse): string {
  const { owner, repo, sha, issue, guide } = response;
  const out = [`[${owner}/${repo}#${issue.number}](${issue.url}): ${issue.title}`, ""];
  if (guide.confidence === "none") {
    out.push("The issue names no code, file, error or message that appears in this repository.");
    return out.join("\n");
  }
  out.push(`Files to look at, from commit ${sha.slice(0, 7)}:`, "");
  guide.files.forEach((file, i) => {
    const symbol = file.symbolName ? `, \`${file.symbolName}\`` : "";
    out.push(`${i + 1}. [${file.filePath}](${githubLineUrl(response, file)})${symbol}`);
    for (const reason of file.reasons) out.push(`   - ${reason}`);
  });
  if (guide.tests.length > 0) out.push("", "Tests that cover them:", "", ...guide.tests.map((t) => `- ${t}`));
  return out.join("\n");
}
