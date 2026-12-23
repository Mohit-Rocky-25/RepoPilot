export function parseIssueUrl(input: string): { owner: string; repo: string; number: number } | null {
  const value = input.trim();
  const m =
    value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)(?:[/?#].*)?$/i) ??
    value.match(/^([\w.-]+)\/([\w.-]+)#(\d+)$/);
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]) } : null;
}
