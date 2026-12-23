import { describe, expect, it } from "vitest";
import { changedDefinitions, fileImpact } from "@/lib/changeImpact";

const impact = (files: Record<string, string>, ...changed: string[]) => fileImpact(new Map(Object.entries(files)), changed.map((filePath) => ({ filePath })));

describe("fileImpact", () => {
  const shop = {
    "src/index.ts": 'export * from "./price";\nexport { cart } from "./cart";\n',
    "src/price.ts": "export const price = () => 1;\nexport const tax = () => 2;\n",
    "src/cart.ts": 'import { price } from "./price";\nexport const cart = () => price();\n',
    "src/page.ts": 'import { cart } from "./index";\ncart();\n',
    "test/price.test.ts": 'import { tax } from "../src";\ntax();\n',
    "test/cart.test.ts": 'import { cart } from "../src";\ncart();\n',
    "test/other.test.ts": "expect(1).toBe(1);\n"
  };

  it("sees through a file that only passes names on", async () => {
    const result = await impact(shop, "src/price.ts");
    expect(result.direct).toEqual([{ filePath: "src/cart.ts", names: ["price"] }]);
    expect(result.passedOnBy).toEqual(["src/index.ts"]);
    expect(result.indirect).toEqual(["src/page.ts"]);
  });

  it("puts the test of the changed file before tests that only reach it", async () => {
    const { tests } = await impact(shop, "src/price.ts");
    expect(tests.map((t) => t.filePath)).toEqual(["test/price.test.ts", "test/cart.test.ts"]);
    expect(tests[0].reasons).toEqual(["Named after price.ts", "Uses tax"]);
  });

  it("follows attributes of an imported Python module and names from a package", async () => {
    const result = await impact(
      {
        "app/__init__.py": "from .models import User\n",
        "app/models.py": "class User:\n    def rename(self): ...\n",
        "app/admin.py": "from . import models\n\nmodels.User()\n",
        "web.py": "import app\n\napp.User()\n",
        "tests/test_people.py": "from app import User\n\ndef test_x():\n    User().rename()\n"
      },
      "app/models.py"
    );
    expect(result.direct).toEqual([
      { filePath: "app/admin.py", names: ["User"] },
      { filePath: "web.py", names: ["User"] }
    ]);
    expect(result.passedOnBy).toEqual(["app/__init__.py"]);
    expect(result.tests.map((t) => t.filePath)).toEqual(["tests/test_people.py"]);
  });

  it("works for Go packages, where files share names without importing", async () => {
    const result = await impact(
      {
        "go.mod": "module example.com/shop\n",
        "price.go": "package shop\n\nfunc Price() int { return 1 }\n",
        "cart.go": "package shop\n\nfunc Cart() int { return Price() }\n",
        "price_test.go": "package shop\n\nfunc TestPrice() { Price() }\n"
      },
      "price.go"
    );
    expect(result.direct.map((d) => d.filePath)).toEqual(["cart.go"]);
    expect(result.tests.map((t) => t.filePath)).toEqual(["price_test.go"]);
  });

  it("puts tests of the changed lines first, and names the method rather than its class", async () => {
    const contents = new Map(
      Object.entries({
        "app.py": "class App:\n    def open(self):\n        return 1\n\n    def close(self):\n        return 2\n",
        "tests/test_a.py": "from app import App\nApp().open()\n",
        "tests/test_b.py": "from app import App\nApp().close()\n"
      })
    );
    const change = { filePath: "app.py", lines: [[6, 6]] as [number, number][] };
    expect(await changedDefinitions(contents, change)).toEqual(["close"]);
    expect((await fileImpact(contents, [change])).tests[0]).toEqual({ filePath: "tests/test_b.py", reasons: ["Uses close, App"] });
  });

  it("says nothing depends on a file that nothing uses", async () => {
    expect(await impact(shop, "src/page.ts")).toMatchObject({ direct: [], indirect: [], tests: [] });
  });
});
