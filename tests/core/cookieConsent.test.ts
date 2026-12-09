import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import {
  COOKIE_CONSENT_NAME,
  getCookieConsent,
  setCookieConsent,
  canUseOptionalStorage
} from "@/lib/cookieConsent";

describe("cookieConsent (Phase 4)", () => {
  beforeEach(() => {
    let cookieJar = "";
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        get cookie() {
          return cookieJar;
        },
        set cookie(val: string) {
          const [pair] = val.split(";");
          cookieJar = pair.trim();
        }
      }
    });
  });

  it("returns null and disables optional storage when unset", () => {
    expect(getCookieConsent()).toBeNull();
    expect(canUseOptionalStorage()).toBe(false);
  });

  it("stores essential consent and keeps optional storage disabled", () => {
    setCookieConsent("essential");
    expect(getCookieConsent()).toBe("essential");
    expect(canUseOptionalStorage()).toBe(false);
    expect(document.cookie).toContain(`${COOKIE_CONSENT_NAME}=essential`);
  });

  it("stores all consent and enables optional storage", () => {
    setCookieConsent("all");
    expect(getCookieConsent()).toBe("all");
    expect(canUseOptionalStorage()).toBe(true);
  });

  it("renders a native blocking top-layer <dialog> gate until consent is chosen", () => {
    const componentPath = path.resolve(process.cwd(), "src/components/CookieConsent.tsx");
    const source = fs.readFileSync(componentPath, "utf8");

    expect(source).toContain("<dialog");
    expect(source).toContain("dialog.showModal()");
    expect(source).toContain("onCancel={handleCancel}");
    expect(source).toContain('closedby: "none"');
    expect(source).toContain("Accept All &amp; Continue");
    expect(source).toContain("Essential Only");
    expect(source).not.toContain('role="dialog"');
    expect(source).not.toContain("aria-modal");
  });
});
