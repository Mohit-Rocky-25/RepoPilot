import { describe, expect, it } from "vitest";
import { lookupSymbol } from "@repopilot/navigation";

/** Looks up the nth occurrence (from 1) of a word in a file. */
async function look(files: Record<string, string>, filePath: string, word: string, nth = 1) {
  const contents = new Map(Object.entries(files));
  let seen = 0;
  for (const [i, text] of files[filePath].split("\n").entries()) {
    for (const m of text.matchAll(new RegExp(`(?<![\\w$])${word.replace("$", "\\$")}(?![\\w$])`, "g"))) {
      if (++seen === nth) return lookupSymbol({ contents, filePath, line: i + 1, column: m.index! + 1 });
    }
  }
  throw new Error(`${word} #${nth} not in ${filePath}`);
}
const at = (places: { filePath: string; line: number }[]) => places.map((p) => `${p.filePath}:${p.line}`);

describe("TypeScript and JavaScript", () => {
  const files = {
    "src/cart.ts": [
      'import { applyDiscount as discount } from "./pricing";',
      'import * as tax from "./tax";',
      'import Store from "./store";',
      "export class Cart extends Base {",
      "  items: number[] = [];",
      "  total(rate: number) {",
      "    const items = this.items;",
      "    return discount(items, rate) + tax.vat(rate) + this.shipping();",
      "  }",
      "  shipping() { return new Store().open(); }",
      "}"
    ].join("\n"),
    "src/pricing/index.ts": 'export * from "./discount";\n',
    "src/pricing/discount.ts": "export function applyDiscount(items: number[], rate: number) {\n  return items.length * rate;\n}\n",
    "src/tax.ts": "export const vat = (rate: number) => rate;\n",
    "src/store.ts": "export default class Store {\n  open() { return 1; }\n}\n",
    "src/other.ts": "class Door {\n  open() { return 2; }\n}\nfunction vat() { return 3; }\nvat();\nexport function go(d) { d.open(); }\n"
  };

  it("follows an import, its alias and a re-export to the definition", async () => {
    const r = await look(files, "src/cart.ts", "discount", 1);
    expect(r).toMatchObject({ name: "discount", certain: true, scope: "repository" });
    expect(at(r!.definitions)).toEqual(["src/pricing/discount.ts:1"]);
    expect(r!.definitions[0].text).toContain("function applyDiscount");
  });

  it("finds uses across files, including under an alias, and leaves out the definition", async () => {
    const r = await look(files, "src/pricing/discount.ts", "applyDiscount");
    expect(at(r!.uses)).toEqual(["src/cart.ts:1", "src/cart.ts:8"]);
  });

  it("does not mix up different things with the same name", async () => {
    const r = await look(files, "src/tax.ts", "vat");
    expect(at(r!.uses)).toEqual(["src/cart.ts:8"]);
    expect(at((await look(files, "src/other.ts", "vat", 2))!.definitions)).toEqual(["src/other.ts:4"]);
  });

  it("keeps a local variable inside its function", async () => {
    const r = await look(files, "src/cart.ts", "items", 4);
    expect(r).toMatchObject({ scope: "local", certain: true });
    expect(at(r!.definitions)).toEqual(["src/cart.ts:7"]);
    expect(at(r!.uses)).toEqual(["src/cart.ts:8"]);
  });

  it("resolves this.method and a method on a newly created object", async () => {
    expect(at((await look(files, "src/cart.ts", "shipping", 1))!.definitions)).toEqual(["src/cart.ts:10"]);
    const open = await look(files, "src/cart.ts", "open");
    expect(open!.certain).toBe(true);
    expect(at(open!.definitions)).toEqual(["src/store.ts:2"]);
  });

  it("offers every method of that name when the object's type is unknown, and says so", async () => {
    const r = await look(files, "src/other.ts", "open", 2);
    expect(r!.certain).toBe(false);
    expect(at(r!.definitions).sort()).toEqual(["src/other.ts:2", "src/store.ts:2"]);
    const method = await look(files, "src/store.ts", "open");
    expect(at(method!.uses)).toEqual(["src/cart.ts:10"]);
    expect(at(method!.possibleUses)).toEqual(["src/other.ts:6"]);
  });

  it("does not claim a repository definition for something from a package or built in", async () => {
    const external = { "a.ts": 'import { z } from "zod";\nz.string();\nconsole.log(1);\n', "b.ts": "export const z = 1;\nexport const console = 2;\n" };
    expect(await look(external, "a.ts", "z", 2)).toMatchObject({ scope: "external", definitions: [], from: "zod" });
    expect(await look(external, "a.ts", "console")).toMatchObject({ scope: "external", definitions: [] });
  });

  it("understands CommonJS exports and methods added to an object", async () => {
    const r = {
      "lib/app.js": "var app = exports = module.exports = {};\napp.use = function use(fn) {\n  this.route(fn);\n};\napp.route = function route() {};\n",
      "lib/express.js": "var proto = require('./app');\nvar make = require('./make').make;\nproto.use(make);\n",
      "lib/make.js": "exports.make = make;\nfunction make() {}\n"
    };
    expect(at((await look(r, "lib/app.js", "route"))!.definitions)).toEqual(["lib/app.js:5"]);
    expect(at((await look(r, "lib/express.js", "use"))!.definitions)).toEqual(["lib/app.js:2"]);
    expect(at((await look(r, "lib/express.js", "make", 4))!.definitions)).toEqual(["lib/make.js:2"]);
  });

  it("returns nothing for keywords, strings and comments", async () => {
    const f = { "a.ts": 'const a = "hello world"; // hello\nreturn a;\n' };
    expect(await look(f, "a.ts", "hello", 1)).toBeNull();
    expect(await look(f, "a.ts", "hello", 2)).toBeNull();
    expect(await look(f, "a.ts", "const")).toBeNull();
  });
});

