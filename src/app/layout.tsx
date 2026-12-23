import "@/styles/globals.css";
import React from "react";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RepositoryProvider } from "@/context/RepositoryContext";
import { AuthProvider } from "@/context/AuthContext";
import { WorkspaceProvider } from "@/context/WorkspaceContext";
import { ShellLayout } from "@/components/layout/ShellLayout";
import { Analytics } from "@vercel/analytics/next";

// Fonts ship with the app, so builds do not depend on Google Fonts being reachable
const newsreader = localFont({
  src: [
    { path: "../fonts/newsreader-latin-wght-normal.woff2", weight: "200 800", style: "normal" },
    { path: "../fonts/newsreader-latin-wght-italic.woff2", weight: "200 800", style: "italic" }
  ],
  variable: "--font-serif",
  display: "swap",
  adjustFontFallback: false
});

const inter = localFont({
  src: "../fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-sans",
  display: "swap"
});

const jetbrainsMono = localFont({
  src: "../fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-mono",
  display: "swap"
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://repo-pilot-git.vercel.app";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F9FC" },
    { media: "(prefers-color-scheme: dark)", color: "#070B12" }
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "RepoPilot — Explore Codebases, Map 2D/3D Architecture & Debug with Real Code",
    template: "%s | RepoPilot"
  },
  description:
    "Open-source developer workbench for exploring unfamiliar codebases, generating 2D/3D architecture and Mermaid maps, searching Tree-sitter AST symbols, and debugging stack traces with commit-pinned source code.",
  keywords: [
    "RepoPilot",
    "codebase intelligence",
    "github repository visualizer",
    "2D 3D architecture map",
    "code explorer",
    "symbol search",
    "ast parsing",
    "stack trace debugger",
    "ollama code assistant",
    "developer tools",
    "open source software",
    "repopilot"
  ],
  authors: [{ name: "Mohit-Rocky-25", url: "https://github.com/Mohit-Rocky-25" }],
  creator: "Mohit-Rocky-25",
  publisher: "RepoPilot",
  formatDetection: {
    email: false,
    address: false,
    telephone: false
  },
  alternates: {
    canonical: "/"
  },
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    title: "RepoPilot — Codebase Explorer, 2D/3D Architecture & Verified Debugging",
    description:
      "Understand unfamiliar repositories from real source lines. Interactive 2D/3D architecture maps, Tree-sitter AST symbol search, and local or BYO AI with $0 mandatory API costs.",
    siteName: "RepoPilot",
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "RepoPilot — Open-Source Codebase Intelligence Platform"
      }
    ]
  },
  twitter: {
    card: "summary_large_image",
    title: "RepoPilot — Codebase Explorer, 2D/3D Architecture & Verified Debugging",
    description:
      "Explore unfamiliar codebases, 2D/3D architecture maps, and stack-trace debugging with $0 mandatory API costs.",
    images: ["/og-image.jpg"],
    creator: "@Mohit_Rocky_25"
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1
    }
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/logo.png", sizes: "512x512", type: "image/png" }
    ],
    shortcut: "/favicon.svg",
    apple: "/apple-touch-icon.png"
  }
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: "RepoPilot",
      headline: "Codebase Explorer, 2D/3D Architecture Maps & Verified Debugging",
      description:
        "Open-source developer platform for understanding unfamiliar codebases, 2D/3D architecture visualization, Tree-sitter AST symbol search, and stack-trace debugging with $0 mandatory API costs.",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web, Windows, macOS, Linux",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD"
      },
      author: {
        "@type": "Person",
        name: "Mohit-Rocky-25",
        url: "https://github.com/Mohit-Rocky-25"
      },
      codeRepository: "https://github.com/Mohit-Rocky-25/RepoPilot",
      license: "https://opensource.org/licenses/MIT",
      featureList: [
        "Interactive 2D/3D Architecture Maps",
        "Tree-sitter WASM AST Symbol Search",
        "Source-Grounded Stack Trace Debugging",
        "Local Ollama Inference with $0 Mandatory API Cost",
        "In-Memory Unified Diff Verification"
      ]
    },
    {
      "@type": "WebSite",
      name: "RepoPilot",
      url: siteUrl,
      potentialAction: {
        "@type": "SearchAction",
        target: `${siteUrl}/search?q={search_term_string}`,
        "query-input": "required name=search_term_string"
      }
    }
  ]
};

// Inline blocking script to resolve active theme and set data-theme before first paint (eliminates FOUC)
const themeInitializerScript = `(function(){try{var stored=localStorage.getItem('repopilot-theme');var t='light';if(stored==='dark'||stored==='light'){t=stored;}else if(stored==='system'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);document.documentElement.style.colorScheme=t;}catch(e){document.documentElement.setAttribute('data-theme','light');document.documentElement.style.colorScheme='light';}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitializerScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body
        className={`${newsreader.variable} ${inter.variable} ${jetbrainsMono.variable} font-sans text-[15px] leading-relaxed bg-theme-bg text-theme-text antialiased min-h-screen transition-colors duration-150`}
      >
        <RepositoryProvider>
          <AuthProvider>
            <WorkspaceProvider>
              <ShellLayout>{children}</ShellLayout>
            </WorkspaceProvider>
          </AuthProvider>
        </RepositoryProvider>
        {/* Cookieless aggregate metrics only when deployed on Vercel; no ad trackers */}
        {process.env.VERCEL === "1" && <Analytics />}
      </body>
    </html>
  );
}
