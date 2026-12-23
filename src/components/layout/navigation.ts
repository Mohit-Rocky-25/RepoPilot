import {
  BookOpen,
  Bot,
  Bug,
  CircleDot,
  Cpu,
  FolderArchive,
  FolderTree,
  GitPullRequest,
  Home,
  Search,
  Settings,
  type LucideIcon
} from "lucide-react";

export interface NavEntry {
  name: string;
  href: string;
  icon: LucideIcon;
}

/** The one list of pages; the sidebar and the phone menu both read it. */
export const NAV_SECTIONS: { title: string; items: NavEntry[] }[] = [
  {
    title: "Read",
    items: [
      { name: "Home", href: "/", icon: Home },
      { name: "Explore code", href: "/explore", icon: FolderTree },
      { name: "Search", href: "/search", icon: Search },
      { name: "Map", href: "/architecture", icon: Cpu }
    ]
  },
  {
    title: "Work",
    items: [
      { name: "Start an issue", href: "/issues", icon: CircleDot },
      { name: "Read a pull request", href: "/pulls", icon: GitPullRequest },
      { name: "Ask", href: "/assistant", icon: Bot },
      { name: "Debug", href: "/debugging", icon: Bug }
    ]
  },
  {
    title: "Yours",
    items: [
      { name: "Saved", href: "/saved", icon: FolderArchive },
      { name: "Settings", href: "/settings", icon: Settings },
      { name: "Docs", href: "/docs", icon: BookOpen }
    ]
  }
];
