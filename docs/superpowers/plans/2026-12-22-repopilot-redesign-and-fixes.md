# RepoPilot Redesign & End-to-End Reliability Plan

> **For agentic workers:** Parallel subagent execution with strict disjoint file ownership per wave, followed by full verification (`security:scan`, `theme:check`, `lint`, `typecheck`, `vitest`, `next build`, Playwright E2E + `axe` + visual screenshot inspection).

**Goal:** Replace the over-centered, card-heavy landing page and global chrome with a crisp left-aligned engineering workbench UI, fix every verified P0/P1/P2 functional/security/UX defect in the repo-response and debugging pipeline and all interior routes, and replace false-green E2E tests with real assertions.

**Architecture:** Three sequential waves of disjoint parallel workers so no two agents touch the same file: Wave 1 (Design System/Landing/Shell + GitHub/Ingestion/Cache/API + AI/Debugging/Python Engine), Wave 2 (Contexts/Auth/Modals/Sanitization + Debugging Workbench/Patches + Remaining Routes), Wave 3 (Tests/Contracts/Visual QA & Final Build Gate).

**Tech Stack:** Next.js 14.2, React 18, TypeScript 5.6, Tailwind CSS 3.4, Framer Motion 15, Tree-sitter WASM, Vitest 2.1, Playwright 1.64, `@axe-core/playwright`, Python Engine (FastAPI/httpx/LibCST).

## Global Constraints
- Default theme MUST remain `"light"` under storage key `"repopilot-theme"`, honoring `data-theme` + `colorScheme` + `repopilot-theme-change` event.
- `ThemeSwitcher` MUST keep `div[role="radiogroup"][aria-label="Theme selection"]` and `Light theme` / `Dark theme` / `System theme` radio buttons with ArrowRight/ArrowLeft cycling.
- `TopColorBar` stays rendered visibly as the first `div[aria-hidden="true"]` on `/` in light mode (without overlapping scroll-progress bar).
- Hero keeps `input[placeholder*="github.com"]` and submit button matching `/Begin Exploration/i`.
- Zero hardcoded hex colors in `src/components` / `src/app` `.tsx` (except allowlisted files in `scripts/theme_check.js`).
- Preserve `tests/ai/honestClaims.test.ts` and `tests/ai/modelSetupGuidance.test.ts` constraints.
- Zero `innerHTML` / unescaped HTML writes; strict SSRF validation on caller-supplied AI base URLs; no cross-user private-repo cache leakage.
- Reserve `font-mono` strictly for code, paths, SHAs, CLI commands, and tabular metrics — not prose/headings/buttons.

## Review Focus
1. Unauthenticated user imports a public repo -> real tree loads via `commitSha` tarball (skipping symlinks/PAX) or flagged Git Trees fallback -> `file.content` hydrates for Search/Architecture/Debugging without cross-user cache leaks.
2. Local folder repo loaded in browser -> `/assistant`, `/search`, `/debugging`, and `/patches` work cleanly from in-memory `files[]` without calling GitHub with `owner: "local"` or Python with `local://workspace/...`.
3. `/api/debugging/analyze` receives a large/local repo or rejected AI diff -> payload stays under 128 KB, `validateAiEndpoint()` rejects SSRF URLs, and `aiStatus`/`aiNote` honestly reflects rejection instead of green `"validated in memory"`.
4. Issue Triage with PR-heavy repo or Refresh click -> PRs excluded server-side, `forceRefresh` bypasses 10-min cache, Sample Triage does not auto-reset when a repo is loaded, and `/patches` reports `"Source Unavailable"` instead of `"Hunk Mismatch"` when source is missing.
5. Every route at 360px, 390px, 768px, and 1280px in both light and dark modes -> zero clipped headers, zero horizontal overflow, WCAG AA contrast (`>= 4.5:1` real rendered pairs), zero undefined Tailwind tokens, and zero silent E2E skips.

---

### Wave 1A — Design System, Tokens, Landing Page & Shell Redesign
- Files: `src/lib/version.ts` (new), `src/lib/clipboard.ts`, `src/lib/download.ts` (new), `src/styles/globals.css`, `tailwind.config.ts`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/components/landing/*`, `src/components/layout/*`, `src/components/ui/*`, `src/components/CookieConsent.tsx`, `tests/theme/contrastAndTokens.test.ts`

### Wave 1B — GitHub Ingestion, Tarball, Cache Scoping & Core APIs
- Files: `packages/core/src/schemas.ts`, `packages/github/src/client.ts`, `packages/github/src/repoCache.ts`, `packages/github/src/cache.ts`, `packages/github/src/tarballExtractor.ts`, `packages/analysis/src/architectureAnalyzer.ts`, `src/lib/serverIndexCache.ts`, `src/lib/rawCdnFetcher.ts`, `src/lib/githubTreeAuth.ts`, `src/lib/resolveServerGitHubAuth.ts`, `src/app/api/github/*`, `src/app/api/search/route.ts`, `src/app/api/architecture/route.ts`

### Wave 1C — AI Ask, Debugging Analyze, Diff Verifier & Python Engine
- Files: `packages/ai/src/knowledgeBase.ts`, `packages/ai/src/providers/openaiCompatibleProvider.ts`, `packages/debugging/src/stackTraceParser.ts`, `packages/debugging/src/hypothesisEngine.ts`, `packages/debugging/src/typeChecker.ts`, `src/app/api/ai/ask/route.ts`, `src/app/api/debugging/analyze/route.ts`, `src/lib/engineClient.ts`, `src/lib/debugWorkbench.ts`, `src/lib/security.ts`, `src/lib/rateLimiter.ts`, `python-engine/src/repopilot/*`

### Wave 2A — Contexts, Auth, Modals & Report/SVG Security
- Files: `src/auth.ts`, `src/app/api/ai/capabilities/route.ts`, `src/app/api/auth/github/login/route.ts`, `src/context/*`, `src/components/auth/*`, `src/components/modals/*`, `src/lib/reportGenerator.ts`, `src/lib/svgSanitizer.ts`

### Wave 2B — Debugging Workbench & Patches UI
- Files: `src/app/debugging/page.tsx`, `src/components/debugging/*`, `src/app/patches/page.tsx`

### Wave 2C — All Remaining App Routes & Components
- Files: `src/app/explore/page.tsx`, `src/components/explorer/FileTree.tsx`, `src/app/architecture/page.tsx`, `src/components/architecture/*`, `src/app/search/page.tsx`, `src/app/assistant/page.tsx`, `src/components/assistant/*`, `src/app/history/page.tsx`, `src/app/workplace/page.tsx`, `src/app/settings/page.tsx`, `src/app/settings/ai/page.tsx`, `src/app/docs/page.tsx`, `src/app/examples/page.tsx`, `src/app/login/page.tsx`, `src/app/forbidden/page.tsx`, `src/app/error.tsx`, `src/app/not-found.tsx`

### Wave 3 — Tests, Verification & Final Report
- Update `tests/e2e/repopilot-flows.spec.ts`, `audit.spec.ts`, `mobile-responsiveness.spec.ts`, `theme.spec.ts` to eliminate silent skips and enable `color-contrast` in `axe-core`; add targeted unit tests for all P0/P1 fixes.
- Run full verification suite (`security:scan`, `theme:check`, `lint`, `typecheck`, `vitest`, `next build`, Playwright E2E) and visually inspect captured desktop & mobile screenshots.
