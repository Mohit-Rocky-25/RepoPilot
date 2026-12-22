import { test, expect } from "@playwright/test";

const ROUTES = [
  "/",
  "/workplace",
  "/explore",
  "/architecture",
  "/search",
  "/debugging",
  "/patches",
  "/assistant?mode=sample",
  "/docs",
  "/examples",
  "/history",
  "/login",
  "/settings",
  "/settings/ai",
  "/forbidden"
];

test.describe("Phase 0: Full Route & Functional Audit", () => {
  test.beforeEach(async ({ context, page }) => {
    await context.addInitScript(() => {
      document.cookie = "rp_cookie_consent=all; path=/; SameSite=Lax";
    });
    await page.route("**/api/github/rate-limit", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          authenticated: false,
          rateLimit: {
            limit: 60,
            remaining: 58,
            resetAt: new Date(Date.now() + 3600000).toISOString()
          }
        })
      });
    });
    await page.route("**/api/ai/capabilities", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ollama: { available: false, models: [], baseUrl: "http://localhost:11434" },
          byoKey: { supported: true },
          hostedFreeTier: { available: false, flagEnabled: false, configured: false },
          offline: { available: true },
          authProviders: { github: false, google: false, githubAppOAuth: false }
        })
      });
    });
  });

  test("visits all core routes with HTTP 200, zero pageerrors, zero console.errors, and valid internal links", async ({
    page,
    request
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        const locUrl = msg.location()?.url || "";
        // Ignore browser-level probe failure ONLY for optional local Python engine / Ollama ports
        if (
          txt.includes("127.0.0.1:8000") ||
          txt.includes("localhost:11434") ||
          locUrl.includes("127.0.0.1:8000") ||
          locUrl.includes("localhost:11434")
        ) {
          return;
        }
        consoleErrors.push(txt);
      }
    });

    for (const route of ROUTES) {
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response, `Expected response for ${route}`).not.toBeNull();
      expect(response!.status(), `Expected HTTP 200 for ${route}`).toBe(200);
      await expect(page.locator("body")).toBeVisible();
    }

    // Verify all internal <a href> links on "/" resolve without 404/500
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const hrefs = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll("a[href]"));
      const set = new Set<string>();
      for (const a of anchors) {
        const h = a.getAttribute("href");
        if (h && h.startsWith("/") && !h.startsWith("//")) {
          set.add(h);
        }
      }
      return Array.from(set);
    });

    for (const href of hrefs) {
      const res = await request.get(href);
      expect(res.status(), `Broken internal link ${href}`).toBeLessThan(400);
    }

    expect(pageErrors, `Uncaught pageerrors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });

  test("(a) /assistant?mode=sample loads offline sample Q&A and opens line-numbered code preview", async ({
    page
  }) => {
    await page.goto("/assistant?mode=sample", { waitUntil: "load" });
    await expect(page.getByText(/Sample Mode Active/i)).toBeVisible();
    const previewBtn = page.getByRole("button", { name: /Inspect Lines/i }).first();
    await expect(previewBtn).toBeVisible();
    await previewBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("118", { exact: true })).toBeVisible();
  });

  test("(b) /debugging Issue Triage board filters cards, opens split-view drawer, and copies GSoC PR draft", async ({
    page
  }) => {
    await page.goto("/debugging", { waitUntil: "load" });

    const loadSampleBtn = page.getByRole("button", {
      name: /Load Offline Sample Triage/i
    });
    await expect(loadSampleBtn).toBeVisible({ timeout: 5000 });
    await loadSampleBtn.click();

    // Filter pills
    const beginnerPill = page.getByRole("button", { name: /Beginner \/ GSoC Ready/i });
    await expect(beginnerPill).toBeVisible();
    await beginnerPill.click();

    const criticalPill = page.getByRole("button", { name: /Critical Bugs/i });
    await criticalPill.click();

    const tracebackPill = page.getByRole("button", { name: /Has Stack Trace/i });
    await tracebackPill.click();

    // Click first visible issue card
    const firstIssueBtn = page.getByRole("button", { name: /#2891/i }).first();
    if (await firstIssueBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await firstIssueBtn.click();
    } else {
      await page.locator("button:has-text('#')").first().click();
    }

    // Split-view investigation drawer & Copy GSoC PR Draft
    const copyPrBtn = page.getByRole("button", { name: /Copy GSoC PR Draft/i });
    await expect(copyPrBtn).toBeVisible({ timeout: 10000 });
    await copyPrBtn.click();
    await expect(page.getByRole("button", { name: /Copied PR Draft!/i })).toBeVisible();
  });

  test("(c) /settings Test Local Ollama Connection renders diagnostic panel without crashing", async ({
    page
  }) => {
    await page.goto("/settings", { waitUntil: "load" });
    const testBtn = page.getByRole("button", { name: /Test Local Ollama Connection/i });
    await expect(testBtn).toBeVisible();
    await testBtn.click();

    // Either Ollama is running (Connected) or offline/CORS diagnostic appears cleanly (both Unix & PowerShell commands)
    await expect(
      page.getByText(/OLLAMA_ORIGINS=|Local Ollama is reachable!/i).first()
    ).toBeVisible({ timeout: 10000 });
  });
});
