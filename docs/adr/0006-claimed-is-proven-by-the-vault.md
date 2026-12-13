---
status: proposed
---

# Claimed is proven by the Vault

Show **Claimed** only when a `WithdrawalClaimed` event on the expected chain matches the **Vault** address, message hash, receiver and shares. The chain, Vault and message hash form the **Withdrawal key**. The Vault flag alone withholds a second **Claim** and shows “Vault reports claimed”. Neither proves a positive payout. The Ethereum confirmation rule remains open. Today the app reads the latest state and logs, checks a receipt after one confirmation and keeps receipt evidence across reloads.

## Sepolia verification

For each proxy, the EIP-1967 implementation address and that implementation’s runtime were identical at its sample Claim block and finalized Sepolia block 12325017. These samples do not establish which implementation ran at intervening blocks. Compiling the pinned sources with Solidity 0.8.28, Paris, optimizer 200 runs and OpenZeppelin 5.4.0 reproduced the entire implementation runtime, including metadata.

| Vault and source                                                                                                                                       | Implementation                               | Bytes | Claim block |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ----: | ----------: |
| [Standard](https://github.com/vianetwork/via-ethereum-bridge/blob/bdfc13b221af2baaced230471c705ef6dd59f4a5/contracts/L1/VaultController.sol#L206-L305) | `0x2dB1A7f5755c5F422D0D127e327790Bc3431b376` | 14579 |     9918808 |
| [Yield](https://github.com/vianetwork/via-ethereum-bridge/blob/280eda2764c36de48defa4b599f7e83298af4b29/contracts/L1/VaultController.sol#L206-L305)    | `0xF5938C3C672dB591D6abf0B5c9B3dCF29C35500E` | 14722 |    10034108 |

Both implementations have two writes to `withdrawalInfo`.

- `updateWithdrawalState` requires the relayer role, a nonempty list and a positive batch number. If any message has not been received or already has a batch, the whole call reverts. Otherwise it records the batch and sets `isClaimed = false` for every message.
- `claimWithdrawal` requires a paired Vault and an unclaimed message for this Vault. It sets `isClaimed = true`, requires a positive exchange rate, burns shares, transfers assets and emits the event. A revert rolls back the flag. Both [standard](https://github.com/vianetwork/via-ethereum-bridge/blob/bdfc13b221af2baaced230471c705ef6dd59f4a5/contracts/L1/BufferManager.sol#L172-L183) and [yield](https://github.com/vianetwork/via-ethereum-bridge/blob/280eda2764c36de48defa4b599f7e83298af4b29/contracts/L1/BufferManager.sol#L188-L199) check receiver and liquidity. Neither requires a positive transfer. Integer division of `shares × exchangeRate` by `10^18` can round to zero.

## Relay evidence

On 2026-12-12, 34 testnet Withdrawals for two recipients returned `l1_execution` with `id`, `vault_nonce`, `l1_vault`, `receiver`, `shares`, `block_number`, `block_timestamp` and `transaction_hash`. All matched nonce and receiver, but 13 disagreed on Vault or shares. Require all four identity fields and a valid hash for **Relayed**. Missing, malformed or mismatched evidence leaves the Withdrawal visible as executed on Via without an Ethereum link. Claim eligibility is independent.
