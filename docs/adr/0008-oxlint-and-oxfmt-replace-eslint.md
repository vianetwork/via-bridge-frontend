---
status: accepted
---

# Oxlint and Oxfmt replace ESLint

After the rebuild, one pull request replaces ESLint with Oxlint and adds Oxfmt as the formatter. The two are not run side by side with ESLint. The reasons are fewer dependencies, a lint setup that does not depend on Next.js, and a formatter where the project had none.

The Oxlint rules come from the official migration tool (`@oxlint/migrate`) run on the existing ESLint config. The plugin list, ignore patterns and scripts are taken from Hyperlane's bridge UI template, a Next.js 16 and wagmi app that runs Oxlint without ESLint. Oxfmt is pinned to an exact version because it is still below 1.0 and its output can change between releases.

## Considered options

- Keep ESLint with `eslint-config-next`: nothing to migrate, but the config is tied to Next.js and the project still has no formatter.
- Run Oxlint beside ESLint: two linters for about 150 files add configuration without a benefit. No established project was found doing this with `eslint-config-next`.

## Consequences

- Three checks are lost: `semi` and `semi-style` (Oxfmt takes over semicolons) and one Next.js rule, `no-location-assign-relative-destination`.
- The first Oxfmt run rewrites most files in one commit. That commit goes into `.git-blame-ignore-revs`.
- If the app moves to Vue, Oxlint cannot lint Vue templates today, so ESLint would return for those.

## Amendment: what the move found

- Two more checks have no Oxlint target: `react/require-render-return` (nursery only) and `react/no-deprecated` (type-aware only). Neither matches code in this repository.
- Oxlint's `react/purity` and `nextjs/no-html-link-for-pages` found one case each that ESLint missed.
- The first Oxfmt run changes about 3,900 lines in 118 files. It lands as its own pull request, whose merge commit goes into `.git-blame-ignore-revs`. Until then `npm run format` exists and is not a gate.
