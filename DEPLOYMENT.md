# VIA Bridge Frontend: Deployment Guide

The frontend is a static Next.js export, served by Cloudflare Workers Static Assets.
No Worker script runs, so requests do not count against Worker request or CPU limits.
Deploys go to the Buildonvia Cloudflare account, pinned by `account_id` in `wrangler.jsonc`.

## Environment variables

`next build` bakes `NEXT_PUBLIC_*` values into the bundle.
A production build fails if a required variable is missing.
`next build` and `scripts/postbuild.mjs` both read shell variables and `.env*` files, the same way.
Build one bundle per target, each with its own values. Via mainnet is not supported yet: the build fails for `mainnet`.

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_NETWORK` | Yes | `testnet4` or `regtest` |
| `NEXT_PUBLIC_API_URL` | Yes | Bridge backend base URL |
| `NEXT_PUBLIC_WALLETCONNECT_ID` | Yes | Reown project ID |
| `NEXT_PUBLIC_ENABLE_FAUCET` | No | Faucet is on only when exactly `true`. Otherwise `/faucet` returns 404 |
| `NEXT_PUBLIC_FEE_ESTIMATION_URL` | No | Defaults to `${NEXT_PUBLIC_API_URL}/fee-estimation` |
| `NEXT_PUBLIC_SEPOLIA_RPC_URL` | No | Overrides the default Sepolia RPC |


## Build and preview

Use Node.js 26, as pinned in `.nvmrc`.

```bash
npm ci
npm run build     # next build, then scripts/postbuild.mjs
npm run preview   # serves out/ locally with wrangler dev
```

`scripts/postbuild.mjs` runs after every build. It does two things:

1. Removes the faucet page when `NEXT_PUBLIC_ENABLE_FAUCET` is not `true`.
2. Writes `out/_headers` with security headers and a hash-based CSP per page.

## Deploy

```bash
npm run deploy    # npm run build, then wrangler deploy
```

`npm run deploy` always rebuilds, so a leftover `out/` from a placeholder build never ships. Set the target's variables first.
Before publishing, `scripts/check-deploy-env.mjs` refuses placeholder or local API URLs, a placeholder WalletConnect ID, and any network except `testnet4`.
Regtest resolves the testnet4 routes.
Then `npm run check:hosts` fails if any host in `src` or `out/_headers` no longer resolves in DNS.

### Faucet cutover

This release changes the faucet request between frontend and backend: a JSON body with a required, single-use ALTCHA v3 proof.
An old page cannot talk to the new backend, and a new page cannot talk to the old one. Roll out in this order:

1. Block `POST /faucet/request-tokens` at the ingress. The backend has no faucet switch, and the frontend flag only hides the page.
2. Deploy the backend and wait until no old replica serves requests.
3. Deploy the frontend.
4. Unblock the route and request faucet funds once on the live site, from a fresh tab.
5. Pages opened before step 3 get a 400 from the faucet until they reload.

For a rollback, roll back both together, with the route blocked in between.

You must be logged in with `npx wrangler login` as a member of the Buildonvia account.
Alternatively, connect the repository in the Cloudflare dashboard (Workers Builds).
Workers Builds reads the Node version from `.nvmrc`.
Set the build variables there, per environment.

### Before the first production deploy

1. Deploy to a preview URL with testnet values.
2. Check direct loads and hard reloads of `/`, `/bitcoin-bridge`, `/ethereum-bridge` and `/wallets`.
3. Check that an unknown path and a missing `/_next/static/` file return 404.
4. Test with real wallets: browser extensions, WalletConnect QR and reconnect, the Via chain add and switch, and an Xverse deposit.
5. Test a returning user who connected under the previous release.
6. Check the browser console for CSP violations. See below.
7. Check that the backend allows the preview origin (CORS) and that WalletConnect works there.

## Content Security Policy

The CSP ships as `Content-Security-Policy-Report-Only`.
Browsers report violations in the console but block nothing.
Two `unsafe-eval` reports are expected: feature probes in zod and a `globalThis` polyfill. Both fall back without `eval`.

To enforce the CSP, change `CSP_HEADER` in `scripts/postbuild.mjs` to `Content-Security-Policy`.
Do this only after the wallet checks above show no other violations.

## Rollback

Every deploy creates a Worker version.
List versions with `npx wrangler versions list` and roll back with `npx wrangler rollback <version-id>`.

During a deploy or rollback, a page that is already open can request scripts from the other version.
Test one open tab across a deploy and a rollback before using gradual rollouts.
