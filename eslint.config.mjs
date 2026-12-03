import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import unicorn from "eslint-plugin-unicorn";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    "node_modules/**",
    ".next/**",
    "private_docs/**",
    "out/**",
    ".wrangler/**",
    "build/**",
    "next-env.d.ts",
    "**/.turbo/**",
    "**/.cache/**",
    "**/*.config.js",
    "**/*.config.mjs",
    "**/*.config.ts",
    "**/coverage/**",
    "**/.env*",
  ]),
  {
    // eslint-config-next registers these plugins only for its own file types.
    files: ["src/**/*.{ts,tsx,js,jsx}", "scripts/**/*.mjs"],
    rules: {
      semi: ["error", "always"],
      "semi-style": ["error", "last"],
      "@typescript-eslint/no-explicit-any": "off",
      // A ternary inside a ternary hides branches; use if/else, early return, a lookup table or a small component.
      "no-nested-ternary": "error",
      // React Compiler rules new in eslint-plugin-react-hooks 7 flag existing effects.
      // Warn until those components are refactored. Fixing them changes runtime behaviour.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
  {
    // Kebab-case is dominant filename style in src. konsistent cannot check filenames.
    files: ["src/**/*.{ts,tsx}"],
    plugins: { unicorn },
    rules: {
      "unicorn/filename-case": ["error", { case: "kebabCase" }],
    },
  },
]);

export default eslintConfig;
