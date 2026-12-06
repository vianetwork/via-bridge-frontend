---
status: accepted
---

# Bitcoin wallet reads live in TanStack Query

What the Bitcoin wallet reports (addresses, network, balance) is read through TanStack Query, keyed by wallet, address and network. A wallet event invalidates the reads. The wallet store no longer holds session state.

A read that returns after the wallet changed must not be shown. TanStack Query, already used for fee quotes and claim polling, drops such a result by key. Keeping the reads in the store meant writing and maintaining our own check for late results.
