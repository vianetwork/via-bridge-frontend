---
status: accepted
---

# The wallet is checked at the moment of sending

Ethereum writes go through viem. Immediately before each request that makes the wallet sign or send, including viem's fallback send and the separate broadcast of a Via **Withdrawal**, the bridge checks that the wallet is still on the expected network, still on the account the transfer was reviewed for, and still the wallet the person has selected in the app. Cancel is disabled while a wallet prompt is open.

An earlier check, done before gas estimation or a block-number read, leaves a gap: a wallet that changed account under the same connection still sent from the old account in a test. A check anywhere but at the request itself cannot close that gap. A prompt that is already open cannot be withdrawn by the app, so offering Cancel there would promise something the app cannot do.

## Considered options

- wagmi `writeContract` alone: checks the network at send time, but not the selected wallet.
- Staying on ethers with a wrapper around the provider's request: works, but keeps a second send stack next to viem.
