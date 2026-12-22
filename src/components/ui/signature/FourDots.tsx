import React from "react";

export interface FourDotsProps {
  className?: string;
  size?: "xs" | "sm" | "md" | "lg";
  animated?: boolean;
}

const DOT_SIZES = {
  xs: "w-1.5 h-1.5",
  sm: "w-2 h-2",
  md: "w-2.5 h-2.5",
  lg: "w-3 h-3"
};

/**
 * Signature status motif:
 * - Light Mode: Google 4-dot cluster (Blue, Red, Yellow, Green)
 * - Dark Mode: Original Linear single violet status pulse
 */
export const FourDots: React.FC<FourDotsProps> = ({
  className = "",
  size = "sm",
  animated = false
}) => {
  const dotSize = DOT_SIZES[size];
  const animClass = animated ? "animate-pulse" : "";

  return (
    <div
      aria-hidden="true"
      className={`inline-flex items-center gap-1.5 shrink-0 select-none ${className}`}
    >
      {/* Light Theme: Warm editorial 4-dot motif (Terracotta, Teal, Ochre, Sage) */}
      <div className="inline-flex items-center gap-1.5 dark:hidden">
        <span className={`${dotSize} rounded-full bg-theme-blue ${animClass}`} />
        <span className={`${dotSize} rounded-full bg-theme-teal ${animClass}`} />
        <span className={`${dotSize} rounded-full bg-theme-yellow ${animClass}`} />
        <span className={`${dotSize} rounded-full bg-theme-green ${animClass}`} />
      </div>

      {/* Dark Theme: Subtle Terracotta + Teal dual dot */}
      <span className="hidden dark:inline-flex items-center gap-1">
        <span className="w-2 h-2 rounded-full bg-theme-blue animate-pulse" />
        <span className="w-1.5 h-1.5 rounded-full bg-theme-teal opacity-80" />
      </span>
    </div>
  );
};
