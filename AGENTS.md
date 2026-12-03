# via-bridge-frontend

Bridge UI for Via: Bitcoin and Ethereum deposits and withdrawals, faucet. Next.js static export hosted on Cloudflare Workers Static Assets.

## Gates

Run before handing work over, in this order, on Node 26 (`.nvmrc`):

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run check:dupes
NEXT_PUBLIC_NETWORK=testnet4 NEXT_PUBLIC_API_URL=https://api.example.invalid \
  NEXT_PUBLIC_WALLETCONNECT_ID=placeholder npm run build
```

`npm run build` fails without those variables: `src/lib/env.ts` validates them while prerendering, and the values are baked into the bundle.
That placeholder build writes `out/`. `npm run deploy` rebuilds before publishing, so it never ships it.

## Static export

Everything runs in the browser. Server features break the export: route handlers reading `Request`, middleware or `proxy.ts`, server actions, `cookies()`, and `headers()`/`redirects()` in `next.config.ts`.

Response headers and the CSP come from `scripts/postbuild.mjs`, which writes `out/_headers` after every build.
Chain RPCs come from `src/lib/wagmi/chains.ts`. Change a chain host there only. Other new external origins belong in the script's `connect-src` lists.
After changing any URL, run `npm run check:hosts`: it fails on hosts that no longer resolve. The CSP ships Report-Only: check the browser console for violations after `npm run preview`.

## Assets

`public/logos/via/` holds unedited copies from `vianetwork/via-brandbook` `logo/`. Replace them from there. Use `-white` on light surfaces, `-black` for the favicon and app icon. Orange is legacy.
Token logos go in `public/logos/tokens/`, wallet logos in `public/logos/wallets/`. Top-level `public/` folders share URLs with app routes. `public/sw.js` stays at the root, where requests for `/sw.js` look.

## Duplication

`npm run check:dupes` fails on any exact copy of at least 5 lines and 50 tokens in production `src` (`.jscpd.json`). Tests are excluded: each test keeps its own setup.
Before merging two copies, check that they must change together. Deposit and withdraw, or Bitcoin and Ethereum flows, can share a shape and still differ in rules.
A copy kept on purpose goes between `// jscpd:ignore-start <reason>` and `// jscpd:ignore-end`.

## Audits

`npm run konsistent` (structure conventions in `konsistent.json`) and `npm run knip` (unused files, exports, dependencies) report findings. A finding is a question for the user: fix the code, or change the rule. Edit `konsistent.json` through the `konsistent-config` skill.
`npm run health` prints jscpd's health score (duplication, dead code, complexity). It never fails on duplication; `check:dupes` does.

## Skills

`npm install` fetches these at their latest version into `.agents/skills` (`scripts/install-skills.mjs`; skipped when `CI` is set):

- `modern-web-guidance`: run first for HTML, CSS and client-side JavaScript work.
- `konsistent-config`, `konsistent-fix-violations`: for `konsistent.json` and its findings.
- `jscpd`, `dry-refactoring`: for `check:dupes` findings. Their example commands use other paths and flags. `npm run check:dupes` alone decides pass or fail.

## Comments

Check changed comments with `npx github:romanornr/telegrapher#04278769049c4bf019b06bb5e43acd970a64253d comment-style --diff <base>..HEAD`.
When Jev is signed in (`telegrapher auth`, OpenRouter sign-in saved under `~/.config/telegrapher/`) or `JEV_API_KEY` / `OPENROUTER_API_KEY` is set, this sends the selected comments, file names and nearby code to Jev's model provider.
For CI and sensitive diffs, add `--local-only`: code checks only, nothing leaves the machine.

## Manual checks

Tests mock wallets. These need a human with real wallets on a testnet preview: browser-extension wallets, WalletConnect QR and reconnect, the Via chain add and switch, an Xverse deposit, and the faucet captcha end to end. `DEPLOYMENT.md` lists the full release checklist.
