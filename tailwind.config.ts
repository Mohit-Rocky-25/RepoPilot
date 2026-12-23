import type { Config } from "tailwindcss";

/** A theme variable that also works with an opacity, as in `bg-theme-blue/10`. */
const color = (variable: string) =>
  (({ opacityValue }: { opacityValue?: string }) =>
    opacityValue !== undefined && !Number.isNaN(Number(opacityValue))
      ? `color-mix(in srgb, var(${variable}) ${Math.round(Number(opacityValue) * 100)}%, transparent)`
      : `var(${variable})`) as unknown as string;

const config: Config = {
  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
    "./packages/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        theme: {
          bg: color("--color-bg"),
          surface: color("--color-surface"),
          "surface-alt": color("--color-surface-alt"),
          border: color("--color-border"),
          "border-subtle": color("--color-border-subtle"),
          "border-hover": color("--color-border-hover"),
          text: color("--color-text"),
          "text-secondary": color("--color-text-secondary"),
          "text-muted": color("--color-text-muted"),
          "text-subtle": color("--color-text-subtle"),
          blue: color("--color-blue"),
          "blue-hover": color("--color-blue-hover"),
          "primary-hover": color("--color-primary-hover"),
          "blue-text": color("--color-blue-text"),
          "blue-surface": color("--color-blue-surface"),
          teal: color("--color-teal"),
          "teal-text": color("--color-teal-text"),
          "teal-surface": color("--color-teal-surface"),
          red: color("--color-red"),
          "red-surface": color("--color-danger-surface"),
          danger: color("--color-danger-text"),
          "danger-text": color("--color-danger-text"),
          "danger-surface": color("--color-danger-surface"),
          yellow: color("--color-yellow"),
          "yellow-surface": color("--color-warning-surface"),
          warning: color("--color-warning-text"),
          "warning-text": color("--color-warning-text"),
          "warning-surface": color("--color-warning-surface"),
          green: color("--color-green"),
          "green-text": color("--color-green-text"),
          "green-surface": color("--color-green-surface"),
          purple: color("--color-purple"),
          "purple-surface": color("--color-purple-surface"),
          "code-bg": color("--code-bg"),
          "code-header-bg": color("--code-header-bg"),
          "code-border": color("--code-border"),
          "code-text": color("--code-text"),
          "code-muted": color("--code-muted"),
          "code-comment": color("--code-comment"),
          "code-keyword": color("--code-keyword"),
          "code-string": color("--code-string"),
          "code-number": color("--code-number"),
          "code-type": color("--code-type"),
          "code-fn": color("--code-fn"),
          "code-line": color("--code-line"),
          "code-mark": color("--code-mark")
        },
        linear: {
          canvas: color("--linear-canvas"),
          surface1: color("--linear-surface-1"),
          surface2: color("--linear-surface-2"),
          surface3: color("--linear-surface-3"),
          surface4: color("--linear-surface-4"),
          accent: color("--linear-accent"),
          accentHover: color("--linear-accent-hover"),
          textMain: color("--linear-text-main"),
          textSecondary: color("--linear-text-secondary"),
          textMuted: color("--linear-text-muted"),
          textTertiary: color("--linear-text-tertiary"),
          borderSubtle: color("--linear-border-subtle"),
          borderDefault: color("--linear-border-default"),
          borderStrong: color("--linear-border-strong"),
          success: color("--linear-success"),
          warning: color("--linear-warning"),
          danger: color("--linear-danger")
        },
        console: {
          bg: color("--console-bg"),
          surface: color("--console-surface"),
          subtle: color("--console-subtle"),
          elevated: color("--console-elevated"),
          border: color("--console-border"),
          borderHover: color("--console-border-hover"),
          text: color("--console-text"),
          muted: color("--console-muted"),
          dim: color("--console-dim"),
          accent: color("--console-accent"),
          accentHover: color("--console-accent-hover"),
          violet: color("--console-violet"),
          success: color("--console-success"),
          warning: color("--console-warning"),
          danger: color("--console-danger")
        }
      },
      borderRadius: {
        xs: "4px",
        sm: "4px",
        DEFAULT: "6px",
        md: "6px",
        lg: "8px",
        xl: "12px",
        "2xl": "16px",
        full: "9999px"
      },
      fontFamily: {
        serif: [
          "var(--font-serif)",
          "Newsreader",
          "Georgia",
          "Cambria",
          "Times New Roman",
          "serif"
        ],
        sans: [
          "var(--font-sans)",
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "sans-serif"
        ],
        mono: [
          "var(--font-mono)",
          "JetBrains Mono",
          "SFMono-Regular",
          "Menlo",
          "monospace"
        ]
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgba(60, 64, 67, 0.08)",
        sm: "0 1px 3px 0 rgba(60, 64, 67, 0.12), 0 1px 2px 0 rgba(60, 64, 67, 0.06)",
        md: "0 4px 6px -1px rgba(60, 64, 67, 0.12), 0 2px 4px -1px rgba(60, 64, 67, 0.06)",
        lg: "0 10px 15px -3px rgba(60, 64, 67, 0.12), 0 4px 6px -2px rgba(60, 64, 67, 0.05)",
        card: "0 1px 3px 0 rgba(60, 64, 67, 0.1), 0 1px 2px 0 rgba(60, 64, 67, 0.06)",
        "card-hover": "0 4px 12px 0 rgba(60, 64, 67, 0.15)"
      }
    }
  },
  plugins: []
};

export default config;
