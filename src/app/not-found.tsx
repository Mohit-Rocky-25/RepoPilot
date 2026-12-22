import React from "react";
import Link from "next/link";
import { Compass, Home, FolderTree, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/Card";

export default function NotFound() {
  return (
    <div className="min-h-[60vh] bg-theme-bg flex items-center justify-center p-6 text-theme-text">
      <Card className="max-w-lg w-full p-8 text-center space-y-6 bg-theme-surface border border-theme-border shadow-card">
        <div className="w-14 h-14 rounded-2xl bg-theme-blue-surface border border-theme-blue/30 flex items-center justify-center text-theme-blue mx-auto shadow-xs">
          <Compass className="w-7 h-7" />
        </div>

        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-2 text-xs font-mono font-semibold text-theme-danger-text bg-theme-danger-surface border border-theme-red/30 px-3 py-1 rounded-full">
            404 // ROUTE_NOT_FOUND
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-theme-text">
            Page or Repository Path Not Found
          </h1>
          <p className="text-sm text-theme-text-muted leading-relaxed">
            The requested route or repository path does not exist in this RepoPilot workspace. Check the URL or launch an exploration below.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto h-10 px-4 rounded-lg bg-theme-blue hover:bg-theme-blue-hover text-white text-sm font-medium transition-colors"
          >
            <Home className="w-4 h-4" />
            <span>Return Home</span>
          </Link>

          <Link
            href="/explore"
            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto h-10 px-4 rounded-lg bg-theme-surface hover:bg-theme-surface-alt border border-theme-border text-theme-text text-sm font-medium transition-colors"
          >
            <FolderTree className="w-4 h-4 text-theme-blue" />
            <span>Open Explorer</span>
          </Link>

          <Link
            href="/explore?owner=vercel&repo=swr"
            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto h-10 px-4 rounded-lg bg-theme-surface-alt hover:bg-theme-surface border border-theme-border text-theme-text text-sm font-medium transition-colors"
          >
            <Sparkles className="w-4 h-4 text-theme-blue" />
            <span>Open Demo (vercel/swr)</span>
          </Link>
        </div>
      </Card>
    </div>
  );
}
