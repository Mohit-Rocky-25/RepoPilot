import { test, expect, type Page } from "@playwright/test";

const files: Record<string, string> = {
  "README.md": "# Shop\n",
  "src/index.ts": 'export * from "./price";\n',
  "src/price.ts": "export const price = () => 1;\n",
  "src/cart.ts": 'import { price } from "./price";\nexport const cart = () => price();\n',
  "test/price.test.ts": 'import { price } from "../src";\nprice();\n'
};

async function openRepository(page: Page, file: string) {
  await page.route("**/api/github/import", (route) =>
    route.fulfill({
      json: {
        repository: { owner: "acme", repo: "shop", fullName: "acme/shop", url: "https://github.com/acme/shop", defaultBranch: "main", selectedRevision: "abc1234" },
        revision: { commitSha: "abc1234" },
        tree: Object.keys(files).map((path) => ({ path, type: "blob", size: files[path].length, language: "TypeScript" }))
      }
    })
  );
  await page.route("**/api/github/file?**", (route) =>
    route.fulfill({ json: { content: files[new URL(route.request().url()).searchParams.get("path")!] } })
  );
  await page.goto(`/explore?owner=acme&repo=shop&sha=abc1234&file=${encodeURIComponent(file)}`);
  await expect(page.locator('[data-code-line="1"]')).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    document.cookie = "rp_cookie_consent=all; path=/; SameSite=Lax";
  });
});

test("a file shows what depends on it and which tests to run", async ({ page }) => {
  const asked: unknown[] = [];
  await page.route("**/api/impact", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        impact: {
          direct: [{ filePath: "src/cart.ts", names: ["price"] }],
          passedOnBy: ["src/index.ts"],
          indirect: [],
          tests: [{ filePath: "test/price.test.ts", reasons: ["Named after price.ts", "Uses price"] }]
        }
      }
    });
  });
  await openRepository(page, "src/price.ts");
  await page.getByRole("button", { name: "What depends on this file?" }).click();
  const panel = page.getByRole("region", { name: "If you change price.ts" });
  await expect(panel.getByRole("heading", { name: "Used by 1 file" })).toBeVisible();
  await expect(panel.getByText("Named after price.ts. Uses price")).toBeVisible();
  expect(asked).toEqual([{ owner: "acme", repo: "shop", sha: "abc1234", file: "src/price.ts" }]);

  await panel.getByRole("button", { name: /src\/cart\.ts/ }).click();
  await expect(page.getByRole("region", { name: "Code viewer for src/cart.ts" })).toBeVisible();
  await expect(panel).toBeVisible();
});

test("the reading path opens its first file and stays open while you read", async ({ page }) => {
  await page.route("**/api/reading-path", (route) =>
    route.fulfill({
      json: {
        steps: [
          { filePath: "src/index.ts", reason: "The way in: the program starts here", lines: 1 },
          { filePath: "src/price.ts", reason: "Used by 2 other files", lines: 1 }
        ]
      }
    })
  );
  await openRepository(page, "README.md");
  await page.getByRole("button", { name: "Where to start" }).click();
  const panel = page.getByRole("region", { name: "Where to start reading" });
  await expect(page.getByRole("region", { name: "Code viewer for src/index.ts" })).toBeVisible();
  await panel.getByRole("button", { name: /src\/price\.ts/ }).click();
  await expect(page.getByRole("region", { name: "Code viewer for src/price.ts" })).toBeVisible();
  await expect(panel.locator('[aria-current="step"]')).toContainText("src/price.ts");
});

const report = {
  owner: "acme",
  repo: "shop",
  pull: { number: 12, title: "Round prices", author: "asha", state: "open", url: "https://github.com/acme/shop/pull/12", baseSha: "abc1234", headSha: "def5678", additions: 4, deletions: 2, changedFiles: 2 },
  report: {
    files: [
      { filePath: "src/price.ts", status: "modified", additions: 3, deletions: 2, changed: ["price"], usedBy: ["src/cart.ts"], testChanged: false, tests: ["test/price.test.ts"] }
    ],
    tests: [{ filePath: "test/price.test.ts", reasons: ["Named after price.ts"] }],
    testsInPull: [],
    otherFiles: ["README.md"]
  },
  partial: false
};

test("a pull request link pasted on the home page opens the reader", async ({ page }) => {
  await page.route("**/api/pulls/read", (route) => route.fulfill({ json: report }));
  await page.goto("/");
  await page.getByRole("textbox").first().fill("https://github.com/acme/shop/pull/12/files");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/pulls?pull=acme%2Fshop%2312");
  await expect(page.getByRole("heading", { name: /Round prices/ })).toBeVisible();
  await expect(page.getByText("Its likeliest test did not change:")).toBeVisible();
  await page.getByText("Used by 1 other file").click();
  await expect(page.getByRole("link", { name: "src/cart.ts" })).toBeVisible();
});

test("a link that is not a pull request says so", async ({ page }) => {
  await page.goto("/pulls");
  await page.getByLabel("Link to a GitHub pull request").fill("https://github.com/acme/shop/issues/3");
  await page.getByRole("button", { name: "Read it" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "isn't a link to a GitHub pull request" })).toBeVisible();
});
