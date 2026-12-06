export function buildGitHubAuthHeader(
  githubAccessToken?: string | null,
  oauthId?: string,
  oauthSecret?: string
): string | undefined {
  if (githubAccessToken && githubAccessToken.trim()) {
    return `Bearer ${githubAccessToken.trim()}`;
  }
  const clientId = (oauthId || "").trim();
  const clientSecret = (oauthSecret || "").trim();
  if (clientId && clientSecret) {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    return `Basic ${basic}`;
  }
  return undefined;
}
