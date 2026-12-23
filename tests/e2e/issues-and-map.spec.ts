import { test, expect, type Page } from "@playwright/test";

const guide = {
  owner: "acme",
  repo: "shop",
  sha: "abc1234def",
  partial: false,
  issue: {
    number: 7,
    title: "Total is wrong after a discount",
    state: "open",
    url: "https://github.com/acme/shop/issues/7",
    labels: ["bug"],
    assignees: ["maya"],
    openPullRequests: [{ number: 9, title: "Fix rounding", url: "https://github.com/acme/shop/pull/9" }]
  },
  guide: {
    confidence: "high",
    files: [
      {
        filePath: "shop/cart.py",
        startLine: 5,
        endLine: 12,
        focusLine: 9,
        symbolName: "total",
        reasons: ["The stack trace passes through line 9"],
        snippet: "def total(self):\n    return apply_discount(self.items)"
      },
      { filePath: "shop/pricing.py", startLine: 1, endLine: 4, reasons: ["Defines apply_discount"], snippet: "def apply_discount(): ..." }
    ],
    readingOrder: ["shop/pricing.py", "shop/cart.py"],
    tests: ["tests/test_cart.py"],
    errors: []
  }
};

const files = ["src/app.ts", "src/cli.ts", "src/db/models.ts", "src/db/query.ts"];

async function mockGuide(page: Page, status = 200, body: unknown = guide) {
  const requests: unknown[] = [];
  await page.route("**/api/issues/guide", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return requests;
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    document.cookie = "rp_cookie_consent=all; path=/; SameSite=Lax";
  });
});

test("old page addresses lead to the merged pages", async ({ page }) => {
  for (const [from, to] of [
    ["/workplace", "/saved"],
    ["/history", "/saved"],
    ["/patches", "/debugging/patch"]
  ]) {
    await page.goto(from);
    expect(new URL(page.url()).pathname).toBe(to);
  }
});

test("an issue link on the home page opens the guide with files, lines and warnings", async ({ page }) => {
  const requests = await mockGuide(page);
  await page.goto("/");
  await page.locator("#hero-repo-url").fill("https://github.com/acme/shop/issues/7");
  await page.getByRole("button", { name: /Begin Exploration/i }).click();

  await expect(page.getByRole("heading", { name: /Total is wrong/ })).toBeVisible();
  expect(requests).toContainEqual({ owner: "acme", repo: "shop", number: 7 });
  await expect(page.getByText("maya is already assigned.")).toBeVisible();
  await expect(page.getByRole("link", { name: /#9 Fix rounding/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "shop/cart.py" })).toHaveAttribute("href", /file=shop%2Fcart\.py.*line=9/);
  await expect(page.getByRole("link", { name: "GitHub", exact: true }).first()).toHaveAttribute(
    "href",
    "https://github.com/acme/shop/blob/abc1234def/shop/cart.py#L9"
  );
  await expect(page.getByRole("listitem").filter({ hasText: /^shop\/pricing\.py$/ })).toBeVisible();
});

test("the guide says when an issue gives too little to go on, and explains errors", async ({ page }) => {
  await mockGuide(page, 200, {
    ...guide,
    guide: { confidence: "none", files: [], readingOrder: [], tests: [], errors: [] }
  });
  await page.goto("/issues?issue=acme/shop%237");
  await expect(page.getByRole("heading", { name: "Not enough to go on" })).toBeVisible();

  await page.unroute("**/api/issues/guide");
  await mockGuide(page, 404, { error: "There is no issue #8 in acme/shop that this site can read." });
  await page.getByLabel("Link to a GitHub issue").fill("acme/shop#8");
  await page.getByRole("button", { name: "Find the files" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "There is no issue #8" })).toBeVisible();

  await page.getByLabel("Link to a GitHub issue").fill("not a link");
  await page.getByRole("button", { name: "Find the files" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "isn't a link" })).toBeVisible();
});

test("the map opens folders, shows what uses a file, and finds files by name", async ({ page }) => {
  await page.route("**/api/architecture", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        summary: {
          primaryLanguage: "TypeScript",
          detectedFrameworks: [],
          entryPoints: ["src/app.ts"],
          manifestFiles: [],
          keyModules: [{ directory: "src", description: "Source", fileCount: 4 }],
          dependencies: []
        },
        graph: {
          nodes: [{ id: "node-root", name: "acme/shop", path: "", type: "root", depth: 0 }],
          edges: [],
          imports: {
            files,
            edges: [
              [1, 0],
              [0, 2],
              [0, 3],
              [3, 2]
            ]
          }
        }
      })
    })
  );
  await page.goto("/architecture?owner=acme&repo=shop");
  const map = page.getByTestId("folder-map");
  await expect(map.getByRole("button", { name: /^db\/ 2 files, used by 1$/ })).toBeVisible();
  await map.getByRole("button", { name: /^db\// }).click();
  await map.getByRole("button", { name: /^models\.ts/ }).click();
  await expect(page.getByRole("heading", { name: "src/db/models.ts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Used by 2" })).toBeVisible();

  await page.getByLabel("Find a file on the map").fill("cli");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "src/cli.ts" })).toBeVisible();
});
