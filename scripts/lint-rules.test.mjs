import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Oxlint has no programmatic API: fixtures are linted by its binary with this repository's config.
const root = resolve(import.meta.dirname, "..");
const FIXTURES = {
  "src/utils/upward.ts": [
    'import "@/components";',
    'import type { A } from "@/components/x";',
    'export { b } from "../components/y";',
    'const c = import("../../store/z");',
    'import { d } from "../store";',
    'import { e } from "ethers";',
    'const f = import("via-ethers");',
    'import { g } from "./../components/y";',
  ],
  "src/lib/upward.test.tsx": ['import { s } from "@/store/transaction-store";'],
  "src/hooks/use-fixture.ts": [
    'import { s } from "@/store/transaction-store";',
    'import { c } from "@/components/x";',
    'import { e } from "ethers";',
  ],
  "src/components/fixture.tsx": ['import { e } from "ethers";', 'import { p } from "via-ethers";'],
  "src/services/api/upward.ts": [
    'import { s } from "@/store/transaction-store";',
    'import { c } from "@/components/x";',
  ],
  "src/services/bridge/withdraw.ts": [
    'import { e } from "ethers";',
    'import { p } from "via-ethers";',
    'import { s } from "@/store/transaction-store";',
  ],
};

let refused;
let dir;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "lint-rules-"));
  copyFileSync(join(root, ".oxlintrc.json"), join(dir, ".oxlintrc.json"));
  for (const [file, lines] of Object.entries(FIXTURES)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), `${lines.join("\n")}\n`);
  }
  // Exit 1 means findings. Any other exit is broken run: its message must show.
  const run = spawnSync(
    process.execPath,
    [join(root, "node_modules/oxlint/bin/oxlint"), "--format=json", "src"],
    { cwd: dir, encoding: "utf8" },
  );
  if (run.status !== 0 && run.status !== 1)
    throw new Error(`oxlint failed: ${run.stderr || run.error}`);
  const output = run.stdout;
  refused = JSON.parse(output)
    .diagnostics.filter(
      (diagnostic) =>
        diagnostic.code === "eslint(no-restricted-imports)" && diagnostic.severity === "error",
    )
    .map((diagnostic) => `${diagnostic.filename}:${diagnostic.labels[0].span.line}`);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("import rules", () => {
  const at = (folder) => refused.filter((place) => place.startsWith(folder)).sort();

  it("refuses every way utils, lib and services reach components, the store or ethers, tests included", () => {
    expect(at("src/utils/")).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((line) => `src/utils/upward.ts:${line}`),
    );
    expect(at("src/lib/")).toEqual(["src/lib/upward.test.tsx:1"]);
  });

  it("lets a hook read the store, and refuses its import of a component or ethers", () => {
    expect(at("src/hooks/")).toEqual(["src/hooks/use-fixture.ts:2", "src/hooks/use-fixture.ts:3"]);
  });

  it("refuses ethers and via-ethers in a component", () => {
    expect(at("src/components/")).toEqual([
      "src/components/fixture.tsx:1",
      "src/components/fixture.tsx:2",
    ]);
  });

  it("lets the withdrawal writer import ethers and via-ethers, and still not the store", () => {
    expect(at("src/services/")).toEqual([
      "src/services/api/upward.ts:1",
      "src/services/api/upward.ts:2",
      "src/services/bridge/withdraw.ts:3",
    ]);
  });
});
