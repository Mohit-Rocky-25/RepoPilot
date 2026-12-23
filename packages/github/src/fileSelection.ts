/** Text files above this size are listed but their content is not indexed. */
export const MAX_TEXT_FILE_BYTES = 512 * 1024;
export const MAX_REPO_FILES = 1500;

const CODE_FILE =
  /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|py|go|rs|java|kt|kts|cs|rb|php|swift|scala|c|cc|cpp|cxx|h|hpp|vue|svelte|sql|sh)$/i;
const TEST_FILE =
  /^testing\/|(^|\/)(tests?|__tests__|__mocks__|specs?|e2e|testdata|fixtures?)\/|(_test\.(go|py)|\.(test|spec)\.[a-z0-9]+)$|(^|\/)(test_[^/]+|conftest)\.py$/i;
const SUPPORT_FILE = /(^|\/)(examples?|demos?|benchmarks?|docs?)\//i;
const LOW_VALUE_FILE =
  /(^|\/)(locale|locales|i18n|translations|snapshots?|__snapshots__)\/|\.(min\.(js|css)|lock|map|po|pot|snap)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|go\.sum)$/i;

const VENDORED_FILE =
  /(^|\/)(_?vendor(ed)?|third[_-]party|node_modules|extern|bower_components)\/|(^|\/)packages\/(urllib3|chardet|idna)\/|(^|\/)(jquery|bootstrap|underscore)[-.\d\w]*\.js$/i;

/** 0 = source, 1 = manifests, READMEs and config, 2 = tests, docs and examples, 3 = generated, vendored, binary, translations. */
export function filePriority(path: string, isBinary = false): 0 | 1 | 2 | 3 {
  if (isBinary || LOW_VALUE_FILE.test(path) || VENDORED_FILE.test(path)) return 3;
  if (TEST_FILE.test(path) || SUPPORT_FILE.test(path)) return 2;
  return CODE_FILE.test(path) ? 0 : 1;
}

/**
 * Applies a file cap by dropping the least useful files first. The original order is kept,
 * so results do not depend on where a folder falls in the alphabet.
 */
export function selectWithinCap<T extends { path: string; isBinary?: boolean }>(
  items: T[],
  cap: number
): { kept: T[]; dropped: number } {
  if (items.length <= cap) return { kept: items, dropped: 0 };
  const buckets = [0, 0, 0, 0];
  const priorities = items.map((item) => filePriority(item.path, item.isBinary));
  for (const p of priorities) buckets[p]++;
  let remaining = cap;
  const quota = buckets.map((count) => {
    const take = Math.min(count, remaining);
    remaining -= take;
    return take;
  });
  const kept = items.filter((_, i) => quota[priorities[i]]-- > 0);
  return { kept, dropped: items.length - kept.length };
}
