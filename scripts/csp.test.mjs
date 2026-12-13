import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./csp-report.mjs";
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
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("lists the chain RPC, backend and Bitcoin API origins the app calls", async () => {
    vi.stubEnv("NEXT_PUBLIC_NETWORK", "testnet4");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.bridge.example.org/v1");
    vi.stubEnv("NEXT_PUBLIC_FEE_ESTIMATION_URL", "https://fees.example.org");
    const { connect } = await externalOrigins();
    expect(connect).not.toContain("http://0.0.0.0:3050");
    expect(connect).toEqual(
      expect.arrayContaining([
        "https://rpc.testnet.vianetwork.xyz",
        "https://api.bridge.example.org",
        "https://fees.example.org",
        "https://mempool.space",
        "wss://relay.walletconnect.org",
      ]),
    );
  });

  it("limits regtest chain origins to local services", async () => {
    vi.stubEnv("NEXT_PUBLIC_NETWORK", "regtest");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://localhost:3001");
    vi.stubEnv("NEXT_PUBLIC_FEE_ESTIMATION_URL", "http://localhost:3002/fee");
    const { connect } = await externalOrigins();
    expect(connect).toContain("http://localhost:3001");
    expect(connect).toContain("http://localhost:3002");
    expect(connect).not.toContain("https://api.bridge.example.org");
    expect(connect).not.toContain("https://fees.example.org");
    expect(connect).toContain("http://0.0.0.0:3050");
    expect(connect).not.toContain("https://rpc.testnet.vianetwork.xyz");
    expect(connect).not.toContain("https://mempool.space");
    expect(connect).not.toContain("https://sepolia.gateway.tenderly.co");
  });
});

it("bounds lengthless CSP batches and logs only sanitized reports for this origin", async () => {
  const post = (...chunks) =>
    worker.fetch(
      new Request("https://bridge.test/csp-report", {
        method: "POST",
        headers: { "content-type": "application/reports+json" },
        duplex: "half",
        body: ReadableStream.from(chunks.map((part) => new TextEncoder().encode(part))),
      }),
    );
  const report = (effectiveDirective, documentURL = "https://bridge.test/?private") => ({
    type: "csp-violation",
    body: { effectiveDirective, documentURL, blockedURL: null, sample: "private" },
  });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect((await post("é".repeat(16000), "é".repeat(500))).status).toBe(413);
    const batch = [
      report("media-src"),
      report("manifest-src"),
      report("img-src", "https://other.test/"),
    ];
    expect((await post(JSON.stringify(batch))).status).toBe(204);
    expect(log).toHaveBeenCalledExactlyOnceWith({
      reports: [
        { directive: "media-src", blockedOrigin: null, documentPath: "/" },
        { directive: "manifest-src", blockedOrigin: null, documentPath: "/" },
      ],
    });
  } finally {
    log.mockRestore();
  }
});
