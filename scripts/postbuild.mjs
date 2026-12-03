// Prepares static export in out/ for Cloudflare Workers Static Assets.
// 1. Remove faucet page when faucet is disabled, giving /faucet real 404.
// 2. Write out/_headers: security headers plus per-page, hash-based CSP.
// CSP hashing is idea only from google/strict-csp, which emits meta tag that cannot carry Report-Only: https://github.com/google/strict-csp
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import nextEnv from "@next/env";

// Load .env files exactly as next build did. Both steps then see one configuration.
nextEnv.loadEnvConfig(process.cwd(), false);

// chains.ts reads NEXT_PUBLIC_SEPOLIA_RPC_URL at import time. Import it after loading env.
// Chain pairs match src/lib/wagmi/config.ts: CSP allows exactly RPCs this build calls.
const { ViaTestnet, EthereumSepolia } = await import("../src/lib/wagmi/chains.ts");
const BUILD_CHAINS = [ViaTestnet, EthereumSepolia];
const CHAIN_RPC = BUILD_CHAINS.flatMap((chain) => chain.rpcUrls.default.http);

const OUT = "out";
// Cloudflare rejects _headers lines longer than this, name and value included.
const MAX_HEADER_LINE = 2000;
// CSP_HEADER Report-Only logs violations without blocking. Content-Security-Policy enforces.
const CSP_HEADER = "Content-Security-Policy-Report-Only";

const WALLETCONNECT_CONNECT = [
  "https://rpc.walletconnect.com", "https://rpc.walletconnect.org",
  "https://relay.walletconnect.com", "https://relay.walletconnect.org",
  "wss://relay.walletconnect.com", "wss://relay.walletconnect.org",
  "https://pulse.walletconnect.com", "https://pulse.walletconnect.org",
  "https://api.web3modal.com", "https://api.web3modal.org",
  "https://verify.walletconnect.com", "https://verify.walletconnect.org",
];
const WALLETCONNECT_FRAME = [
  "https://verify.walletconnect.com", "https://verify.walletconnect.org",
  "https://secure.walletconnect.com", "https://secure.walletconnect.org",
];
const APP_CONNECT = ["https://mempool.space", "https://blockstream.info"];

function origin(url) {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

function connectSources() {
  const fromEnv = ["NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_FEE_ESTIMATION_URL", "NEXT_PUBLIC_SEPOLIA_RPC_URL"]
    .map((name) => origin(process.env[name]));
  return [...new Set(["'self'", ...APP_CONNECT, ...CHAIN_RPC.map(origin), ...WALLETCONNECT_CONNECT, ...fromEnv.filter(Boolean)])];
}

function inlineScriptHashes(html) {
  const hashes = new Set();
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc=/.test(attrs) || body.length === 0) continue;
    hashes.add(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
  }
  return [...hashes];
}

function csp(hashes) {
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(" ")}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' https://fonts.gstatic.com https://fonts.reown.com",
    `connect-src ${connectSources().join(" ")}`,
    `frame-src ${WALLETCONNECT_FRAME.join(" ")}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

// routePath maps out/foo.html to /foo and out/foo/index.html to /foo/, as auto-trailing-slash serves them.
function routePath(file) {
  if (file === "index.html") return "/";
  if (file.endsWith("/index.html")) return `/${file.slice(0, -"index.html".length)}`;
  return `/${file.replace(/\.html$/, "")}`;
}

if (process.env.NEXT_PUBLIC_ENABLE_FAUCET !== "true") {
  for (const path of ["faucet.html", "faucet.txt", "faucet"]) {
    rmSync(join(OUT, path), { recursive: true, force: true });
  }
}

function cspLine(file) {
  const line = `  ${CSP_HEADER}: ${csp(inlineScriptHashes(readFileSync(join(OUT, file), "utf8")))}`;
  if (line.length > MAX_HEADER_LINE) {
    throw new Error(`${file}: CSP line is ${line.length} chars, over the ${MAX_HEADER_LINE} _headers limit`);
  }
  return line;
}

// Cloudflare joins headers from all matching rules. Narrower rules detach /* CSP before setting theirs.
// /* CSP carries 404.html hashes: unknown paths serve that page, which no path rule targets.
const lines = [
  "/*",
  "  X-Frame-Options: DENY",
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Strict-Transport-Security: max-age=31536000",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()",
  cspLine("404.html"),
  "",
  // Workers obey CSP of their script response. Script assets therefore carry none.
  "/_next/*",
  `  ! ${CSP_HEADER}`,
  // No long Cache-Control on /_next/static/*: _headers matches the URL, not the status.
  // A chunk removed by a deploy would get a year-long cached 404 and break old tabs after a rollback.
];

const pages = readdirSync(OUT, { recursive: true })
  .filter((f) => f.endsWith(".html") && f !== "404.html" && f !== "_not-found.html" && !f.startsWith("_next/"))
  .sort();
for (const file of pages) {
  lines.push("", routePath(file), `  ! ${CSP_HEADER}`, cspLine(file));
}

writeFileSync(join(OUT, "_headers"), `${lines.join("\n")}\n`);
console.log(`postbuild: wrote ${OUT}/_headers for ${pages.length} pages`);
