import React from "react";

export interface TopColorBarProps {
  className?: string;
  height?: string;
}

/**
 * Signature 4-color top bar (Sky Blue, Sea-Teal, Royal Violet, Emerald)
 * Equal 25% width segments in Light Mode; hidden in Dark Mode.
 */
export const TopColorBar: React.FC<TopColorBarProps> = ({
  className = "",
  height = "h-[3.5px]"
}) => {
  return (
    <div
      aria-hidden="true"
      className={`w-full ${height} flex shrink-0 select-none overflow-hidden dark:hidden ${className}`}
    >
      <div className="w-1/4 h-full bg-theme-blue" />
      <div className="w-1/4 h-full bg-theme-teal" />
      <div className="w-1/4 h-full bg-theme-purple" />
      <div className="w-1/4 h-full bg-theme-green" />
    </div>
  );
};
