# Via Bridge

The web app for moving Bitcoin and USDC between Bitcoin, Ethereum and Via, with a testnet faucet.
It is a Next.js static export served by Cloudflare Workers Static Assets.

## Decisions

`docs/adr/` holds the decisions and `GLOSSARY.md` the terms. Use the glossary's words in code, tests and text.
ADR 0001 governs where code comes from, in this order: an installed library used as documented, code copied or adapted from an established project at a fixed commit, own code only where nothing fits.
Copied or adapted code carries one comment above it: what was taken, what differs, then the pinned link on the last line.

## Gates

Run these in order on Node 26 (`.nvmrc`) before you hand work over. CI runs the same list on every pull request (`.github/workflows/ci.yml`).

```bash
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm run format:check
npm run konsistent
npm test
npm run check:dupes
npm run knip
npm run build:smoke
```

`npm run build:smoke` builds with fixture values into `out-smoke/`, which nothing publishes.
CI then installs Chromium and runs `npx playwright test` against that export. Locally, `npm run e2e` runs the smoke build and the same browser tests.
`npm run build` is the strict build into `out/`: it fails on a missing or placeholder `NEXT_PUBLIC_*` value (`src/lib/env.ts`).
`npm run preview` and `npm run deploy` run `npm run build:deploy` first (`wrangler.jsonc`): the strict build, testnet4 only, then `npm run check:hosts`.
With `NEXT_PUBLIC_NETWORK=regtest`, `npm run dev` and `npm run build` accept a localhost or loopback `NEXT_PUBLIC_API_URL`.
A regtest build accepts any http or https API URL, placeholder hosts included: it runs on this machine and deploy refuses it.

## Static export

The app runs in the browser. Route handlers, middleware, server actions, `cookies()` and `headers()` break the Next.js export. A separate Worker handles only `/csp-report`.

- Response headers and the CSP come from `scripts/postbuild.mjs`, which writes `_headers` after each build. The policy lives in `scripts/csp.mjs`.
- Chain RPC hosts, the regtest Via node included, are defined in `src/lib/networks.ts`, backend and Bitcoin API hosts in `src/services/endpoints.ts`. The CSP reads both files: change a URL there.
- The WalletConnect origins are a list in `scripts/csp.mjs`. An origin from any other source needs an entry in that file.
- After you change a URL, run `npm run check:hosts`. It fails when a host no longer resolves or any of its addresses is private or link-local, and needs network access. On regtest it skips IP addresses and localhost names.
- The CSP is Report-Only. After `npm run preview`, read the browser console for violations.

## Assets

Via logos are in `public/logos/via/`, token logos in `public/logos/tokens/`, wallet logos in `public/logos/wallets/`.
`public/sw.js` stays at the root: browsers request `/sw.js` by URL.

## Duplication

`npm run check:dupes` fails on any exact copy of 5 lines and 50 tokens in `src` (`.jscpd.json`). Test files are excluded.
Two copies that share a shape can still follow different rules, such as a Deposit and a Withdrawal. Merge them only when they must change together.
Mark a deliberate copy with `// jscpd:ignore-start <reason>` and `// jscpd:ignore-end`.

## Audits

`npm run lint` is Oxlint (`.oxlintrc.json`). Its import rules keep `utils`, `lib` and `services` from importing components or the store, keep hooks from importing components, and keep ethers and via-ethers inside `src/services/bridge/withdraw.ts`, which pages load only when a Bitcoin Withdrawal is submitted.

- `npm run format:check`: Oxfmt (`.oxfmtrc.json`). It is a gate. `npm run format` rewrites the files.
- `npm run knip`: unused files, exports and dependencies (`knip.jsonc`). It is a gate.
- `npm run konsistent`: naming and export conventions, no barrel or value re-export file (`konsistent.json`). It is a gate.
- `npm run health`: jscpd's health score. It reports and never fails.

A finding is a question for the user: fix the code, or change the rule.

## Skills

`npm run skills` restores the agent skills at the commits in `skills-lock.json` into `.agents/skills/` and `.claude/skills/`, both git-ignored: `modern-web-guidance`, `konsistent-config`, `konsistent-fix-violations`, `jscpd`, `dry-refactoring`.
`npx skills add` and `npx skills update` change that lock file and run the pinned `skills` dev dependency.
Load `modern-web-guidance` first for HTML, CSS and client-side JavaScript work.

## Manual checks

Tests mock the wallets. A person with real wallets checks these on a testnet preview:

- browser-extension wallets
- WalletConnect QR, its session restored after a reload, and a session ended on the phone shown as disconnected
- the Via chain add and switch
- an Xverse deposit
- the faucet captcha, end to end
