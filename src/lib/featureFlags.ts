/**
 * Central Feature Flags Registry for RepoPilot
 *
 * Global Rule: Large or experimental features (GitHub App OAuth)
 * MUST ship behind feature flags, disabled by default.
 */

export const FEATURE_FLAGS = {
  /**
   * GitHub App OAuth 2.0 flow with PKCE & sessionStorage handoff.
   * Default: false (PAT in sessionStorage is the standard path).
   */
  ENABLE_GITHUB_APP_OAUTH:
    process.env.ENABLE_GITHUB_APP_OAUTH === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_GITHUB_APP_OAUTH === "true"
} as const;

export function isOAuthEnabled(): boolean {
  return Boolean(
    process.env.ENABLE_GITHUB_APP_OAUTH === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_GITHUB_APP_OAUTH === "true"
  );
}
