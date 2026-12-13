// Builds out/_headers and names external origins app calls.
// scripts/check-hosts.mjs resolves same origins CSP allows.
import { createHash } from "node:crypto";
import nextEnv from "@next/env";
import { JSDOM } from "jsdom";

const CSP_HEADER = "Content-Security-Policy-Report-Only";
// Cloudflare ignores any _headers line over 2,000 characters and any rule after 100th.
const MAX_LINE = 2000;
const MAX_RULES = 100;

const SECURITY_HEADERS = [
  'Reporting-Endpoints: csp="/csp-report"',
  "X-Frame-Options: DENY",
  "X-Content-Type-Options: nosniff",
  "Referrer-Policy: strict-origin-when-cross-origin",
  "Strict-Transport-Security: max-age=31536000",
  "Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()",
];

// Adapted from CSP of Reown AppKit, wagmi walletConnect connector's QR modal: style, font, connect, frame origins taken.
// Omitted: unused keys, notify, echo, push (notifications), walletlink, cca-lite (Coinbase), img hosts (`https:` covers):
// https://github.com/reown-com/reown-docs/blob/856aef694f56f60d3bbe9adc553a91ed11554c4f/advanced/security/content-security-policy.mdx#L16-L23
const WALLETCONNECT = {
  style: ["https://fonts.googleapis.com"],
  font: ["https://fonts.gstatic.com", "https://fonts.reown.com"],
  connect: [
    "https://rpc.walletconnect.com",
    "https://rpc.walletconnect.org",
    "https://relay.walletconnect.com",
    "https://relay.walletconnect.org",
    "wss://relay.walletconnect.com",
    "wss://relay.walletconnect.org",
    "https://pulse.walletconnect.com",
    "https://pulse.walletconnect.org",
    "https://api.web3modal.com",
    "https://api.web3modal.org",
  ],
  frame: [
    "https://verify.walletconnect.com",
    "https://verify.walletconnect.org",
    "https://secure.walletconnect.com",
    "https://secure.walletconnect.org",
  ],
};

/** External origins per CSP directive, read from modules app itself calls. */
export async function externalOrigins() {
  // Both modules read process.env at import: load .env files `next build` used first.
  nextEnv.loadEnvConfig(process.cwd());
  const { chainsFor, NETWORKS } = await import("../src/lib/networks.ts");
  const { API_BASE_URL, FEE_ESTIMATION_URL, BTC_API } =
    await import("../src/services/endpoints.ts");
  if (!API_BASE_URL)
    throw new Error(
      "NEXT_PUBLIC_API_URL is not set: its host belongs in the CSP and the host check",
    );
  // src/lib/env.ts refuses any build whose network has no Via chain.
  const network = NETWORKS[process.env.NEXT_PUBLIC_NETWORK];
  if (!network)
    throw new Error(
      "NEXT_PUBLIC_NETWORK names no Via chain: its RPC host belongs in the CSP and the host check",
    );
  const called = [
    ...chainsFor(network).flatMap((chain) => chain.rpcUrls.default.http),
    API_BASE_URL,
    FEE_ESTIMATION_URL,
    ...BTC_API[process.env.NEXT_PUBLIC_NETWORK],
  ];
  return {
    ...WALLETCONNECT,
    connect: [...new Set([...called.map((url) => new URL(url).origin), ...WALLETCONNECT.connect])],
  };
}

export function inlineScriptHashes(html) {
  const scripts = new JSDOM(html).window.document.querySelectorAll("script:not([src])");
  const hashes = [...scripts].map(
    (script) => `'sha256-${createHash("sha256").update(script.textContent).digest("base64")}'`,
  );
  return [...new Set(hashes)];
}

function csp(origins, scriptHashes) {
  return [
    ["default-src 'self'"],
    ["script-src 'self'", ...scriptHashes],
    // React renders style attributes into exported HTML.
    ["style-src 'self' 'unsafe-inline'", ...origins.style],
    // Wallet icons arrive as data: URIs or https: URLs. Nothing loads http: images.
    ["img-src 'self' https: data: blob:"],
    ["font-src 'self'", ...origins.font],
    ["connect-src 'self'", ...origins.connect],
    ["frame-src 'self'", ...origins.frame],
    // altcha starts its solver from blob: URL.
    ["worker-src 'self' blob:"],
    ["frame-ancestors 'none'"],
    ["object-src 'none'"],
    ["base-uri 'self'"],
    ["form-action 'self'"],
    ["report-to csp"],
    ["report-uri /csp-report"],
  ]
    .map((directive) => directive.join(" "))
    .join("; ");
}

// Workers Static Assets applies matching rules in byte order of paths, whatever order file lists them in.
const sortsBefore = (left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)) < 0;

/**
 * _headers text for exported pages.
 * `htmlByRoute` maps URL path to its HTML, and "/*" to 404 page, which answers every unknown path.
 */
export function headersFile(htmlByRoute, origins) {
  const policy = (htmls) =>
    `${CSP_HEADER}: ${csp(origins, [...new Set(htmls.flatMap(inlineScriptHashes))])}`;
  const pages = Object.entries(htmlByRoute).filter(([route]) => route !== "/*");
  // "/" is applied before "/*" and cannot drop that policy: "/*" carries its hashes too, "/" gets no rule.
  const early = pages.filter(([route]) => sortsBefore(route, "/*"));
  const late = pages.filter(([route]) => !sortsBefore(route, "/*"));
  const rules = [
    ["/*", ...SECURITY_HEADERS, policy([htmlByRoute["/*"], ...early.map(([, html]) => html)])],
    // Applied after "/*": each page drops that policy, then sets page-specific one.
    ...late.map(([route, html]) => [route, `! ${CSP_HEADER}`, policy([html])]),
  ].map((rule) => rule.join("\n  "));
  const text = `${rules.join("\n\n")}\n`;
  const longest = Math.max(...text.split("\n").map((line) => line.length));
  if (longest > MAX_LINE)
    throw new Error(`_headers: a line is ${longest} characters, Cloudflare's limit is ${MAX_LINE}`);
  if (rules.length > MAX_RULES)
    throw new Error(`_headers: ${rules.length} rules, Cloudflare's limit is ${MAX_RULES}`);
  return text;
}