describe("Python", () => {
  const files = {
    "shop/__init__.py": "from .cart import Cart\n",
    "shop/base.py": "class Base:\n    def save(self):\n        self.count = 1\n",
    "shop/cart.py": [
      "from shop.base import Base",
      "from . import pricing",
      "import shop.pricing as p",
      "",
      "class Cart(Base):",
      "    def total(self, rate):",
      "        rate = rate + 1",
      "        self.save()",
      "        return pricing.discount(rate) + p.discount(self.count)",
      "",
      "def make(cart: Cart):",
      "    return [cart.total(rate) for rate in range(3)]"
    ].join("\n"),
    "shop/pricing.py": "def discount(rate):\n    return rate\n",
    "main.py": "from shop import Cart\n\ncart = Cart()\ncart.total(2)\nprint(discount=1)\n"
  };

  it("follows relative imports, module aliases and packages", async () => {
    expect(at((await look(files, "shop/cart.py", "discount", 1))!.definitions)).toEqual(["shop/pricing.py:1"]);
    expect(at((await look(files, "shop/cart.py", "discount", 2))!.definitions)).toEqual(["shop/pricing.py:1"]);
    expect(at((await look(files, "main.py", "Cart", 2))!.definitions)).toEqual(["shop/cart.py:5"]);
  });

  it("finds inherited methods and attributes through self", async () => {
    expect(at((await look(files, "shop/cart.py", "save"))!.definitions)).toEqual(["shop/base.py:2"]);
    expect(at((await look(files, "shop/cart.py", "count"))!.definitions)).toEqual(["shop/base.py:3"]);
  });

  it("uses annotations and constructor calls to know an object's class", async () => {
    const r = await look(files, "shop/cart.py", "total");
    expect(at(r!.uses).sort()).toEqual(["main.py:4", "shop/cart.py:12"]);
  });

  it("treats comprehension variables and parameters as local, and ignores keyword arguments", async () => {
    expect(at((await look(files, "shop/cart.py", "rate", 6))!.definitions)).toEqual(["shop/cart.py:12"]);
    expect(at((await look(files, "shop/pricing.py", "discount"))!.uses)).toEqual(["shop/cart.py:9", "shop/cart.py:9"]);
  });
});

describe("Go", () => {
  const files = {
    "go.mod": "module example.com/shop\n",
    "main.go": 'package main\n\nimport "example.com/shop/cart"\n\nfunc main() {\n\tc := cart.New()\n\tc.Add(1)\n\thelper()\n}\n',
    "helper.go": "package main\n\nfunc helper() {}\n",
    "cart/cart.go": "package cart\n\ntype Cart struct {\n\titems []int\n}\n\nfunc New() *Cart {\n\treturn &Cart{}\n}\n\nfunc (c *Cart) Add(n int) {\n\tc.items = append(c.items, n)\n}\n",
    "cart/wish.go": "package cart\n\ntype Wish struct{}\n\nfunc (w *Wish) Add(n int) {}\n"
  };

  it("resolves packages, files of the same package, methods and fields", async () => {
    expect(at((await look(files, "main.go", "New"))!.definitions)).toEqual(["cart/cart.go:7"]);
    expect(at((await look(files, "main.go", "helper"))!.definitions)).toEqual(["helper.go:3"]);
    expect(at((await look(files, "main.go", "Add"))!.definitions)).toEqual(["cart/cart.go:11"]);
    expect(at((await look(files, "cart/cart.go", "items", 2))!.definitions)).toEqual(["cart/cart.go:4"]);
  });
});

describe("Other languages", () => {
  it("lists same-name definitions without claiming certainty", async () => {
    const files = { "src/a.rs": "pub fn walk() {}\n", "src/b.rs": "fn main() {\n    walk();\n}\n" };
    const r = await look(files, "src/b.rs", "walk");
    expect(r!.certain).toBe(false);
    expect(at(r!.definitions)).toEqual(["src/a.rs:1"]);
  });
});
