import { test, expect } from "@playwright/test";
import sample from "../../src/data/swrSample.json";

const ROUTES = [
  "/",
  "/saved",
  "/issues",
  "/explore",
  "/architecture",
  "/search",
  "/debugging",
  "/debugging/patch",
  "/assistant?mode=sample",
  "/docs",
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
    // Demos call the live API; answer from fixtures so the suite does not depend on GitHub
    await page.route("**/api/ai/ask", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          answer: "`initFocus` is defined in [src/_internal/utils/web-preset.ts:29-41#initFocus].",
          citations: [
            {
              repoKey: "vercel/swr",
              commitSha: sample.sha,
              filePath: sample.excerpt.path,
              startLine: 29,
              endLine: 41,
              codeSnippet: "const initFocus = (callback: () => void) => {"
            }
          ],
          confidence: "high",
          modelUsed: "deterministic-knowledge-base"
        })
      })
    );
    await page.route("**/api/github/file**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, path: sample.excerpt.path, content: sample.excerpt.code })
      })
    );
    await page.route("**/api/github/issues**", (route) => {
      const issue = {
        number: 101,
        title: "Test fixture: crash when the callback is missing",
        html_url: "https://example.com/issues/101",
        state: "open",
        labels: [{ name: "bug" }, { name: "good first issue" }],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-02T00:00:00Z",
        comments: 0,
        body: "Crash on focus.\n```\nTypeError: callback is not a function\n    at onOnline (src/_internal/utils/web-preset.ts:47:5)\n```"
      };
      const single = new URL(route.request().url()).searchParams.has("issue");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(single ? { issue, linkedPrs: [], searchRateLimited: false } : [issue])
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

  test("(a) /assistant?mode=sample answers live from the demo repository and opens line-numbered code", async ({
    page
  }) => {
    await page.goto("/assistant?mode=sample", { waitUntil: "load" });
    await expect(page.getByText(/live answers from/i)).toBeVisible();
    const previewBtn = page.getByRole("button", { name: /Inspect Lines/i }).first();
    await expect(previewBtn).toBeVisible();
    await previewBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("29", { exact: true })).toBeVisible();
  });

  test("(b) /debugging Issue Triage board filters cards, opens split-view drawer, and copies GSoC PR draft", async ({
    page
  }) => {
    await page.goto("/debugging", { waitUntil: "load" });

    const loadSampleBtn = page.getByRole("button", {
      name: /Try with vercel\/swr issues/i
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
    await page.getByRole("button", { name: /#101/ }).first().click();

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
