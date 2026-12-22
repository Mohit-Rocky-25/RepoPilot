import React from "react";

export type AccentColor = "blue" | "red" | "yellow" | "green" | "auto";

export interface AccentCardProps extends React.HTMLAttributes<HTMLDivElement> {
  accent?: AccentColor;
  index?: number;
  interactive?: boolean;
}

const ACCENT_CLASS_ROTATION = [
  "bg-theme-blue",
  "bg-theme-red",
  "bg-theme-yellow",
  "bg-theme-green"
] as const;

const ACCENT_CLASS_MAP: Record<"blue" | "red" | "yellow" | "green", string> = {
  blue: "bg-theme-blue",
  red: "bg-theme-red",
  yellow: "bg-theme-yellow",
  green: "bg-theme-green"
};

/**
 * Deterministic AccentCard:
 * - Light Mode: Card with a subtle 3px left accent bar based on explicit accent or index (defaults to 0).
 * - Dark Mode: Clean Obsidian card with border hover highlight.
 */
export const AccentCard: React.FC<AccentCardProps> = ({
  children,
  accent = "auto",
  index,
  interactive = false,
  className = "",
  style,
  ...props
}) => {
  const resolvedClass =
    accent !== "auto" && ACCENT_CLASS_MAP[accent]
      ? ACCENT_CLASS_MAP[accent]
      : ACCENT_CLASS_ROTATION[Math.abs(index ?? 0) % ACCENT_CLASS_ROTATION.length];

  return (
    <div
      className={`relative bg-theme-surface border border-theme-border rounded-xl shadow-xs overflow-hidden transition-colors duration-150 ${
        interactive ? "hover:border-theme-border-hover cursor-pointer" : ""
      } ${className}`}
      style={style}
      {...props}
    >
      <div
        aria-hidden="true"
        className={`dark:hidden absolute left-0 top-0 bottom-0 w-[3px] pointer-events-none ${resolvedClass}`}
      />
      {children}
    </div>
  );
};
