---
status: accepted
---

# Cloudflare Turnstile protects the faucet

The faucet moves from ALTCHA to Cloudflare Turnstile. A faucet hands out free coins, so bot farms target it. Proof of work only costs them CPU time, while Turnstile judges the visitor. The site is already hosted on Cloudflare.

The backend must verify every token with Siteverify before paying out, so the switch ships with that backend change and never before it. Until then ALTCHA stays in place.

## Considered options

- Keep ALTCHA and raise its cost: it is replay-protected and rate-limited today, but a higher cost slows real visitors as much as bots.
