"use client";

import React, { useEffect, useState } from "react";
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
import { useRepository } from "@/context/RepositoryContext";

interface NavItem {
  name: string;
  href: string;
  icon: React.ReactNode;
  badge?: string;
}

export const Sidebar: React.FC = () => {
  const pathname = usePathname();
  const { aiConfig } = useRepository();
  const [assistantBadge, setAssistantBadge] = useState<string>("Grounded");

  useEffect(() => {
    const syncBadge = () => {
      try {
        const storedProvider = sessionStorage.getItem("REPOPILOT_AI_PROVIDER");
        const hasByoKey = Boolean(sessionStorage.getItem("REPOPILOT_BYO_AI_KEY"));
        if (storedProvider === "openai-compatible" && hasByoKey) {
          setAssistantBadge("BYO AI");
          return;
        }
        if (storedProvider === "hosted" && aiConfig.isAvailable) {
          setAssistantBadge("Hosted AI");
          return;
        }
      } catch {}

      if (aiConfig.provider === "ollama" && aiConfig.isAvailable) {
        setAssistantBadge("Ollama");
      } else if (aiConfig.isAvailable && aiConfig.modelName === "hosted-free-tier") {
        setAssistantBadge("Hosted AI");
      } else {
        setAssistantBadge("Grounded");
      }
    };

    syncBadge();
    window.addEventListener("repopilot-ai-mode-change", syncBadge);
    return () => window.removeEventListener("repopilot-ai-mode-change", syncBadge);
  }, [aiConfig.provider, aiConfig.isAvailable, aiConfig.modelName]);

  const sections: { title: string; items: NavItem[] }[] = [
    {
      title: "Workspace",
      items: [
        {
          name: "Home / Overview",
          href: "/",
          icon: <Home className="w-4 h-4" />
        },
        {
          name: "My Workplace",
          href: "/workplace",
          icon: <FolderArchive className="w-4 h-4 text-theme-blue" />,
          badge: "Drafts"
        },
        {
          name: "Code Explorer",
          href: "/explore",
          icon: <FolderTree className="w-4 h-4" />
        },
        {
          name: "Search & Symbols",
          href: "/search",
          icon: <Search className="w-4 h-4" />
        },
        {
          name: "Architecture & 3D Map",
          href: "/architecture",
          icon: <Cpu className="w-4 h-4" />
        },
        {
          name: "Saved Workspaces",
          href: "/history",
          icon: <FolderArchive className="w-4 h-4" />
        }
      ]
    },
    {
      title: "Intelligence",
      items: [
        {
          name: "Code Assistant",
          href: "/assistant",
          icon: <Bot className="w-4 h-4" />,
          badge: assistantBadge
        },
        {
          name: "Bug Investigation",
          href: "/debugging",
          icon: <Bug className="w-4 h-4" />
        },
        {
          name: "Patch Review",
          href: "/patches",
          icon: <GitPullRequest className="w-4 h-4" />
        }
      ]
    },
    {
      title: "Configuration",
      items: [
        {
          name: "Local AI (Ollama)",
          href: "/settings/ai",
          icon: <Activity className="w-4 h-4" />
        },
        {
          name: "Settings & Token",
          href: "/settings",
          icon: <Settings className="w-4 h-4" />
        },
        {
          name: "Documentation",
          href: "/docs",
          icon: <BookOpen className="w-4 h-4" />
        }
      ]
    }
  ];

  return (
    <aside className="hidden md:flex w-64 bg-theme-surface border-r border-theme-border flex-col shrink-0 select-none shadow-xs">
      {/* Brand Header / Home Link */}
      <Link
        href="/"
        title="Go to RepoPilot Home"
        className="h-14 flex items-center px-4 border-b border-theme-border gap-2.5 hover:bg-theme-surface-alt transition-colors group cursor-pointer"
      >
        <div className="w-8 h-8 rounded-lg bg-theme-surface-alt border border-theme-border flex items-center justify-center group-hover:border-theme-blue/40 transition-all shrink-0">
          <RepoPilotLogo size={20} variant="mark" withGlow />
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-[15px] tracking-tight text-theme-text font-sans group-hover:text-theme-blue transition-colors">
              RepoPilot
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-theme-surface-alt text-theme-text-muted border border-theme-border">
              v2.0
            </span>
          </div>
          <span className="text-xs text-theme-text-muted font-medium">
            Codebase Intelligence
          </span>
        </div>
      </Link>

      {/* Navigation Links */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {sections.map((sec, secIdx) => (
          <div key={secIdx}>
            <div className="px-2.5 pb-2 text-[11px] font-sans tracking-wider text-theme-text-subtle uppercase font-bold">
              {sec.title}
            </div>
            <div className="space-y-1">
              {sec.items.map((item) => {
                const isActive =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center justify-between px-3 py-2 text-[13px] rounded-xl transition-all duration-150 ${
                      isActive
                        ? "bg-theme-blue-surface text-theme-blue font-semibold shadow-xs"
                        : "text-theme-text-muted font-medium hover:text-theme-text hover:bg-theme-surface-alt"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className={isActive ? "text-theme-blue" : "text-theme-text-subtle"}>
                        {item.icon}
                      </span>
                      <span>{item.name}</span>
                    </div>
                    {item.badge && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-theme-surface-alt text-theme-text-muted border border-theme-border">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer Info / Signature Motif */}
      <div className="p-3 border-t border-theme-border bg-theme-surface text-xs text-theme-text-muted font-sans flex items-center justify-between">
        <button
          type="button"
          onClick={openCookieSettingsModal}
          className="flex items-center gap-2 font-medium hover:text-theme-blue transition-colors cursor-pointer"
        >
          <FourDots size="xs" />
          <span>Cookie Settings</span>
        </button>
        <span className="text-theme-green-text flex items-center gap-1.5 font-semibold">
          <span className="w-2 h-2 rounded-full bg-theme-green animate-pulse" />
          <span>Local Engine</span>
        </span>
      </div>
    </aside>
  );
};
