import { defineConfig } from "@playwright/test";

process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  use: { serviceWorkers: "block" },
});
