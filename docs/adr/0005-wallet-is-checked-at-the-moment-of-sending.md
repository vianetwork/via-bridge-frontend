---
status: accepted
---

# The wallet is checked at the moment of sending

Ethereum writes go through viem. Immediately before each request that makes the wallet sign or send, including viem's fallback send and the separate broadcast of a Via **Withdrawal**, the bridge checks that the wallet is still on the expected network, still on the account the transfer was reviewed for, and still the wallet the person has selected in the app. Cancel is disabled while a wallet prompt is open.

An earlier check, done before gas estimation or a block-number read, leaves a gap: a wallet that changed account under the same connection still sent from the old account in a test. A check anywhere but at the request itself cannot close that gap. A prompt that is already open cannot be withdrawn by the app, so offering Cancel there would promise something the app cannot do.

A Bitcoin **Deposit** follows the same rule. Xverse signs, and the bridge broadcasts. The bridge listens for Xverse's account, network and disconnect events from before the signing prompt. It reads the account again right before the prompt and right before the first broadcast. Any event, another account or network, or no answer within the read limit stops the **Deposit** before broadcast: the signed bytes are dropped and the person signs again. Listening alone is not enough: when Xverse lacks events, sats-connect binds nothing and only logs, and an Xverse whose listener takes another argument shape never calls back, so silence would look like no change. The read before broadcast is the check that always holds. Broadcasting anyway would send from an account the screen no longer shows, outside the history of the account on screen.

## Considered options

- wagmi `writeContract` alone: checks the network at send time, but not the selected wallet.
- Staying on ethers with a wrapper around the provider's request: works, but keeps a second send stack next to viem.

## Bitcoin miner fee

On testnet4, accept up to and including 10,000 sat/vB. Show the miner fee during wallet review separately from the Via verifier fee. Check the requested rate, the selected transaction including any change folded into the fee, and the final signed size before broadcast. A shorter signature can raise the effective rate. The original inputs determine the fee because wallet-supplied input amounts are outside the unsigned transaction.

There is no percentage warning on testnet4. Mainnet’s separate confirmation threshold and hard limit remain open.
