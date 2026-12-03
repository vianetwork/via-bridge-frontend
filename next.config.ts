import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Production optimizations
  compiler: {
    // Remove console logs in production
    removeConsole: process.env.NODE_ENV === 'production' ? {
      exclude: ['error', 'warn']
    } : false,
  },

  // Cloudflare Workers Static Assets serves out/. Security headers live in out/_headers.
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
