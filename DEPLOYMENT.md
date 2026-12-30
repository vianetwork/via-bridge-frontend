# VIA Bridge Frontend - Deployment Guide

The bridge is a Next.js static export served by Cloudflare Workers Static Assets (`docs/adr/0007-static-files-on-cloudflare.md`).

## Environment variables

Set these in the shell or in `.env.production.local`. They are baked into the bundle at build time.

```bash
NEXT_PUBLIC_NETWORK=testnet4          # or regtest. Via mainnet is refused: it has no deployed chain yet
NEXT_PUBLIC_API_URL=https://bridge-api.testnet.vianetwork.xyz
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

## Preview checks

After `npm ci --ignore-scripts` and `npx playwright install chromium`, run `npm run e2e` to build and serve the smoke export locally. Its wallets, network replies and Google font response are fixtures. On regtest, the bridge forms stay disabled until their local services and deployments are verified. The regtest Via node shares the Via testnet chain ID, so a wallet’s chain ID cannot establish isolation.

For a real testnet4 preview, record the revision and setting names only. Run `npm run preview`. Visit the home page, both bridges and the enabled faucet. Record console errors and report-only violations per page, or “none”. Check the backend history, Via RPC and Bitcoin fee quote. Confirm that Workers Logs receives sanitized reports at `/csp-report`.

Record pass or fail per action and the transaction hash when available. Check browser-wallet connection, Via add and switch, WalletConnect QR, reload and phone disconnect, native and nested SegWit Xverse Deposits and revocation, USDC approval and Deposit, Withdrawal and Claim, and the faucet captcha.

Verify Bitcoin history with each wallet alone in a cleared browser. This needs a backend accepting either account key alone. On a new pull request verify Cloudflare is the sole host and no Vercel check or comment appears.

## Troubleshooting

1. **Wallet provider conflicts**: the app detects and handles multiple wallet providers. Debug logs show in development only.
2. **Network configuration**: `NEXT_PUBLIC_NETWORK` must match the networks selected in the wallets.
3. **Build failures**: the error names each missing or refused variable. Node 26 is required (`.nvmrc`).
