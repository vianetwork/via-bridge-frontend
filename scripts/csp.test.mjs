import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { externalOrigins, headersFile, inlineScriptHashes } from "./csp.mjs";

const sha = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
const origins = { style: [], font: [], connect: ["https://rpc.example.org"], frame: [] };

describe("inlineScriptHashes", () => {
  it("hashes each distinct inline script and skips external ones", () => {
    const html = `<script src="/a.js"></script><script>one()</script><script data-src="x">two()</script><script>one()</script>`;
    expect(inlineScriptHashes(html)).toEqual([sha("one()"), sha("two()")]);
  });
});

// Adapted from workers-sdk: Workers Static Assets sorts rule paths by bytes, then each matching rule unsets, then sets.
// Differs: only exact paths and "/*" match, repeated header becomes list entry instead of appended value:
// https://github.com/cloudflare/workers-sdk/blob/4e2992a00ebaf2e3eff394de3449de7e79c9df37/packages/workers-shared/asset-worker/src/utils/headers.ts#L94-L110
function workersResponseHeaders(headersText, path) {
  const rules = headersText
    .trim()
    .split("\n\n")
    .map((block) => block.split("\n").map((line) => line.trim()));
  const response = {};
  for (const [rulePath, ...lines] of rules.sort(([left], [right]) =>
    Buffer.compare(Buffer.from(left), Buffer.from(right)),
  )) {
    if (rulePath !== path && rulePath !== "/*") continue;
    for (const line of lines.filter((entry) => entry.startsWith("! ")))
      delete response[line.slice(2).toLowerCase()];
    for (const line of lines.filter((entry) => !entry.startsWith("! "))) {
      const name = line.slice(0, line.indexOf(":")).toLowerCase();
      (response[name] ??= []).push(line.slice(line.indexOf(":") + 2));
    }
  }
  return response;
}

describe("headersFile", () => {
  const scripts = { "/*": "notFound()", "/": "home()", "/a": "a()", "/a/b": "nested()" };
  const html = Object.fromEntries(
    Object.entries(scripts).map(([route, script]) => [route, `<script>${script}</script>`]),
  );
  // Page rules first: Workers ignores order of rules in file.
  const text = headersFile(
    { "/a/b": html["/a/b"], "/a": html["/a"], "/": html["/"], "/*": html["/*"] },
    origins,
  );
  const policies = (path) =>
    workersResponseHeaders(text, path)["content-security-policy-report-only"];

  it.each([
    ["/", "/"],
    ["/a", "/a"],
    ["/a/b", "/a/b"],
    ["/unknown/path", "/*"],
  ])(
    "answers %s with exactly one policy, holding the hash of the page served there",
    (path, served) => {
      expect(policies(path)).toHaveLength(1);
      expect(policies(path)[0]).toContain(sha(scripts[served]));
      expect(policies(path)[0]).toContain("connect-src 'self' https://rpc.example.org;");
    },
  );

  it("keeps another page's hashes out of a page's policy", () => {
    expect(policies("/a")[0]).not.toContain(sha("notFound()"));
    expect(policies("/a")[0]).not.toContain(sha("nested()"));
  });

  it("sends the security headers once on pages and unknown paths", () => {
    for (const path of ["/", "/a/b", "/unknown"]) {
      expect(workersResponseHeaders(text, path)["x-content-type-options"]).toEqual(["nosniff"]);
    }
  });

  it("refuses a line over Cloudflare's 2,000 characters", () => {
    const many = Array.from({ length: 40 }, (_, i) => `<script>s${i}()</script>`).join("");
    expect(() => headersFile({ "/*": many }, origins)).toThrow(/2000/);
  });
});

describe("externalOrigins", () => {
  it("lists the chain RPC, backend and Bitcoin API origins the app calls", async () => {
    process.env.NEXT_PUBLIC_NETWORK = "testnet4";
    process.env.NEXT_PUBLIC_API_URL = "https://api.bridge.example.org/v1";
    const { connect } = await externalOrigins();
    expect(connect).not.toContain("http://0.0.0.0:3050");
    expect(connect).toEqual(
      expect.arrayContaining([
        "https://rpc.testnet.vianetwork.xyz",
        "https://api.bridge.example.org",
        "https://mempool.space",
        "wss://relay.walletconnect.org",
      ]),
    );
  });

  it("adds the local Via RPC on regtest, next to the chains wagmi always uses", async () => {
    process.env.NEXT_PUBLIC_NETWORK = "regtest";
    const { connect } = await externalOrigins();
    expect(connect).toEqual(
      expect.arrayContaining(["http://0.0.0.0:3050", "https://rpc.testnet.vianetwork.xyz"]),
    );
  });
});
