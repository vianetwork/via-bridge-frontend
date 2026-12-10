import type { NextConfig } from "next";

// npm sets npm_lifecycle_event to running script's name.
// Only `npm run build:smoke` counts as smoke build: no env file or nested `npm run build` turns one on.
const script = process.env.npm_lifecycle_event ?? "";
const smoke = script === "build:smoke";

const nextConfig: NextConfig = {
  // Production optimizations
  compiler: {
    // Remove console logs in production
    removeConsole:
      process.env.NODE_ENV === "production"
        ? {
            exclude: ["error", "warn"],
          }
        : false,
  },

  // Static files only: response headers come from scripts/postbuild.mjs.
  output: "export",
  images: { unoptimized: true },
  // Smoke build lands outside out/, only directory wrangler.jsonc publishes.
  ...(smoke && { distDir: "out-smoke" }),
  // Inlined into bundle, where src/lib/env.ts reads it.
  env: { BUILD_SCRIPT: script },
};

export default nextConfig;
