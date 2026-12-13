---
status: accepted
---

# The app is static files on Cloudflare

Next.js exports static pages. Cloudflare Workers Static Assets serves them with response headers from `out/_headers`. The app needs no Next.js server features.

Static Assets handles missing files. The only Worker route is the public `POST /csp-report`. Anyone can submit a report. A matching document origin filters unrelated reports without authenticating the sender. Each accepted batch logs only directives, blocked origins or browser labels, and known document paths. Invocation logs are disabled.

Keep CSP report-only through preview and real-wallet verification. When enforcing, send a second report-only policy only for a different proposed restriction.
