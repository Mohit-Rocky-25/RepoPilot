/** Text files above this size are listed but their content is not indexed. */
export const MAX_TEXT_FILE_BYTES = 512 * 1024;
export const MAX_REPO_FILES = 1500;

const CODE_FILE =
  /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|py|go|rs|java|kt|kts|cs|rb|php|swift|scala|c|cc|cpp|cxx|h|hpp|vue|svelte|sql|sh)$/i;
const TEST_FILE =
  /^testing\/|(^|\/)(tests?|__tests__|__mocks__|specs?|e2e|testdata|fixtures?)\/|(_test\.(go|py)|\.(test|spec)\.[a-z0-9]+)$|(^|\/)(test_[^/]+|conftest)\.py$/i;
const SUPPORT_FILE = /(^|\/)(examples?|demos?|playgrounds?|benchmarks?|docs?)\//i;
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

const TEST_CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kts?|rb|php|cs)$/i;
/** Test helpers and data are not something to run. */
const NOT_A_TEST = /(^|\/)(conftest\.py|__init__\.py|fixtures?\/.*|testdata\/.*|__mocks__\/.*|(setup|helpers?|utils?|support)\.\w+)$/i;

/** A test that can be run by itself, as opposed to the helpers and data next to it. */
export const isTestFile = (path: string): boolean =>
  filePriority(path) === 2 &&
  TEST_CODE.test(path) &&
  !NOT_A_TEST.test(path) &&
  // pytest only collects these names; other Python files in a test folder are data for them
  (path.endsWith(".py") ? /(^|\/)(test_[^/]*|[^/]*_tests?|tests?)\.py$/.test(path) : /test|spec|e2e/i.test(path));

/**
 * Applies a file cap by dropping the least useful files first. The original order is kept,
 * so results do not depend on where a folder falls in the alphabet.
 */
export function selectWithinCap<T extends { path: string; isBinary?: boolean }>(
  items: T[],
  cap: number
): { kept: T[]; dropped: number } {
  if (items.length <= cap) return { kept: items, dropped: 0 };
  const buckets = [0, 0, 0, 0, 0];
  // Real tests go before test data, docs and examples
  const priorities = items.map((item) => {
    const priority = filePriority(item.path, item.isBinary);
    return priority < 2 || (priority === 2 && isTestFile(item.path)) ? priority : priority + 1;
  });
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
