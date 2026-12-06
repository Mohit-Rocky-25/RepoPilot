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
});
