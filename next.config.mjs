const securityHeaders = [
  {
    key: "X-DNS-Prefetch-Control",
    value: "on"
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload"
  },
  {
    key: "X-Frame-Options",
    value: "DENY"
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff"
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin"
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()"
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin"
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-origin"
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://cdn.jsdelivr.net https://va.vercel-scripts.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https: blob:",
      "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://codeload.github.com http://localhost:11434 http://127.0.0.1:11434 https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com https://va.vercel-scripts.com https://vitals.vercel-analytics.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self' https://accounts.google.com"
    ].join("; ")
  }
];

/** @type {import('next').NextConfig} */
const GRAMMAR_FILES = [
  "./node_modules/web-tree-sitter/tree-sitter.wasm",
  "./node_modules/tree-sitter-wasms/out/tree-sitter-{typescript,tsx,javascript,python,go,rust,java,cpp,kotlin}.wasm"
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Server routes parse with Tree-sitter; load it from node_modules and ship its grammars
  serverExternalPackages: ["web-tree-sitter"],
  outputFileTracingIncludes: {
    "/api/search": GRAMMAR_FILES,
    "/api/ai/ask": GRAMMAR_FILES,
    "/api/issues/guide": GRAMMAR_FILES,
    "/api/symbols/lookup": GRAMMAR_FILES,
    "/api/impact": GRAMMAR_FILES,
    "/api/reading-path": GRAMMAR_FILES,
    "/api/pulls/read": GRAMMAR_FILES,
    "/api/mcp": GRAMMAR_FILES
  },
  async redirects() {
    return [
      { source: "/examples", destination: "/", permanent: true },
      { source: "/workplace", destination: "/saved", permanent: true },
      { source: "/history", destination: "/saved", permanent: true },
      { source: "/patches", destination: "/debugging/patch", permanent: true }
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders
      }
    ];
  },
  webpack: (config, { isServer }) => {
    config.resolve.fallback = { fs: false, path: false };
    if (!isServer) config.resolve.alias.typescript = false;
    return config;
  }
};

export default nextConfig;
