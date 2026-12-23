"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FolderTree, Cpu, Bot, Bug, CircleDot } from "lucide-react";

interface TabItem {
  name: string;
  href: string;
  icon: React.ReactNode;
}

const TABS: TabItem[] = [
  { name: "Explore", href: "/explore", icon: <FolderTree className="w-5 h-5" /> },
  { name: "Map", href: "/architecture", icon: <Cpu className="w-5 h-5" /> },
  { name: "Issue", href: "/issues", icon: <CircleDot className="w-5 h-5" /> },
  { name: "Ask", href: "/assistant", icon: <Bot className="w-5 h-5" /> },
  { name: "Debug", href: "/debugging", icon: <Bug className="w-5 h-5" /> }
];

export const BottomTabBar: React.FC = () => {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile primary navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-theme-surface/95 backdrop-blur-sm border-t border-theme-border pb-safe shadow-md select-none"
    >
      <div className="flex items-stretch justify-around h-14 px-2">
        {TABS.map((tab) => {
          const isActive =
            tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex-1 flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 transition-colors cursor-pointer ${
                isActive
                  ? "text-theme-blue-text font-semibold"
                  : "text-theme-text-muted hover:text-theme-text"
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-3 right-3 h-[2px] bg-theme-blue rounded-b"
                />
              )}
              <span className="shrink-0">{tab.icon}</span>
              <span className="text-[11px] leading-tight mt-0.5">{tab.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
