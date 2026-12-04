import { describe, it, expect } from "vitest";
import { mapEthApiTransactionsToAppFormat } from "./transactions";

// Nonce-0 USDC withdrawals by one account from both vaults on Via testnet, and standard vault relay on Sepolia.
// Deployed API returned that standard relay for yield withdrawal as well, because it joins on nonce alone.
const RECEIVER = "0xa1810a1f32f4dc6c5112b5b837b6975e56b489cc";
const STANDARD_L1_VAULT = "0xDfA2De059b80DD48c6f51E1ee791241f144a7F54";
const YIELD_L1_VAULT = "0x15Cc81D136277b5D38f75151dD5D0DB0571526Fc";

const standardWithdrawal = {
  id: "standard-0",
  nonce: "0",
  l1_vault: STANDARD_L1_VAULT,
  l2_vault: "0x59bc242EBB43e05707B05fBE04682C6E35EfB056",
  receiver: RECEIVER,
  shares: "20000000",
  block_number: "1",
  block_timestamp: "1700000000",
  transaction_hash: "0x849398c0c149196e8649e1cfab7158e88572facc1813b62960f78d9694435cc1",
};

const yieldWithdrawal = {
  ...standardWithdrawal,
  id: "yield-0",
  l1_vault: YIELD_L1_VAULT,
  l2_vault: "0x327d741E500E11Ab69F9D1A496A0ab4F934fA463",
  shares: "10000000",
  transaction_hash: "0x2f0f98baa2cea78494039a44e1cc98e7dbda3e74ddec32bd45106439307fbda1",
};

const STANDARD_RELAY_HASH = "0x061943d36527de745a719ac0defa97556e3e19edee6d623f02c617d36bbc9a41";
// API addresses are lower-case hex, unlike checksummed source fields above.
const standardRelay = {
  id: "relay-standard-0",
  vault_nonce: "0",
  l1_vault: STANDARD_L1_VAULT.toLowerCase(),
  receiver: RECEIVER,
  shares: "20000000",
  block_number: "9855221",
  block_timestamp: "1700000100",
  transaction_hash: STANDARD_RELAY_HASH,
};

type Withdrawal = typeof standardWithdrawal;
type Relay = Parameters<typeof mapEthApiTransactionsToAppFormat>[0]["withdrawals"][number]["l1_execution"];

function mapWithdrawal(l2Withdrawal: Withdrawal, l1Execution: Relay) {
  return mapEthApiTransactionsToAppFormat({
    deposits: [],
    withdrawals: [{ l2_withdrawal: l2Withdrawal, l1_execution: l1Execution }],
  })[0];
}

describe("mapEthApiTransactionsToAppFormat withdrawals", () => {
  it("shows a withdrawal with its matching relay as relayed, links the relay, and keeps claim inputs", () => {
    const row = mapWithdrawal(standardWithdrawal, standardRelay);

    expect(row.status).toBe("Relayed");
    expect(row.l1ExplorerUrl).toContain(STANDARD_RELAY_HASH);
    expect(row).toMatchObject({
      l1TxHash: STANDARD_RELAY_HASH,
      withdrawalId: "0",
      withdrawalShares: "20000000",
      withdrawalL1Vault: STANDARD_L1_VAULT,
      withdrawalRecipient: RECEIVER,
      withdrawalPayloadHash: expect.stringMatching(/^0x[0-9a-f]{64}$/),
    });
  });

  it("ignores the other vault's relay that shares the withdrawal's nonce", () => {
    const row = mapWithdrawal(yieldWithdrawal, standardRelay);

    expect(row.status).toBe("ExecutedOnL2");
    expect(row).toMatchObject({ l1TxHash: undefined, l1ExplorerUrl: undefined, withdrawalId: "0", withdrawalShares: "10000000", withdrawalL1Vault: YIELD_L1_VAULT });
  });

  it.each([
    ["nonce", { vault_nonce: "1" }],
    ["receiver", { receiver: "0x45902a95895510324421f6eeb76197bc199433ba" }],
    ["shares", { shares: "20000001" }],
  ])("ignores a relay whose %s differs", (_field, change) => {
    const row = mapWithdrawal(standardWithdrawal, { ...standardRelay, ...change });

    expect(row.status).toBe("ExecutedOnL2");
    expect(row.l1ExplorerUrl).toBeUndefined();
  });

  it("ignores a relay that lacks the fields needed to match it", () => {
    const row = mapWithdrawal(standardWithdrawal, { transaction_hash: STANDARD_RELAY_HASH, block_timestamp: "1700000100" });

    expect(row.status).toBe("ExecutedOnL2");
    expect(row.l1ExplorerUrl).toBeUndefined();
  });

  it("shows a withdrawal without a relay as executed on L2", () => {
    expect(mapWithdrawal(standardWithdrawal, null).status).toBe("ExecutedOnL2");
  });
});
