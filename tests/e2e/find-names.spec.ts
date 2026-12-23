import fs from "fs";
import path from "path";
import { test, expect, type Page } from "@playwright/test";

const files: Record<string, string> = {
  "README.md": "# Shop\n",
  "src/price.ts": "// Prices\n\nexport function applyDiscount(total: number): number {\n  return total * 0.9;\n}\n",
  "src/cart.ts": 'import { applyDiscount } from "./price";\n\nexport function checkout(total: number) {\n  return applyDiscount(total);\n}\n'
};
const place = (filePath: string, line: number, column: number) => ({ filePath, line, column, text: files[filePath].split("\n")[line - 1].trim() });
const applyDiscount = {
  name: "applyDiscount",
  scope: "repository",
  certain: true,
  definitions: [{ ...place("src/price.ts", 3, 17), endLine: 5 }],
  uses: [place("src/cart.ts", 1, 10), place("src/cart.ts", 4, 10)],
  possibleUses: [],
  partial: false
};
const url = "/explore?owner=acme&repo=shop&sha=abc1234&file=src%2Fcart.ts";

async function openCart(page: Page, answer: unknown = { sha: "abc1234", symbol: applyDiscount }, status = 200) {
  const asked: unknown[] = [];
  await page.route("**/api/github/import", (route) =>
    route.fulfill({
      json: {
        repository: { owner: "acme", repo: "shop", fullName: "acme/shop", url: "https://github.com/acme/shop", defaultBranch: "main", selectedRevision: "abc1234" },
        revision: { commitSha: "abc1234" },
        tree: Object.keys(files).map((path) => ({ path, type: "blob", size: files[path].length, language: path.endsWith(".ts") ? "TypeScript" : "Markdown" }))
      }
    })
  );
  await page.route("**/api/github/file?**", (route) =>
    route.fulfill({ json: { content: files[new URL(route.request().url()).searchParams.get("path")!] } })
  );
  await page.route("**/api/symbols/lookup", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ status, json: answer });
  });
  await page.goto(url);
  await expect(page.locator('[data-code-line="4"]')).toContainText("applyDiscount(total)");
  return asked;
}
const nameIn = (page: Page, line: number, name: string) => page.locator(`[data-code-line="${line}"]`).getByText(name, { exact: true });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    document.cookie = "rp_cookie_consent=all; path=/; SameSite=Lax";
  });
});

