import { describe, it, expect } from "vitest";

/**
 * WCAG 2.1 Contrast & Relative Luminance Calculator
 * Verifies every real foreground/background pair in RepoPilot's
 * Cool Cloud / Midnight Slate + Sky Blue / Sea-Teal / Royal Violet palette.
 */
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((val) => {
    const s = val / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1: string, hex2: string): number {
  const lum1 = relativeLuminance(hexToRgb(hex1));
  const lum2 = relativeLuminance(hexToRgb(hex2));
  const brightest = Math.max(lum1, lum2);
  const darkest = Math.min(lum1, lum2);
  return Number(((brightest + 0.05) / (darkest + 0.05)).toFixed(2));
}

describe("WCAG 2.1 AA Contrast Verification (Sky Blue + Teal + Violet)", () => {
  describe("Light Theme Tokens (Cool Cloud + Sky Blue + Sea-Teal + Royal Violet)", () => {
    const SURFACE = "#FFFFFF";
    const BG = "#F6F9FC";
    const SURFACE_ALT = "#EDF3F9";
    const SKY_SURFACE = "#E0F2FE";
    const TEAL_SURFACE = "#E6F7F5";
    const WARNING_SURFACE = "#FEF9C3";
    const GREEN_SURFACE = "#E7F6EC";
    const DANGER_SURFACE = "#FFE4E6";
    const VIOLET_SURFACE = "#F1EBFF";

    it("Primary ink (#0F172A) meets WCAG AAA on surface and cloud background", () => {
      expect(contrastRatio("#0F172A", SURFACE)).toBeGreaterThanOrEqual(16.0);
      expect(contrastRatio("#0F172A", BG)).toBeGreaterThanOrEqual(16.0);
    });

    it("Secondary text (#283548) meets WCAG AAA on cloud background", () => {
      expect(contrastRatio("#283548", BG)).toBeGreaterThanOrEqual(10.0);
    });

    it("Muted/subtle text (#516178) meets WCAG AA across light surfaces", () => {
      expect(contrastRatio("#516178", SURFACE)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#516178", BG)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#516178", SURFACE_ALT)).toBeGreaterThanOrEqual(5.5);
    });

    it("Sky Blue text (#025C99) meets WCAG AA across cloud, surface-alt, and sky tint", () => {
      expect(contrastRatio("#025C99", SURFACE)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#025C99", BG)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#025C99", SURFACE_ALT)).toBeGreaterThanOrEqual(6.0);
      expect(contrastRatio("#025C99", SKY_SURFACE)).toBeGreaterThanOrEqual(6.0);
    });

    it("Primary Sky Blue button white text passes AA on default (#0270B8) and hover (#025C99)", () => {
      expect(contrastRatio("#FFFFFF", "#0270B8")).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#FFFFFF", "#025C99")).toBeGreaterThanOrEqual(6.5);
    });

    it("Complementary sea-teal tokens meet WCAG AA across surfaces", () => {
      expect(contrastRatio("#FFFFFF", "#0F766E")).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#0F5C56", BG)).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio("#0F5C56", TEAL_SURFACE)).toBeGreaterThanOrEqual(6.5);
    });

    it("Complementary royal violet (#6D28D9) and semantic statuses meet WCAG AA", () => {
      expect(contrastRatio("#6D28D9", BG)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#6D28D9", VIOLET_SURFACE)).toBeGreaterThanOrEqual(6.0);
      expect(contrastRatio("#BE123C", DANGER_SURFACE)).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#854D0E", WARNING_SURFACE)).toBeGreaterThanOrEqual(6.0);
      expect(contrastRatio("#166534", GREEN_SURFACE)).toBeGreaterThanOrEqual(6.0);
    });

    it("Decorative amber bar (#EAB308) fails text contrast and MUST NOT be used for text", () => {
      expect(contrastRatio("#EAB308", SURFACE)).toBeLessThan(4.5);
    });

    it("Cool border (#D5E0EC) provides subtle separation against surface", () => {
      expect(contrastRatio("#D5E0EC", SURFACE)).toBeGreaterThanOrEqual(1.2);
    });
  });

  describe("Dark Theme Tokens (Midnight Slate + Sky Blue + Sea-Teal + Soft Violet)", () => {
    const DARK_BG = "#070B12";
    const DARK_SURFACE = "#0D1420";
    const DARK_SURFACE_ALT = "#131D2E";
    const DARK_SKY_SURFACE = "#0C2538";
    const DARK_TEAL_SURFACE = "#0D2B2A";
    const DARK_VIOLET_SURFACE = "#1E1736";

    it("Primary dark ink (#F1F5F9) meets WCAG AAA", () => {
      expect(contrastRatio("#F1F5F9", DARK_BG)).toBeGreaterThanOrEqual(16.0);
      expect(contrastRatio("#F1F5F9", DARK_SURFACE)).toBeGreaterThanOrEqual(16.0);
    });

    it("Muted/subtle slate text (#94A3B8) meets WCAG AA across dark surfaces", () => {
      expect(contrastRatio("#94A3B8", DARK_BG)).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio("#94A3B8", DARK_SURFACE)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#94A3B8", DARK_SURFACE_ALT)).toBeGreaterThanOrEqual(6.0);
    });

    it("Primary Sky Blue button white text passes AA on default (#0270B8) and hover (#025C99)", () => {
      expect(contrastRatio("#FFFFFF", "#0270B8")).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#FFFFFF", "#025C99")).toBeGreaterThanOrEqual(6.5);
    });

    it("Sky (#7DD3FC), sea-teal (#5EEAD4), and violet (#C4B5FD) pass AA on cards and tints", () => {
      expect(contrastRatio("#7DD3FC", DARK_SURFACE)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#7DD3FC", DARK_SKY_SURFACE)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#5EEAD4", DARK_SURFACE)).toBeGreaterThanOrEqual(11.0);
      expect(contrastRatio("#5EEAD4", DARK_TEAL_SURFACE)).toBeGreaterThanOrEqual(9.5);
      expect(contrastRatio("#C4B5FD", DARK_SURFACE)).toBeGreaterThanOrEqual(9.5);
      expect(contrastRatio("#C4B5FD", DARK_VIOLET_SURFACE)).toBeGreaterThanOrEqual(8.5);
    });

    it("Semantic status text colors meet WCAG AA on midnight slate cards", () => {
      expect(contrastRatio("#FDA4AF", DARK_SURFACE)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#FDE047", DARK_SURFACE)).toBeGreaterThanOrEqual(13.0);
      expect(contrastRatio("#86EFAC", DARK_SURFACE)).toBeGreaterThanOrEqual(12.0);
    });
  });

  describe("CodeViewer Syntax Tokens (Midnight Slate Navy Viewport)", () => {
    it("Light mode navy code viewport (#0F1722) keeps every token >= 6.5:1", () => {
      const bg = "#0F1722";
      expect(contrastRatio("#E2E8F0", bg)).toBeGreaterThanOrEqual(14.0);
      expect(contrastRatio("#94A3B8", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#C4B5FD", bg)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#86EFAC", bg)).toBeGreaterThanOrEqual(12.0);
      expect(contrastRatio("#FCD34D", bg)).toBeGreaterThanOrEqual(12.0);
      expect(contrastRatio("#5EEAD4", bg)).toBeGreaterThanOrEqual(11.5);
      expect(contrastRatio("#7DD3FC", bg)).toBeGreaterThanOrEqual(10.0);
    });

    it("Dark mode navy code viewport (#0B111B) keeps every token >= 7.0:1", () => {
      const bg = "#0B111B";
      expect(contrastRatio("#E2E8F0", bg)).toBeGreaterThanOrEqual(15.0);
      expect(contrastRatio("#94A3B8", bg)).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio("#C4B5FD", bg)).toBeGreaterThanOrEqual(9.5);
      expect(contrastRatio("#86EFAC", bg)).toBeGreaterThanOrEqual(12.5);
      expect(contrastRatio("#FCD34D", bg)).toBeGreaterThanOrEqual(12.5);
      expect(contrastRatio("#5EEAD4", bg)).toBeGreaterThanOrEqual(12.0);
      expect(contrastRatio("#7DD3FC", bg)).toBeGreaterThanOrEqual(11.0);
    });
  });
});
