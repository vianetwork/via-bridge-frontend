---
status: proposed
---

# Claimed is proven by the vault

A USDC **Withdrawal** counts as **Claimed** only on evidence from its **Vault**: the vault's claim event for that **Withdrawal key**, receiver and amount, or the vault's own record that the withdrawal was claimed. The backend's flag is never proof by itself.

The backend pairs records by a counter that the standard and yield vaults both start at zero, and it has reported a row as claimed while also reporting an error for it. A wrong "claimed" hides a withdrawal the person can still collect.

Proposed until the vault contracts confirm that only a claim sets the vault's record, and the confirmation rule on Ethereum is chosen.
