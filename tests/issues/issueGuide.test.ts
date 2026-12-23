import { describe, expect, it } from "vitest";
import type { RepositoryFile } from "@repopilot/core";
import { buildIssueGuide, extractIssueSignals } from "@/lib/issueGuide";
import { parseIssueUrl } from "@/lib/issueUrl";

function repo(files: Record<string, string>) {
  const contents = new Map(Object.entries(files));
  const tree: RepositoryFile[] = Object.entries(files).map(([path, text]) => ({
    path,
    type: "blob",
    sha: "0000000",
    size: text.length,
    isBinary: false,
    language: path.endsWith(".py") ? "Python" : undefined
  }));
  return { contents, tree };
}

const shop = repo({
  "shop/__init__.py": "",
  "shop/cart.py":
    "from shop.pricing import apply_discount\n\n\nclass Cart:\n    def total(self):\n        return apply_discount(self.items)\n",
  "shop/pricing.py":
    "import decimal\n\n\ndef round_price(value):\n    return decimal.Decimal(value)\n\n\ndef apply_discount(items):\n    rate = items[0].rate\n    return sum(items) * rate\n",
  "shop/shipping.py": "def estimate_delivery(address):\n    return address.zone * 2\n",
  "shop/email.py": "def send_receipt(order):\n    return order.email\n",
  "tests/test_pricing.py":
    "from shop.pricing import apply_discount\n\n\ndef test_apply_discount():\n    assert apply_discount([]) == 0\n",
  "README.md": "# Shop\n\nA small shop with discounts, delivery and receipts.\n"
});

describe("extractIssueSignals", () => {
  const paths = Array.from(shop.contents.keys());

  it("maps trace frames to repository files, deepest call first", () => {
    const body = [
      "```",
      "Traceback (most recent call last):",
      '  File "/usr/lib/python3/site-packages/shop/cart.py", line 6, in total',
      "    return apply_discount(self.items)",
      '  File "/usr/lib/python3/site-packages/shop/pricing.py", line 9, in apply_discount',
      "    rate = items[0].rate",
      "IndexError: list index out of range",
      "```"
    ].join("\n");
    const { frames, errors } = extractIssueSignals("Crash", body, paths);
    expect(frames.map((f) => `${f.filePath}:${f.line}`)).toEqual(["shop/pricing.py:9", "shop/cart.py:6"]);
    expect(errors).toContain("IndexError: list index out of range");
  });

  it("resolves file paths and dotted module names written in the text", () => {
    const { paths: found } = extractIssueSignals(
      "Bug in shop/shipping.py",
      "Calling `shop.pricing.apply_discount` is wrong too.",
      paths
    );
    expect(found).toEqual(["shop/shipping.py", "shop/pricing.py"]);
  });

  it("does not resolve a bare file name that exists in several places", () => {
    const { paths: found } = extractIssueSignals("See __init__.py", "", ["a/__init__.py", "b/__init__.py"]);
    expect(found).toEqual([]);
  });

  it("collects code names but not ordinary words", () => {
    const { identifiers } = extractIssueSignals(
      "apply_discount fails for Cart",
      "The total is wrong. `estimate_delivery()` works.",
      paths
    );
    expect(identifiers).toEqual(expect.arrayContaining(["apply_discount", "estimate_delivery"]));
    expect(identifiers).not.toContain("wrong");
  });

  it("ignores template comments and links", () => {
    const { text } = extractIssueSignals("T", "<!-- search first -->Real text https://x.io/shop/email.py", paths);
    expect(text).not.toContain("search first");
    expect(text).not.toContain("x.io");
  });
});

describe("extractIssueSignals, issue templates", () => {
  it("drops template headings and the environment section, keeps what the person wrote", () => {
    const body = [
      "**Describe the bug**",
      "Receipts are sent twice.",
      "### Expected behavior",
      "One receipt.",
      "## Environment",
      "- OS: Linux pricing-host",
      "- Python version: 3.8"
    ].join("\n");
    const { text } = extractIssueSignals("Duplicate receipts", body, []);
    expect(text).toContain("Receipts are sent twice.");
    expect(text).toContain("One receipt.");
    expect(text).not.toMatch(/Describe the bug|Expected behavior|pricing-host|Python version/);
  });
});

