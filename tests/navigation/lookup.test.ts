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

  it("knows type parameters of interfaces, function types and mapped types", async () => {
    const f = {
      "t.ts": [
        "export interface Box<Data = any> {",
        "  get: () => Data;",
        "  map<Out>(fn: (d: Data) => Out): Box<Out>;",
        "}",
        "export type Fn = <Arg>(a: Arg) => Arg;",
        "export type Keys<T> = { [Key in keyof T]: Key };"
      ].join("\n")
    };
    expect(await look(f, "t.ts", "Data", 2)).toMatchObject({ scope: "local", certain: true, definitions: [{ line: 1 }] });
    expect(at((await look(f, "t.ts", "Out", 2))!.definitions)).toEqual(["t.ts:3"]);
    expect(at((await look(f, "t.ts", "Arg", 3))!.definitions)).toEqual(["t.ts:5"]);
    expect(at((await look(f, "t.ts", "Key", 2))!.definitions)).toEqual(["t.ts:6"]);
  });

  it("follows members of an object that is exported directly", async () => {
    const f = {
      "utils.js": "function isArray(v) { return true; }\nexport default {\n  isArray,\n  trim: (s) => s\n};\n",
      "a.js": 'import utils from "./utils.js";\nutils.isArray([]);\nutils.trim("");\n'
    };
    expect(at((await look(f, "a.js", "isArray"))!.definitions)).toEqual(["utils.js:1"]);
    expect(at((await look(f, "a.js", "trim"))!.definitions)).toEqual(["utils.js:4"]);
    expect(at((await look(f, "a.js", "utils", 3))!.definitions)).toEqual(["utils.js:2"]);
    expect(at((await look(f, "utils.js", "isArray"))!.uses)).toEqual(["utils.js:3", "a.js:2"]);
  });

  it("says where a package's name was imported", async () => {
    const f = { "a.ts": 'import { z } from "zod";\n\nz.string();\n' };
    const found = await look(f, "a.ts", "z", 2);
    expect(found).toMatchObject({ scope: "external", from: "zod", importedAt: { filePath: "a.ts", line: 1 } });
    expect(at(found!.uses)).toEqual(["a.ts:3"]);
  });

  it("reads interfaces whose generic call signatures start a line without semicolons", async () => {
    const f = {
      "t.ts": [
        "export interface Hook {",
        "  (key: string): Result<string>",
        "",
        "  /** With options */",
        "  <Data = any, Failure = any>(",
        "    key: string,",
        "    fetcher: (k: string) => Data",
        "  ): Result<Data>",
        "}",
        "export type Result<D> = { data: D }"
      ].join("\n"),
      "a.ts": 'import type { Result } from "./t"\nlet r: Result<number>\n'
    };
    expect(at((await look(f, "a.ts", "Result", 2))!.definitions)).toEqual(["t.ts:10"]);
    expect(at((await look(f, "t.ts", "Data", 3))!.definitions)).toEqual(["t.ts:5"]);
  });

  it("sees an inferred type in the branches of its condition", async () => {
    const f = { "t.ts": "export type Out<F> = F extends (...a: any[]) => infer R ? R : never;\n" };
    expect(await look(f, "t.ts", "R", 2)).toMatchObject({ scope: "local", certain: true });
  });

  it("goes to the exported value of a CommonJS file that gives it no name", async () => {
    const f = {
      "is.js": "'use strict'\n\nmodule.exports = (v) => !!v;\n",
      "res.js": "'use strict'\n\nmodule.exports = {\n  send() {},\n};\n",
      "a.js": "const is = require('./is');\nconst res = require('./res');\nis(1);\nres.send();\nObject.create(res);\n"
    };
    expect(at((await look(f, "a.js", "is", 3))!.definitions)).toEqual(["is.js:3"]);
    expect(at((await look(f, "a.js", "send"))!.definitions)).toEqual(["res.js:4"]);
    expect(at((await look(f, "a.js", "res", 4))!.definitions)).toEqual(["res.js:3"]);
  });

  it("lists every overload as a definition, whichever one is asked about", async () => {
    const f = { "t.ts": "export function f(a: string): void;\nexport function f(a: number): void;\nexport function f(a: any) {}\nf(1);\n" };
    for (const nth of [2, 4]) {
      const found = await look(f, "t.ts", "f", nth);
      expect(at(found!.definitions)).toEqual(["t.ts:1", "t.ts:2", "t.ts:3"]);
      expect(at(found!.uses)).toEqual(["t.ts:4"]);
    }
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

  it("shows the assignment above the use, and lists every other place of the same variable", async () => {
    const f = { "a.py": "def f(path):\n    print(path)\n    path = path + 1\n    return path\n" };
    expect(at((await look(f, "a.py", "path", 2))!.definitions)).toEqual(["a.py:1"]);
    const last = await look(f, "a.py", "path", 5);
    expect(at(last!.definitions)).toEqual(["a.py:3"]);
    expect(at(last!.uses)).toEqual(["a.py:1", "a.py:2", "a.py:3", "a.py:4"]);
  });

  it("does not take a method for the built-in it is named after", async () => {
    const f = { "a.py": "class A:\n    def f(self, x: str):\n        return x\n\n    def str(self):\n        return 1\n" };
    expect((await look(f, "a.py", "str"))!.scope).toBe("external");
  });

  it("reads the right side of an assignment before the assignment counts", async () => {
    const f = { "a.py": "def f():\n    a = 1\n    a = a + 1\n    return a\n" };
    expect(at((await look(f, "a.py", "a", 3))!.definitions)).toEqual(["a.py:2"]);
    expect(at((await look(f, "a.py", "a", 4))!.definitions)).toEqual(["a.py:3"]);
  });

  it("offers methods with the same name when the object is unknown", async () => {
    const f = { "a.py": "class A:\n    def register(self):\n        pass\n\ndef go(items):\n    for item in items:\n        item.register()\n" };
    expect(await look(f, "a.py", "register", 2)).toMatchObject({ scope: "repository", certain: false, definitions: [{ line: 2 }] });
  });

  it("opens the modules named in a from-import", async () => {
    const f = { "app/__init__.py": "", "app/db/__init__.py": "", "app/db/models.py": "class User: ...\n", "a.py": "from app.db.models import User\n", "app/x.py": "from .db import models\n" };
    expect((await look(f, "a.py", "app"))!.definitions[0].filePath).toBe("app/__init__.py");
    expect((await look(f, "a.py", "models"))!.definitions[0].filePath).toBe("app/db/models.py");
    expect((await look(f, "app/x.py", "db"))!.definitions[0].filePath).toBe("app/db/__init__.py");
  });

  it("uses the fallback when a generated module is not in the repository", async () => {
    const f = {
      "pkg/__init__.py": 'try:\n    from ._version import version as __version__\nexcept ImportError:\n    __version__ = "0"\n',
      "a.py": "import pkg\nprint(pkg.__version__)\n"
    };
    expect(at((await look(f, "a.py", "__version__"))!.definitions)).toEqual(["pkg/__init__.py:4"]);
  });

  it("says when a list was cut short", async () => {
    const f = {
      "a.py": `class A:\n    def go(self): ...\n\ndef run(xs):\n    for x in xs:\n${"        x.go()\n".repeat(310)}`,
      "b.py": Array.from({ length: 45 }, (_, i) => `class B${i}:\n    def stop(self): ...\n`).join("") + "def run(x):\n    x.stop()\n"
    };
    const uses = await look(f, "a.py", "go", 2);
    expect(uses).toMatchObject({ certain: false, partial: true });
    expect(uses!.possibleUses).toHaveLength(300);
    expect(await look(f, "b.py", "stop", 46)).toMatchObject({ certain: false, partial: true });
  });

  it("does not claim to know what a package's function returned", async () => {
    const f = {
      "ctx.py": "class Context:\n    def request(self):\n        pass\n",
      "a.py": "from contextvars import ContextVar\ncurrent = ContextVar('c')\nctx = current.get()\nctx.request()\n"
    };
    expect(await look(f, "a.py", "request")).toMatchObject({ scope: "repository", certain: false, definitions: [{ filePath: "ctx.py", line: 2 }] });
  });

  it("does not take a file of the package for the standard library", async () => {
    const f = { "app/__init__.py": "", "app/logging.py": "import logging\nlogging.info(1)\n", "tool/run.py": "import helper\nhelper.go()\n", "tool/helper.py": "def go(): ...\n" };
    expect(await look(f, "app/logging.py", "logging", 2)).toMatchObject({ scope: "external", from: "logging" });
    expect(at((await look(f, "tool/run.py", "go"))!.definitions)).toEqual(["tool/helper.py:1"]);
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
