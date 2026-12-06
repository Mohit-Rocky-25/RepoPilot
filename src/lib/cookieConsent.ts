export type CookieConsentLevel = "all" | "essential";

export const COOKIE_CONSENT_NAME = "rp_cookie_consent";
export const COOKIE_CONSENT_OPEN_EVENT = "repopilot:open-cookie-settings";
export const COOKIE_CONSENT_CHANGED_EVENT = "repopilot:cookie-consent-changed";
const ONE_YEAR_SECONDS = 31536000;

export function getCookieConsent(): CookieConsentLevel | null {
  if (typeof document === "undefined") return null;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${COOKIE_CONSENT_NAME}=`)) continue;
    const val = decodeURIComponent(trimmed.slice(COOKIE_CONSENT_NAME.length + 1));
    if (val === "all" || val === "essential") {
      return val;
    }
  }
  return null;
}

export function setCookieConsent(level: CookieConsentLevel): void {
  if (typeof document === "undefined") return;
  const isHttps =
    typeof window !== "undefined" && window.location?.protocol === "https:";
  const secureFlag = isHttps ? "; Secure" : "";
  document.cookie = `${COOKIE_CONSENT_NAME}=${encodeURIComponent(
    level
  )}; max-age=${ONE_YEAR_SECONDS}; path=/; SameSite=Lax${secureFlag}`;

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_CHANGED_EVENT, { detail: level }));
  }
}

export function canUseOptionalStorage(): boolean {
  return getCookieConsent() === "all";
}

export function openCookieSettingsModal(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_OPEN_EVENT));
  }
}