describe("buildIssueGuide", () => {
  it("puts the file that defines the named function first, with its exact lines and a reason", async () => {
    const guide = await buildIssueGuide({
      title: "apply_discount returns the wrong total",
      body: "Calling `apply_discount` twice gives a different result.",
      ...shop
    });
    expect(guide.files[0]).toMatchObject({ filePath: "shop/pricing.py", startLine: 8, symbolName: "apply_discount" });
    expect(guide.files[0].reasons.join(" ")).toContain("apply_discount");
    expect(guide.files.length).toBeLessThanOrEqual(5);
  });

  it("starts at the crashing line when the issue has a stack trace", async () => {
    const guide = await buildIssueGuide({
      title: "Crash",
      body: 'Traceback (most recent call last):\n  File "shop/pricing.py", line 9, in apply_discount\nIndexError: list index out of range',
      ...shop
    });
    expect(guide.files[0].filePath).toBe("shop/pricing.py");
    expect(guide.files[0].focusLine).toBe(9);
    expect(guide.confidence).toBe("high");
  });

  it("mentions a file's trace lines once, in one reason", async () => {
    const guide = await buildIssueGuide({
      title: "Crash",
      body: 'Traceback (most recent call last):\n  File "shop/pricing.py", line 5, in round_price\n  File "shop/pricing.py", line 9, in apply_discount\nIndexError: list index out of range',
      ...shop
    });
    expect(guide.files[0].reasons.filter((r) => r.includes("stack trace"))).toEqual([
      "The stack trace passes through lines 9 and 5"
    ]);
  });

  it("lists tests separately so they never push source files out", async () => {
    const guide = await buildIssueGuide({ title: "apply_discount is wrong", body: "", ...shop });
    expect(guide.files.map((f) => f.filePath)).not.toContain("tests/test_pricing.py");
    expect(guide.tests).toContain("tests/test_pricing.py");
  });

  it("orders reading so a file comes after the files it depends on", async () => {
    const guide = await buildIssueGuide({
      title: "Cart total ignores apply_discount",
      body: "`Cart` and `apply_discount` disagree",
      ...shop
    });
    const order = guide.readingOrder;
    expect(order.indexOf("shop/pricing.py")).toBeLessThan(order.indexOf("shop/cart.py"));
    expect([...order].sort()).toEqual(guide.files.map((f) => f.filePath).sort());
  });

  it("finds the file that prints a quoted message", async () => {
    const files = {
      "app/tables.py": "def number(node):\n    log.warning('no number is assigned for table: %s', node)\n",
      "app/builds.py":
        "def build_latex():\n    '''Build latex documentation tables with numbers and a warning for a table'''\n    return build\n"
    };
    const guide = await buildIssueGuide({
      title: "Upgrade started generating warnings in latex documentation build",
      body: "`WARNING: no number is assigned for table:`",
      ...repo(files)
    });
    expect(guide.files[0].filePath).toBe("app/tables.py");
    expect(guide.files[0].reasons.join(" ")).toContain("no number is assigned for table");
  });

  it("never suggests bundled third-party code", async () => {
    const guide = await buildIssueGuide({
      title: "estimate_delivery ajax animation broken",
      body: "",
      ...repo({
        "shop/shipping.py": "def estimate_delivery(address):\n    return address.zone * 2\n",
        "shop/static/jquery-3.5.1.js": "function animation(ajax) { return ajax; }\n",
        "shop/_vendor/ajax.py": "def animation(ajax):\n    return ajax\n"
      })
    });
    expect(guide.files.map((f) => f.filePath)).toEqual(["shop/shipping.py"]);
  });

  it("does not treat the project's own name as a hint", async () => {
    const guide = await buildIssueGuide({
      title: "Shop delivery estimate is wrong",
      body: "Since the last Shop release the delivery estimate is doubled",
      ...repo({ ...Object.fromEntries(shop.contents), "shop/main.py": "class Shop:\n    pass\n" })
    });
    expect(guide.files[0].filePath).toBe("shop/shipping.py");
  });

  it("says there is not enough evidence when the report is about something else", async () => {
    const guide = await buildIssueGuide({
      title: "App crashes when I click the login button",
      body: "On my iPhone the app closes when I tap login. The order of the screens looks right.",
      ...shop
    });
    expect(guide.confidence).toBe("none");
    expect(guide.files).toEqual([]);
  });

  it("is only highly confident when one file stands out", async () => {
    const copies = repo({
      "a/tax.py": "def compute_tax(order):\n    return order.total * 0.2\n",
      "b/tax.py": "def compute_tax(order):\n    return order.total * 0.2\n"
    });
    const guide = await buildIssueGuide({ title: "compute_tax ignores discounts", body: "`compute_tax`", ...copies });
    expect(guide.confidence).toBe("medium");
  });

  it("shows the most specific name first and points at that code", async () => {
    const files = {
      "web/headers.js": "class Headers {\n  get() { return 1; }\n  setHeader(rewrite) {\n    return rewrite;\n  }\n}\n",
      "web/map.js": "function get() { return 2; }\n",
      "web/store.js": "function get() { return 3; }\n"
    };
    const guide = await buildIssueGuide({
      title: "Headers never calls the rewrite function",
      body: "`get()` works, but `setHeader()` ignores rewrite",
      ...repo(files)
    });
    expect(guide.files[0]).toMatchObject({ filePath: "web/headers.js", symbolName: "setHeader", startLine: 3 });
    expect(guide.files[0].reasons[0]).toMatch(/^Defines (setHeader|Headers), .*get$/);
  });

  it("counts a property the issue names, even though it is not a function or class", async () => {
    const guide = await buildIssueGuide({
      title: "How do I set `app.proxy`?",
      body: "I set `app.proxy = true` but nothing happens",
      ...repo({
        "lib/application.js": "module.exports = class Application {\n  constructor() {\n    this.proxy = false\n  }\n}\n",
        "lib/context.js": "module.exports = { throw() {} }\n",
        "lib/response.js": "module.exports = { get status() { return 1 } }\n",
        "lib/request.js": "module.exports = { get ips() { return this.app.proxy } }\n",
        "lib/utils.js": "exports.trust = (app) => app.proxy\n"
      })
    });
    expect(guide.files.length).toBeGreaterThan(0);
    for (const file of guide.files.filter((f) => f.filePath !== "lib/context.js" && f.filePath !== "lib/response.js")) {
      expect(file.reasons.join(" ")).toMatch(/^Uses proxy/);
    }
  });

  it("names no code word that nearly every file uses", async () => {
    const shared = Object.fromEntries(["a", "b", "c", "d"].map((n) => [`lib/${n}.js`, `exports.${n} = (ctx) => ctx.app.locale\n`]));
    const guide = await buildIssueGuide({ title: "`app.locale` is wrong in a", body: "`app.locale`", ...repo(shared) });
    expect(guide.files.flatMap((f) => f.reasons).join(" ")).not.toContain("Uses");
  });

  it("finds the code behind a command-line option", async () => {
    const guide = await buildIssueGuide({
      title: "--max-results=1 does not quit after the first result",
      body: "It keeps running for a minute",
      ...repo({
        "src/walk.rs": "fn walk(config: &Config) {\n    let limit = config.max_results;\n}\n",
        "src/exec.rs": "fn run() {}\n",
        "src/output.rs": "fn print_entry() {}\n"
      })
    });
    expect(guide.files[0].filePath).toBe("src/walk.rs");
    expect(guide.files[0].reasons.join(" ")).toContain("max results");
  });

  it("says there is not enough evidence instead of guessing", async () => {
    const guide = await buildIssueGuide({ title: "It is broken", body: "Please fix, thanks!", ...shop });
    expect(guide.confidence).toBe("none");
    expect(guide.files).toEqual([]);
  });
});

describe("parseIssueUrl", () => {
  it("accepts issue links and the short form", () => {
    const expected = { owner: "pallets", repo: "flask", number: 5432 };
    expect(parseIssueUrl("https://github.com/pallets/flask/issues/5432#issuecomment-1")).toEqual(expected);
    expect(parseIssueUrl("pallets/flask#5432")).toEqual(expected);
  });

  it("rejects other hosts and other pages", () => {
    expect(parseIssueUrl("https://evil.com/pallets/flask/issues/1")).toBeNull();
    expect(parseIssueUrl("https://github.com/pallets/flask/pull/1")).toBeNull();
    expect(parseIssueUrl("hello")).toBeNull();
  });
});
