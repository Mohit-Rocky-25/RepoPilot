"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FolderTree,
  FolderArchive,
  Search,
  Cpu,
  Bug,
  GitPullRequest,
  Settings,
  Bot,
  BookOpen,
  Activity,
  Compass,
  Home
} from "lucide-react";
import { FourDots } from "@/components/ui/signature/FourDots";
import { RepoPilotLogo } from "@/components/ui/RepoPilotLogo";
import { openCookieSettingsModal } from "@/lib/cookieConsent";
import { APP_VERSION_LABEL } from "@/lib/version";

interface NavItem {
  name: string;
  href: string;
  icon: React.ReactNode;
}

const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Workspace",
    items: [
      { name: "Home", href: "/", icon: <Home className="w-4 h-4" /> },
      { name: "My Workplace", href: "/workplace", icon: <FolderArchive className="w-4 h-4" /> },
      { name: "Code Explorer", href: "/explore", icon: <FolderTree className="w-4 h-4" /> },
      { name: "Search & Symbols", href: "/search", icon: <Search className="w-4 h-4" /> },
      { name: "Architecture Map", href: "/architecture", icon: <Cpu className="w-4 h-4" /> },
      { name: "Saved Workspaces", href: "/history", icon: <FolderArchive className="w-4 h-4" /> }
    ]
  },
  {
    title: "Analysis",
    items: [
      { name: "Code Assistant", href: "/assistant", icon: <Bot className="w-4 h-4" /> },
      { name: "Bug Investigation", href: "/debugging", icon: <Bug className="w-4 h-4" /> },
      { name: "Patch Review", href: "/patches", icon: <GitPullRequest className="w-4 h-4" /> }
    ]
  },
  {
    title: "Resources",
    items: [
      { name: "Examples", href: "/examples", icon: <Compass className="w-4 h-4" /> },
      { name: "Local AI (Ollama)", href: "/settings/ai", icon: <Activity className="w-4 h-4" /> },
      { name: "Settings & Token", href: "/settings", icon: <Settings className="w-4 h-4" /> },
      { name: "Documentation", href: "/docs", icon: <BookOpen className="w-4 h-4" /> }
    ]
  }
];

export const Sidebar: React.FC = () => {
  const pathname = usePathname();

  return (
    <aside className="hidden md:flex w-56 lg:w-64 bg-theme-surface border-r border-theme-border flex-col shrink-0 select-none">
      <Link
        href="/"
        title="Go to RepoPilot Home"
        className="h-14 flex items-center px-4 border-b border-theme-border gap-2.5 hover:bg-theme-surface-alt transition-colors group"
      >
        <RepoPilotLogo size={20} variant="mark" />
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold text-[15px] tracking-tight text-theme-text group-hover:text-theme-blue-text transition-colors truncate">
            RepoPilot
          </span>
          <span className="text-[11px] font-mono font-medium px-1.5 py-0.5 rounded bg-theme-surface-alt text-theme-text-muted border border-theme-border shrink-0">
            {APP_VERSION_LABEL}
          </span>
        </div>
      </Link>

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {SECTIONS.map((sec) => (
          <div key={sec.title}>
            <div className="px-2.5 pb-1.5 text-[11px] tracking-wider text-theme-text-muted uppercase font-semibold">
              {sec.title}
            </div>
            <div className="space-y-0.5">
              {sec.items.map((item) => {
                const isActive =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-2.5 px-2.5 py-2 text-[13px] rounded-md border-l-2 transition-colors ${
                      isActive
                        ? "border-theme-blue bg-theme-blue-surface/60 text-theme-blue-text font-semibold"
                        : "border-transparent text-theme-text-muted font-medium hover:text-theme-text hover:bg-theme-surface-alt"
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="truncate">{item.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-theme-border bg-theme-surface text-[11px] text-theme-text-muted flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={openCookieSettingsModal}
          className="inline-flex items-center gap-1.5 font-medium hover:text-theme-blue-text transition-colors cursor-pointer whitespace-nowrap"
        >
          <FourDots size="xs" />
          <span>Cookies</span>
        </button>
        <span className="text-theme-green-text font-medium whitespace-nowrap">Read-only</span>
      </div>
    </aside>
  );
};
