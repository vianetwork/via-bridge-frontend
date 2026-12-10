# VIA Bridge Frontend - Deployment Guide

The bridge is a Next.js static export served by Cloudflare Workers Static Assets (`docs/adr/0007-static-files-on-cloudflare.md`).

## Environment variables

Set these in the shell or in `.env.production.local`. They are baked into the bundle at build time.

```bash
NEXT_PUBLIC_NETWORK=testnet4          # or regtest. Via mainnet is refused: it has no deployed chain yet
NEXT_PUBLIC_API_URL=                  # bridge backend
NEXT_PUBLIC_WALLETCONNECT_ID=         # WalletConnect project id
NEXT_PUBLIC_ENABLE_FAUCET=false
NEXT_PUBLIC_SEPOLIA_RPC_URL=          # optional, defaults to Tenderly's public gateway, then viem's public Sepolia RPC
NEXT_PUBLIC_FEE_ESTIMATION_URL=       # optional, defaults to $NEXT_PUBLIC_API_URL/fee-estimation
```

## Builds

| Command                | What it does                                                                                                                                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`        | Strict build into `out/`, then writes `out/_headers`. Refuses missing or placeholder values. On testnet4 it also refuses a localhost, loopback or reserved example host. On regtest it accepts any http or https `NEXT_PUBLIC_API_URL`, local and placeholder hosts included. |
| `npm run build:deploy` | The build `wrangler.jsonc` runs: strict build, testnet4 only, then the host check.                                                                                                                                                                                            |
| `npm run build:smoke`  | For CI: builds with fixture values into `out-smoke/`, which nothing publishes.                                                                                                                                                                                                |
| `npm run preview`      | `build:deploy`, then serves `out/` locally with wrangler.                                                                                                                                                                                                                     |
| `npm run deploy`       | `build:deploy`, then publishes `out/`. A regtest build is refused.                                                                                                                                                                                                            |
| `npm run check:hosts`  | Fails when a host the app calls no longer resolves. Skips IP addresses and localhost names.                                                                                                                                                                                   |

`wrangler.jsonc` runs `npm run build:deploy` before every `wrangler deploy` and `wrangler dev`, also when wrangler is called directly.
Before `npm run deploy`, run `npx wrangler login` as a member of the Cloudflare account that `wrangler.jsonc` pins.

## Response headers

`scripts/postbuild.mjs` writes `out/_headers`: security headers and a `Content-Security-Policy-Report-Only` policy per page, with each inline script hashed.
The home page shares its policy with unknown paths: Workers applies the `/` rule before `/*`, so `/` cannot replace it.
Without `NEXT_PUBLIC_ENABLE_FAUCET=true` the script removes the exported faucet page, so `/faucet` answers 404.
The allowed origins come from `src/lib/networks.ts` and `src/services/endpoints.ts`. Change a URL there, never in the script.
The policy only reports. After `npm run preview`, check the browser console for violations.

## Troubleshooting

1. **Wallet provider conflicts**: the app detects and handles multiple wallet providers. Debug logs show in development only.
2. **Network configuration**: `NEXT_PUBLIC_NETWORK` must match the networks selected in the wallets.
3. **Build failures**: the error names each missing or refused variable. Node 26 is required (`.nvmrc`).
