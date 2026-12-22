import { describe, it, expect } from "vitest";

/**
 * WCAG 2.1 Contrast & Relative Luminance Calculator
 * Verifies every real foreground/background pair rendered in RepoPilot.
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

describe("WCAG 2.1 AA Contrast Verification (Semantic Tokens)", () => {
  describe("Light Theme Tokens", () => {
    const SURFACE = "#FFFFFF";
    const BG = "#F8F9FA";
    const SURFACE_ALT = "#F1F3F4";
    const BLUE_SURFACE = "#E8F0FE";
    const WARNING_SURFACE = "#FEF7E0";
    const GREEN_SURFACE = "#E6F4EA";

    it("Primary text (#202124) meets WCAG AAA on surface and background", () => {
      expect(contrastRatio("#202124", SURFACE)).toBeGreaterThanOrEqual(15.0);
      expect(contrastRatio("#202124", BG)).toBeGreaterThanOrEqual(14.0);
    });

    it("Secondary text (#3C4043) meets WCAG AAA on light backgrounds", () => {
      expect(contrastRatio("#3C4043", BG)).toBeGreaterThanOrEqual(9.0);
    });

    it("Muted/subtle text (#5F6368) meets WCAG AA on surface, bg, and surface-alt", () => {
      expect(contrastRatio("#5F6368", SURFACE)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#5F6368", BG)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#5F6368", SURFACE_ALT)).toBeGreaterThanOrEqual(4.5);
    });

    it("Blue text token (#185ABC) meets WCAG AA across all light surfaces", () => {
      expect(contrastRatio("#185ABC", SURFACE)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#185ABC", BG)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#185ABC", SURFACE_ALT)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#185ABC", BLUE_SURFACE)).toBeGreaterThanOrEqual(4.5);
    });

    it("Primary button white text meets WCAG AA on default (#1A73E8) and hover (#174EA6)", () => {
      expect(contrastRatio("#FFFFFF", "#1A73E8")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#FFFFFF", "#174EA6")).toBeGreaterThanOrEqual(7.0);
    });

    it("Danger text (#D93025) meets WCAG AA on surface", () => {
      expect(contrastRatio("#D93025", SURFACE)).toBeGreaterThanOrEqual(4.5);
    });

    it("Warning text (#9A5200) exceeds 5.0:1 on #FEF7E0 and #FFFFFF", () => {
      expect(contrastRatio("#9A5200", WARNING_SURFACE)).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#9A5200", SURFACE)).toBeGreaterThanOrEqual(5.5);
    });

    it("Yellow accent (#FBBC04) FAILS text contrast and MUST NOT be used for text", () => {
      expect(contrastRatio("#FBBC04", SURFACE)).toBeLessThan(4.5);
    });

    it("Green text (#137333) meets WCAG AA on #FFFFFF and #E6F4EA", () => {
      expect(contrastRatio("#137333", SURFACE)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#137333", GREEN_SURFACE)).toBeGreaterThanOrEqual(4.5);
    });

    it("Border (#DADCE0) provides subtle division against surface", () => {
      expect(contrastRatio("#DADCE0", SURFACE)).toBeGreaterThanOrEqual(1.2);
    });
  });

  describe("Dark Theme Tokens", () => {
    const DARK_BG = "#010102";
    const DARK_SURFACE = "#0F1011";
    const DARK_SURFACE_ALT = "#141516";
    const DARK_BLUE_SURFACE = "#1E1B4B";

    it("Primary dark text (#F7F8F8) meets WCAG AAA", () => {
      expect(contrastRatio("#F7F8F8", DARK_BG)).toBeGreaterThanOrEqual(15.0);
      expect(contrastRatio("#F7F8F8", DARK_SURFACE)).toBeGreaterThanOrEqual(15.0);
    });

    it("Muted/subtle dark text (#8A8F98) meets WCAG AA across dark surfaces", () => {
      expect(contrastRatio("#8A8F98", DARK_BG)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#8A8F98", DARK_SURFACE)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#8A8F98", DARK_SURFACE_ALT)).toBeGreaterThanOrEqual(4.5);
    });

    it("Primary button white text passes AA on #5E6AD2 and #4F5BC0 hover (and proves old #828FFF failed)", () => {
      expect(contrastRatio("#FFFFFF", "#5E6AD2")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#FFFFFF", "#4F5BC0")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#FFFFFF", "#828FFF")).toBeLessThan(4.5);
    });

    it("Dark blue text token (#8FA0FF) exceeds 6.5:1 on #0F1011 and 5.0:1 on #1E1B4B (vs raw #5E6AD2)", () => {
      expect(contrastRatio("#8FA0FF", DARK_SURFACE)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#8FA0FF", DARK_BLUE_SURFACE)).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#5E6AD2", DARK_SURFACE)).toBeLessThan(4.5);
      expect(contrastRatio("#5E6AD2", DARK_BLUE_SURFACE)).toBeLessThan(4.5);
    });

    it("Semantic status text colors meet WCAG AA on dark surfaces", () => {
      expect(contrastRatio("#F87171", DARK_SURFACE)).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#FBBF24", DARK_SURFACE)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#34D399", DARK_SURFACE)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#A855F7", DARK_SURFACE)).toBeGreaterThanOrEqual(4.5);
    });
  });

  describe("CodeViewer Syntax Tokens (Light & Dark Viewports)", () => {
    it("Light mode dark code viewport (#14171C) keeps every token >= 6.5:1", () => {
      const bg = "#14171C";
      expect(contrastRatio("#E8EAED", bg)).toBeGreaterThanOrEqual(12.0);
      expect(contrastRatio("#9AA0A6", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#C58AF9", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#81C995", bg)).toBeGreaterThanOrEqual(8.0);
      expect(contrastRatio("#FDD663", bg)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#78D9EC", bg)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#8AB4F8", bg)).toBeGreaterThanOrEqual(7.0);
    });

    it("Dark mode obsidian code viewport (#08090A) keeps every token >= 5.5:1", () => {
      const bg = "#08090A";
      expect(contrastRatio("#F7F8F8", bg)).toBeGreaterThanOrEqual(15.0);
      expect(contrastRatio("#8A8F98", bg)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#C4B5FD", bg)).toBeGreaterThanOrEqual(8.0);
      expect(contrastRatio("#6EE7B7", bg)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#FCD34D", bg)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#67E8F9", bg)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#93C5FD", bg)).toBeGreaterThanOrEqual(8.0);
    });
  });
});
