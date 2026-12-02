import type { NextConfig } from "next";

// The Python API (python webapp/run_api.py). The website forwards /api/* to it, so the
// browser (including a phone reaching this site through a tunnel) only ever talks to
// one address, and no CORS setup is needed.
const API_URL = (process.env.API_URL ?? "http://127.0.0.1:7860").replace(/\/$/, "");

const nextConfig: NextConfig = {
  // NEXT_DIST_DIR=.next-prod lets a production build run without touching the dev
  // server's .next folder (building into it breaks a running `npm run dev`).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      // Tailwind CSS v4 runs as a Turbopack loader in this project.
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    // Next.js forwards only the first 10 MB of a request body by default, which cuts video
    // uploads (up to 50 MB) short. Keep this a little above the API's MAX_VIDEO_MB.
    proxyClientMaxBodySize: "60mb",
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // The service worker must never be cached, or phones keep an old one.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
  // Let `cloudflared tunnel --url http://localhost:3000` reach the dev server (phone testing).
  allowedDevOrigins: ["*.trycloudflare.com"],
};

export default nextConfig;
