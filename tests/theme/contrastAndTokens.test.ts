import { describe, it, expect } from "vitest";

/**
 * WCAG 2.1 Contrast & Relative Luminance Calculator
 * Verifies every real foreground/background pair in RepoPilot's
 * Claude-inspired Warm Ivory / Terracotta / Slate-Teal / Espresso palette.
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

describe("WCAG 2.1 AA Contrast Verification (Warm Editorial Tokens)", () => {
  describe("Light Theme Tokens (Warm Ivory + Terracotta + Slate-Teal)", () => {
    const SURFACE = "#FFFFFF";
    const BG = "#FAF9F5";
    const SURFACE_ALT = "#F2EFE7";
    const CLAY_SURFACE = "#FBECE5";
    const TEAL_SURFACE = "#E6F2F1";
    const WARNING_SURFACE = "#FDF3DF";
    const GREEN_SURFACE = "#E7F3EC";
    const DANGER_SURFACE = "#FCEAE7";
    const FIG_SURFACE = "#F5EAF1";

    it("Primary ink (#1A1916) meets WCAG AAA on surface and ivory background", () => {
      expect(contrastRatio("#1A1916", SURFACE)).toBeGreaterThanOrEqual(16.0);
      expect(contrastRatio("#1A1916", BG)).toBeGreaterThanOrEqual(16.0);
    });

    it("Secondary text (#433F39) meets WCAG AAA on ivory background", () => {
      expect(contrastRatio("#433F39", BG)).toBeGreaterThanOrEqual(9.0);
    });

    it("Muted/subtle text (#625C53) meets WCAG AA across light surfaces", () => {
      expect(contrastRatio("#625C53", SURFACE)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#625C53", BG)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#625C53", SURFACE_ALT)).toBeGreaterThanOrEqual(5.5);
    });

    it("Terracotta text (#9E3E1C) meets WCAG AA across ivory, linen, and clay surfaces", () => {
      expect(contrastRatio("#9E3E1C", SURFACE)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#9E3E1C", BG)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#9E3E1C", SURFACE_ALT)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#9E3E1C", CLAY_SURFACE)).toBeGreaterThanOrEqual(5.5);
    });

    it("Primary terracotta button white text passes AA on default (#B8502A) and hover (#9B4120)", () => {
      expect(contrastRatio("#FFFFFF", "#B8502A")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#FFFFFF", "#9B4120")).toBeGreaterThanOrEqual(6.0);
    });

    it("Complementary slate-teal tokens meet WCAG AA across surfaces", () => {
      expect(contrastRatio("#FFFFFF", "#1F6E72")).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#16595C", BG)).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio("#16595C", TEAL_SURFACE)).toBeGreaterThanOrEqual(6.5);
    });

    it("Semantic status texts meet WCAG AA on both white and tinted surfaces", () => {
      expect(contrastRatio("#AE2C20", DANGER_SURFACE)).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio("#8A5200", WARNING_SURFACE)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#225C3E", GREEN_SURFACE)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#7A4069", FIG_SURFACE)).toBeGreaterThanOrEqual(6.0);
    });

    it("Decorative ochre bar (#C98A1C) fails text contrast and MUST NOT be used for text", () => {
      expect(contrastRatio("#C98A1C", SURFACE)).toBeLessThan(4.5);
    });

    it("Warm border (#E3DED3) provides subtle separation against surface", () => {
      expect(contrastRatio("#E3DED3", SURFACE)).toBeGreaterThanOrEqual(1.2);
    });
  });

  describe("Dark Theme Tokens (Warm Espresso + Terracotta + Seafoam Teal)", () => {
    const DARK_BG = "#141311";
    const DARK_SURFACE = "#1C1A17";
    const DARK_SURFACE_ALT = "#25221E";
    const DARK_CLAY_SURFACE = "#38221A";
    const DARK_TEAL_SURFACE = "#1A3031";

    it("Primary dark ivory ink (#F5F2EB) meets WCAG AAA", () => {
      expect(contrastRatio("#F5F2EB", DARK_BG)).toBeGreaterThanOrEqual(15.0);
      expect(contrastRatio("#F5F2EB", DARK_SURFACE)).toBeGreaterThanOrEqual(15.0);
    });

    it("Muted/subtle dark taupe text (#A0988C) meets WCAG AA across dark surfaces", () => {
      expect(contrastRatio("#A0988C", DARK_BG)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#A0988C", DARK_SURFACE)).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio("#A0988C", DARK_SURFACE_ALT)).toBeGreaterThanOrEqual(5.0);
    });

    it("Primary button white text passes AA on terracotta (#B8502A) and hover (#9B4120)", () => {
      expect(contrastRatio("#FFFFFF", "#B8502A")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#FFFFFF", "#9B4120")).toBeGreaterThanOrEqual(6.0);
    });

    it("Luminous terracotta (#EB916E) and seafoam teal (#78C7CA) pass AA on cards and tints", () => {
      expect(contrastRatio("#EB916E", DARK_SURFACE)).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio("#EB916E", DARK_CLAY_SURFACE)).toBeGreaterThanOrEqual(6.0);
      expect(contrastRatio("#78C7CA", DARK_SURFACE)).toBeGreaterThanOrEqual(8.0);
      expect(contrastRatio("#78C7CA", DARK_TEAL_SURFACE)).toBeGreaterThanOrEqual(6.5);
    });

    it("Semantic status text colors meet WCAG AA on espresso dark cards", () => {
      expect(contrastRatio("#F28B7E", DARK_SURFACE)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#ECC06A", DARK_SURFACE)).toBeGreaterThanOrEqual(9.5);
      expect(contrastRatio("#6CC496", DARK_SURFACE)).toBeGreaterThanOrEqual(7.5);
      expect(contrastRatio("#D49BC2", DARK_SURFACE)).toBeGreaterThanOrEqual(7.0);
    });
  });

  describe("CodeViewer Syntax Tokens (Warm Espresso Viewport)", () => {
    it("Light mode espresso code viewport (#171513) keeps every token >= 6.5:1", () => {
      const bg = "#171513";
      expect(contrastRatio("#F2ECE3", bg)).toBeGreaterThanOrEqual(14.0);
      expect(contrastRatio("#A69E92", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#E08E6D", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#8CC49E", bg)).toBeGreaterThanOrEqual(8.5);
      expect(contrastRatio("#EBC473", bg)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#7CC8C6", bg)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#B8A9E3", bg)).toBeGreaterThanOrEqual(8.0);
    });

    it("Dark mode espresso code viewport (#12100E) keeps every token >= 6.5:1", () => {
      const bg = "#12100E";
      expect(contrastRatio("#F2ECE3", bg)).toBeGreaterThanOrEqual(14.0);
      expect(contrastRatio("#A69E92", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#E08E6D", bg)).toBeGreaterThanOrEqual(6.5);
      expect(contrastRatio("#8CC49E", bg)).toBeGreaterThanOrEqual(8.5);
      expect(contrastRatio("#EBC473", bg)).toBeGreaterThanOrEqual(10.0);
      expect(contrastRatio("#7CC8C6", bg)).toBeGreaterThanOrEqual(9.0);
      expect(contrastRatio("#B8A9E3", bg)).toBeGreaterThanOrEqual(8.0);
    });
  });
});
