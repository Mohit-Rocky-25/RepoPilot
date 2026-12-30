/**
 * The secret that signs and reads session cookies. In production there is no default: a secret
 * that is in the source code would let anybody sign a cookie, so sign-in stays off until one is set.
 */
export function authSecret(): string | undefined {
  const configured = process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (configured) return configured;
  // `next build` runs without secrets
  const isBuild = process.env.NEXT_PHASE === "phase-production-build";
  return process.env.NODE_ENV === "production" || isBuild ? undefined : "repopilot-local-dev-only-secret";
}
