import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Secrets live in one gitignored file at the monorepo root (see /.env.example).
// Next only reads apps/web/.env*, so load the root file too. Existing env vars win.
const rootEnv = resolve(process.cwd(), "../../.env.local");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const isDev = process.env.NODE_ENV !== "production";

/**
 * Security headers (PLAN §7.8). The browser only talks to our own origin (/api/*, /shaders/*;
 * fonts are self-hosted by next/font), so connect-src is 'self'. script-src needs 'unsafe-inline'
 * for Next's inline RSC payload and the theme boot script; a nonce-based CSP (middleware) is the
 * upgrade path. Dev adds 'unsafe-eval' and websockets for React refresh / HMR.
 * Phase 2 wallet RPC or Phoenix WebSocket origins must be added to connect-src explicitly.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Dev only: /dev/viewport frames the app's own pages to check phone widths.
  `frame-ancestors ${isDev ? "'self'" : "'none'"}`,
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: isDev ? "SAMEORIGIN" : "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The app never uses next/image (art is plain <img>/CSS from public/); switching the optimizer off
  // makes /_next/image a 404 instead of an open resize endpoint (CPU per width × quality × URL).
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@before/core", "@before/phoenix", "@before/db"],
  // Rise (pinned 0.13.0) is loaded lazily by the bet routes for deposit instructions (PLAN §7.3
  // step 4); keep it out of the server bundle and require it from node_modules at runtime.
  // PGlite (the local-dev database of @before/db) loads its WASM and data files relative to its own
  // module, and postgres-js is a Node driver: both run from node_modules, unbundled.
  serverExternalPackages: ["@ellipsis-labs/rise", "@electric-sql/pglite", "postgres"],
};

export default nextConfig;
