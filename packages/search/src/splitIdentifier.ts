/**
 * Splits identifiers across camelCase, PascalCase, snake_case, kebab-case, and digits.
 * E.g. "handleAuthCallback" -> ["handleauthcallback", "handle", "auth", "callback"]
 */
export function splitIdentifier(identifier: string): string[] {
  if (!identifier || typeof identifier !== "string") return [];
  const cleaned = identifier.trim();
  if (!cleaned) return [];
  const lowerOrig = cleaned.toLowerCase();

  // Split on camelCase/PascalCase boundaries, underscores, hyphens, dots, and digits
  const parts = cleaned
    .replace(/[-_.]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-zA-Z])([0-9])/g, "$1 $2")
    .replace(/([0-9])([a-zA-Z])/g, "$1 $2")
    .split(/\s+/)
    .map((p) => p.toLowerCase().trim())
    .filter((p) => p.length > 0);

  const tokenSet = new Set<string>();
  if (lowerOrig) tokenSet.add(lowerOrig);
  const noSep = lowerOrig.replace(/[-_.]+/g, "");
  if (noSep) tokenSet.add(noSep);

  for (const part of parts) {
    tokenSet.add(part);
  }

  return Array.from(tokenSet);
}
