---
status: accepted
---

# Sent transfers are saved one row per key

Each **Deposit**, **Withdrawal** and **Claim** this browser sent is saved in localStorage under its own key, `via-bridge.history.v1:<network>:<chain>:<first hash>`, as soon as its hash is known. `<network>` is the build's `NEXT_PUBLIC_NETWORK`, because the regtest Via node shares Via testnet's chain id. `<chain>` is the EVM chain id, or `bitcoin`. The row holds its id (`<chain>:<first hash>`), type, chain, current hash, sender, amount from the submitted units, symbol and the time it was saved. An EVM row also holds the nonce, target, calldata and value of its transaction once read from the node, value as decimal digits. A **Claim** row also holds its **Withdrawal key**, receiver and amount, and whether its receipt held the vault's claim event. Rows hold no status and no links: both are derived when shown. A row keeps fields this build does not know, so a field a newer build adds within `v1` survives an update by an older tab. A new field must be optional: a field older rows lack, or a changed meaning, needs `v2`.

A saved row is shown only to the account that sent it. Every row sent on an EVM chain is watched until the chain gives an outcome. A speed-up mined before a reload is found by sender and nonce once the node no longer knows the first hash: by the node's own lookup where it has one (Sepolia), else by a binary search over the sender's past nonce counts (the Via RPC). The row moves only when the found transaction has the same target, value and calldata. A **Claim** whose nonce went to another transaction leaves, and the vault decides from then on. A Bitcoin **Deposit** is checked against the Bitcoin network until it confirms, and leaves once every endpoint says it does not know it, when asked after its broadcast could still be under way. A regtest build does not check: it has no Bitcoin endpoint of its own network. A row leaves when its transfer is known to have failed, or when the backend reports it with a status the app knows. A **Claim** row stays as the history of that claim, because the backend does not report claims. While a **Claim** row exists, no second **Claim** is offered for that withdrawal, whoever sent the first.

One key per row means two tabs never overwrite each other's different rows. An update reads its row back from storage first, so it keeps what another tab saved before that read. Writes to the same row are not atomic across tabs. A row another tab removed is forgotten on its next update. A row storage refused to save lives in this page only, also when the page reads storage again, and is saved on its next update that storage accepts. A speed-up rewrites the same key, so a row is never missing in between. The version is in the key: an older build never reads or overwrites a newer layout.

The stored format lives in browsers and is costly to change once shipped: a change that is not an optional new field needs `v2`.

## Considered options

- zustand `persist`: writes the whole list from memory, so a second tab that has not yet seen a new row erases it.
- IndexedDB through `idb-keyval`: transactions per key, but a new dependency for a few small rows.
- One shared list, as before: the lost-update problem above.

## Consequences

- A Claim whose hash vanished from every node before its nonce was read stays "on its way". Only a contract refusal is at stake, not funds.
- A row whose nonce went elsewhere on the Via chain, where the search names no transaction, stays "on its way". It is never removed for that, because USDC Withdrawals are listed by Receiver and could vanish from the sender's history.
- A mined Claim without the vault's event counts as failed: it paid nothing and cannot pay later, and the vault's record decides from then on.
- Rows the earlier build kept in one list are not read, which drops #61's criterion that old rows still load. They name no sender, so they could not meet its first criterion without a node lookup per row. They only held transfers the backend had not reported yet, and it reports them once indexed.
