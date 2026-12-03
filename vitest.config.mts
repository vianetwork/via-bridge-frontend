import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same @/ alias as tsconfig.json paths. Tests then import modules that use it.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // src/lib/env.ts validates these at import. Tests run against testnet4 routes and contracts.
  test: {
    setupFiles: ["./vitest.setup.ts"],
    env: {
      NEXT_PUBLIC_NETWORK: "testnet4",
      NEXT_PUBLIC_API_URL: "https://api.example.invalid",
      NEXT_PUBLIC_WALLETCONNECT_ID: "test",
    },
  },
});
