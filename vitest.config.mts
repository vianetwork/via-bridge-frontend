import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same @/ alias as tsconfig.json paths. Tests then import modules that use it.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
