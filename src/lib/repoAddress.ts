import { validateFilePath, validateGitHubOwner, validateGitHubRepo, validateGitRevision } from "@/lib/validators";

/** First parts of this site's own addresses, which are never a GitHub account here. */
const OWN_PAGES = new Set([
  "api", "architecture", "assistant", "debugging", "docs", "explore", "forbidden", "issues", "login", "pulls", "saved", "search", "settings", "wasm", "_next"
]);

/** The page for a GitHub address with only the site name replaced, or null when it is not one. */
export function pageForAddress(owner: string, repo: string, rest: string[]): string | null {
  if (OWN_PAGES.has(owner.toLowerCase()) || !validateGitHubOwner(owner) || !validateGitHubRepo(repo) || /^\.+$/.test(repo)) return null;
  const [kind, id, ...path] = rest;
  const isNumber = /^\d+$/.test(id ?? "");
  if (kind === "issues" && isNumber) return `/issues?${new URLSearchParams({ issue: `${owner}/${repo}#${id}` })}`;
  if (kind === "pull" && isNumber) return `/pulls?${new URLSearchParams({ pull: `${owner}/${repo}#${id}` })}`;
  const params = new URLSearchParams({ owner, repo });
  if ((kind === "blob" || kind === "tree") && id && validateGitRevision(id)) {
    params.set("sha", id);
    const file = path.join("/");
    if (file && validateFilePath(file)) params.set(kind === "blob" ? "file" : "dir", file);
  }
  return `/explore?${params}`;
}

/** Search answers names and words; this tells when somebody asked something instead. */
export function looksLikeQuestion(text: string): boolean {
  const words = text.trim().split(/\s+/);
  if (words.length < 3) return false;
  return (
    /[a-z]\?$/i.test(text.trim()) ||
    /^(how|why|what|where|when|which|who|does|do|is|are|can|should|explain|describe|show me|tell me)$/i.test(words[0]) ||
    /^(show|tell) me\b/i.test(text)
  );
}
