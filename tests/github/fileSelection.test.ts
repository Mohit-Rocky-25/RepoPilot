import { describe, it, expect } from "vitest";
import { filePriority, selectWithinCap } from "@repopilot/github";

const paths = (prefix: string, n: number, ext: string) =>
  Array.from({ length: n }, (_, i) => ({ path: `${prefix}/f${i}.${ext}` }));

describe("selectWithinCap", () => {
  it("keeps late source files when early translations would fill the cap", () => {
    const items = [
      ...paths("django/contrib/admin/locale/fr", 50, "po"),
      { path: "django/db/models/query.py" },
      ...paths("tests/queries", 50, "py")
    ];
    const { kept, dropped } = selectWithinCap(items, 10);
    expect(kept).toHaveLength(10);
    expect(dropped).toBe(91);
    expect(kept.map((k) => k.path)).toContain("django/db/models/query.py");
    expect(kept.some((k) => k.path.endsWith(".po"))).toBe(false);
  });

  it("keeps real tests before test data and playgrounds", () => {
    const items = [
      ...paths("tests/functional", 20, "py"),
      ...paths("playground/css", 20, "ts"),
      { path: "tests/checkers/test_names.py" },
      { path: "packages/app/src/node/build.spec.ts" },
      { path: "src/a.py" }
    ];
    expect(selectWithinCap(items, 3).kept.map((k) => k.path)).toEqual([
      "tests/checkers/test_names.py",
      "packages/app/src/node/build.spec.ts",
      "src/a.py"
    ]);
  });

  it("keeps everything, in order, when the repository fits", () => {
    const items = [{ path: "z.py" }, { path: "a.md" }];
    expect(selectWithinCap(items, 10)).toEqual({ kept: items, dropped: 0 });
  });

  it("ranks source above manifests, tests and generated files", () => {
    expect(["src/a.ts", "package.json", "src/a.test.ts", "pnpm-lock.yaml"].map((p) => filePriority(p))).toEqual([0, 1, 2, 3]);
  });

  it("treats vendored libraries as low value and a top-level testing folder as tests", () => {
    expect(["app/_vendor/six.py", "web/static/jquery-3.5.1.js", "testing/python/approx.py"].map((p) => filePriority(p))).toEqual([3, 3, 2]);
    expect(filePriority("numpy/testing/utils.py")).toBe(0);
    expect(filePriority("packages/core/src/jquery.ts")).toBe(0);
  });
});
