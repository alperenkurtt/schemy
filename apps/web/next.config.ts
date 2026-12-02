import type { NextConfig } from "next";

// The browser only ever talks to this site: /api/* is proxied to the FastAPI
// backend. Same origin means no CORS and nothing for ad blockers to block.
const API_URL = (process.env.API_URL ?? "http://localhost:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
  experimental: {
    // Uploads go through the proxy too: allow the 50 MB dataset limit (+ form overhead)
    // and give the backend time to convert large files.
    proxyClientMaxBodySize: "55mb",
    proxyTimeout: 120_000,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
