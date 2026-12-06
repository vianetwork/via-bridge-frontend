---
status: accepted
---

# The app is static files on Cloudflare

The bridge is built as a Next.js static export and served by Cloudflare Workers Static Assets. It moved off Vercel to save hosting cost: everything the app does runs in the browser, so it needs no server, and Cloudflare serves static files for free.

## Consequences

Server features are off the table: route handlers, middleware, server actions, `cookies()` and `headers()`. Response headers and the CSP are written into `out/_headers` after each build.
