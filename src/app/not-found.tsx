import React from "react";
import Link from "next/link";
import { Compass, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export default function NotFound() {
  return (
    <div className="min-h-[85vh] bg-theme-bg flex items-center justify-center p-6 text-theme-text">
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

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link href="/" className="w-full sm:w-auto">
            <Button
              variant="primary"
              size="md"
              className="w-full"
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Return to Explorer
            </Button>
          </Link>

          <Link href="/explore?owner=vercel&repo=swr" className="w-full sm:w-auto">
            <Button
              variant="secondary"
              size="md"
              className="w-full"
              icon={<Sparkles className="w-4 h-4 text-theme-blue" />}
            >
              Open Demo (vercel/swr)
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
