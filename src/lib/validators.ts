/** Input checks that work in the browser as well as on the server. */

// Strict GitHub owner/repo identifier regex: alphanumeric, underscores, hyphens, periods (1-100 chars)
const GITHUB_NAME_REGEX = /^[a-zA-Z0-9_.-]{1,100}$/;

// Prohibited path traversal sequences and characters
const PATH_TRAVERSAL_REGEX = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

/**
 * Validates GitHub owner handle
 */
export function validateGitHubOwner(owner: unknown): boolean {
  if (typeof owner !== "string" || !owner.trim()) return false;
  const clean = owner.trim();
  if (clean === "." || clean === "..") return false;
  return GITHUB_NAME_REGEX.test(clean);
}

/**
 * Validates GitHub repository name
 */
export function validateGitHubRepo(repo: unknown): boolean {
  if (typeof repo !== "string" || !repo.trim()) return false;
  const clean = repo.trim();
  if (clean === "." || clean === "..") return false;
  return GITHUB_NAME_REGEX.test(clean);
}

/**
 * Validates Git commit SHA or revision ref
 */
export function validateGitRevision(sha: unknown): boolean {
  if (!sha) return true; // Optional, defaults to HEAD
  if (typeof sha !== "string") return false;
  const clean = sha.trim();
  // Validates standard SHA-1/SHA-256 hex or common branch names
  return /^[a-zA-Z0-9_./-]{1,64}$/.test(clean) && !clean.includes("..");
}

/**
 * Validates repository relative file path (prevents path traversal)
 */
export function validateFilePath(filePath: unknown): boolean {
  if (typeof filePath !== "string" || !filePath.trim()) return false;
  const clean = filePath.trim();

  // Block null bytes (literal or hex encoded %00)
  if (clean.includes("\0") || /%00/i.test(clean)) return false;

  // Block Windows drive letter absolute paths (e.g. C:\ or C:/)
  if (/^[a-zA-Z]:[/\\]/.test(clean)) return false;

  // Block leading slash, backslash, or UNC network paths (\\)
  if (clean.startsWith("/") || clean.startsWith("\\")) return false;

  // Repeatedly URL-decode up to 3 times to prevent double/nested URL-encoding bypasses (%252e%252e%252f)
  let decoded = clean;
  for (let i = 0; i < 3; i++) {
    try {
      const nextDecoded = decodeURIComponent(decoded);
      if (nextDecoded === decoded) break;
      decoded = nextDecoded;
    } catch {
      return false; // Malformed percent-encoding
    }
  }

  // Check again on decoded string
  if (
    decoded.includes("\0") ||
    /%00/i.test(decoded) ||
    decoded.startsWith("/") ||
    decoded.startsWith("\\") ||
    /^[a-zA-Z]:[/\\]/.test(decoded)
  ) {
    return false;
  }

  // Block directory traversal sequences: ../ or ..\ or .. alone
  if (
    PATH_TRAVERSAL_REGEX.test(clean) ||
    clean.includes("..") ||
    PATH_TRAVERSAL_REGEX.test(decoded) ||
    decoded.includes("..")
  ) {
    return false;
  }

  // Length limit (max 512 chars)
  if (clean.length > 512 || decoded.length > 512) return false;

  return true;
}