test("a click on a name lists its definition and uses, and Back returns to where you were", async ({ page }) => {
  const asked = await openCart(page);
  await nameIn(page, 4, "applyDiscount").click();
  const panel = page.getByRole("region", { name: "applyDiscount" });
  await expect(panel.getByRole("heading", { name: "Defined in" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Used in 2 places" })).toBeVisible();
  expect(asked).toEqual([{ owner: "acme", repo: "shop", sha: "abc1234", file: "src/cart.ts", line: 4, column: 10 }]);

  await panel.getByRole("button", { name: /src\/price\.ts.*line 3/ }).click();
  await expect(page.getByRole("region", { name: "Code viewer for src/price.ts" })).toBeVisible();
  await expect(page).toHaveURL(/file=src%2Fprice\.ts&line=3$/);
  await expect(panel).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("region", { name: "Code viewer for src/cart.ts" })).toBeVisible();
  await expect(page).toHaveURL(/file=src%2Fcart\.ts&line=4$/);

  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();
});

test("Ctrl+click goes straight to the definition", async ({ page }) => {
  await openCart(page);
  await nameIn(page, 4, "applyDiscount").click({ modifiers: ["ControlOrMeta"] });
  await expect(page.getByRole("region", { name: "Code viewer for src/price.ts" })).toBeVisible();
  await expect(page).toHaveURL(/line=3$/);
});

test("the panel says when it is not sure, when a name comes from a package, and when a lookup fails", async ({ page }) => {
  await openCart(page, { symbol: { ...applyDiscount, certain: false, uses: [], possibleUses: [place("src/cart.ts", 4, 10)] } });
  await nameIn(page, 4, "applyDiscount").click();
  await expect(page.getByText("The code doesn't say which applyDiscount this is.", { exact: false })).toBeVisible();

  await page.unroute("**/api/symbols/lookup");
  await page.route("**/api/symbols/lookup", (route) =>
    route.fulfill({ json: { symbol: { ...applyDiscount, scope: "external", from: "zod", definitions: [], uses: [], importedAt: place("src/cart.ts", 1, 10) } } })
  );
  await nameIn(page, 4, "applyDiscount").click();
  await expect(page.getByText("Comes from zod, which is outside this repository.")).toBeVisible();

  await page.unroute("**/api/symbols/lookup");
  await page.route("**/api/symbols/lookup", (route) => route.fulfill({ status: 429, json: { error: "Rate limit exceeded. Try again in 9 seconds." } }));
  await nameIn(page, 4, "applyDiscount").click();
  await expect(page.getByRole("alert").filter({ hasText: "Try again in 9 seconds" })).toBeVisible();
});

test("a file chosen in the tree can be shared and returned to", async ({ page, isMobile }) => {
  await openCart(page);
  if (isMobile) await page.getByRole("button", { name: /^Files \(/ }).click();
  await page.getByRole("treeitem", { name: /price\.ts/ }).first().click();
  await expect(page.getByRole("region", { name: "Code viewer for src/price.ts" })).toBeVisible();
  await expect(page).toHaveURL(/file=src%2Fprice\.ts$/);
  await page.goBack();
  await expect(page.getByRole("region", { name: "Code viewer for src/cart.ts" })).toBeVisible();
});

test("names in a local folder are looked up in the browser and nothing is sent", async ({ page, isMobile }) => {
  test.skip(isMobile, "folders can only be opened on a computer");
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/")) sent.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Open a local folder/i }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: /Local/i }).click();
  const folder = test.info().outputPath("shop");
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  await dialog.locator('input[type="file"]').first().setInputFiles(folder);
  await page.waitForURL("**/explore**");
  await page.getByRole("treeitem", { name: /src/ }).first().click();
  await page.getByRole("row", { name: /cart\.ts/ }).getByRole("button", { name: "Inspect" }).click();
  await nameIn(page, 4, "applyDiscount").click();
  const panel = page.getByRole("region", { name: "applyDiscount" });
  await panel.getByRole("button", { name: /price\.ts.*line 3/ }).click();
  await expect(page.getByRole("region", { name: /Code viewer for .*price\.ts/ })).toBeVisible();

  await page.getByRole("link", { name: "Ask", exact: true }).first().click();
  await expect(page.getByText("Nothing is sent.", { exact: false })).toBeVisible();
  await page.getByRole("textbox").first().fill("Where is applyDiscount defined?");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/price\.ts/).first()).toBeVisible();
  expect(sent.filter((u) => !u.includes("/api/auth/"))).toEqual([]);
});

test("a GitHub address with only the site name replaced opens the repository", async ({ page }) => {
  await openCart(page);
  await page.goto("/acme/shop/blob/abc1234/src/price.ts");
  await expect(page).toHaveURL(/explore\?owner=acme&repo=shop&sha=abc1234&file=src%2Fprice\.ts/);
  await expect(page.getByRole("region", { name: "Code viewer for src/price.ts" })).toBeVisible();
  expect((await page.request.get("/settings/no-such-page")).status()).toBe(404);
});

test("a question typed in search is answered, and its link asks it again", async ({ page }) => {
  await openCart(page);
  const asked: { owner: string; repo: string; sha: string; question: string }[] = [];
  await page.route("**/api/ai/ask", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: { success: true, answer: "In price.ts.", citations: [], confidence: "high" } });
  });
  await page.goto("/search");
  await page.getByLabel(/ask a question/).fill("How are discounts applied?");
  await page.getByRole("button", { name: "Get an answer" }).click();
  await expect(page.getByText("In price.ts.")).toBeVisible();

  await page.evaluate(() => localStorage.clear());
  await page.goto("/assistant?owner=acme&repo=shop&sha=abc1234&q=How+are+discounts+applied%3F");
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1]).toMatchObject({ owner: "acme", repo: "shop", sha: "abc1234", question: "How are discounts applied?" });
});

for (const sha of ["main", "abc12345"]) {
  test(`a link to ${sha === "main" ? "a branch" : "a short commit"} loads the repository once`, async ({ page }) => {
    const commit = "abc12345".padEnd(40, "0");
    let imports = 0;
    await page.route("**/api/github/import", (route) => {
      imports++;
      return route.fulfill({
        json: {
          repository: { owner: "acme", repo: "shop", fullName: "acme/shop", url: "https://github.com/acme/shop", defaultBranch: "main", selectedRevision: commit },
          revision: { commitSha: commit },
          tree: Object.keys(files).map((path) => ({ path, type: "blob", size: files[path].length, language: "TypeScript" }))
        }
      });
    });
    await page.route("**/api/github/file?**", (route) =>
      route.fulfill({ json: { content: files[new URL(route.request().url()).searchParams.get("path")!] } })
    );
    await page.goto(`/acme/shop/blob/${sha}/src/price.ts`);
    await expect(page.locator('[data-code-line="3"]')).toContainText("applyDiscount");
    await page.waitForTimeout(1500);
    expect(imports).toBe(1);
    await expect(page.locator('[data-code-line="3"]')).toBeVisible();
  });
}
