---
status: proposed
---

# React or Vue, and the move to Vite

Open question, not yet decided: does the app stay on React or move to Vue (Nuxt)? The answer decides how the app gets onto Vite, and with it Rolldown.

The app runs entirely in the browser (ADR 0007), so it uses none of the server parts of Next.js. Next.js builds only with its own bundlers, so Rolldown reaches the app only through Vite. This is a separate effort after the rebuild (ADR 0001), never part of it.

Until it is decided, the app stays on Next.js. vinext is ruled out for now (2026-12-05): it is still described as beta, and the app may move to Vue, which vinext does not help with.

## Considered options

- **vinext: keep the Next.js code, build it with Vite.** The source files stay, so little is lost if the app later moves to Vue. A compatibility check on a copy of the app reported 97% with static export supported. vinext is young: its blog says 1.0, its docs say beta. A real build of this app was not run.
- **React app on Vite with a router.** Next.js is removed. Five pages become routes, 13 Next-specific imports and the CSP script are rewritten. If the app later moves to Vue, the page and routing work is done twice.
- **Nuxt (Vue).** Every component is rewritten. Nuxt builds on Vite, so Rolldown comes with it.
- **Stay on Next.js.** No work. No Rolldown for the app.

## Consequences

- Any route repeats every manual wallet check: browser wallets, WalletConnect, the Via chain add and switch, an Xverse deposit, the faucet captcha.
- Wallet libraries are the usual break point on Vite: `via-ethers` and `sats-connect` under Rolldown are not checked yet.
- Whichever route is chosen replaces ADR 0007's "Next.js static export" with a successor.
