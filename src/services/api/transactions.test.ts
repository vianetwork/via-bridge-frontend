import { describe, expect, it, vi } from "vitest";
import {
  mapApiTransactionsToAppFormat,
  mapEthApiTransactionsToAppFormat,
  matchingRelay,
} from "./transactions";

// Services read build's settings when they load.
vi.hoisted(() => {
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
  });
});

const STANDARD_VAULT = "0xDfA2De059b80DD48c6f51E1ee791241f144a7F54";
const YIELD_VAULT = "0x15Cc81D136277b5D38f75151dD5D0DB0571526Fc";
const RECEIVER = "0x855A5019f724A836356e99eb00eB17eC2a644De8";

const withdrawal = {
  id: "1",
  nonce: "14",
  l1_vault: STANDARD_VAULT,
  l2_vault: "0x59bc242EBB43e05707B05fBE04682C6E35EfB056",
  receiver: RECEIVER,
  shares: "10000000",
  block_number: "529",
  block_timestamp: "1700000000",
  transaction_hash: `0x${"34".repeat(32)}`,
};
const relay = {
  transaction_hash: `0x${"a4".repeat(32)}`,
  block_timestamp: "1700000100",
  vault_nonce: "14",
  l1_vault: STANDARD_VAULT.toLowerCase(),
  receiver: RECEIVER.toLowerCase(),
  shares: "10000000",
};

describe("matchingRelay", () => {
  it("accepts a relay of the same vault, nonce, receiver and amount, whatever the letter case", () => {
    expect(matchingRelay(withdrawal, relay)).toMatchObject({
      transaction_hash: relay.transaction_hash,
    });
  });

  it.each([
    ["the other vault with the same nonce", { l1_vault: YIELD_VAULT }],
    ["another nonce", { vault_nonce: "15" }],
    ["another receiver", { receiver: STANDARD_VAULT }],
    ["another amount", { shares: "10000001" }],
    ["a hex nonce that equals the decimal one", { vault_nonce: "0xe" }],
    ["a malformed vault", { l1_vault: "0x1234" }],
  ])("refuses a relay for %s", (_name, change) => {
    expect(matchingRelay(withdrawal, { ...relay, ...change })).toBeUndefined();
  });

  it("refuses a relay row from a backend that does not say which withdrawal it belongs to", () => {
    expect(
      matchingRelay(withdrawal, {
        transaction_hash: relay.transaction_hash,
        block_timestamp: relay.block_timestamp,
      }),
    ).toBeUndefined();
    expect(matchingRelay(withdrawal, null)).toBeUndefined();
  });
});

describe("a USDC withdrawal in the history", () => {
  const statusOf = (execution: typeof relay | null) =>
    mapEthApiTransactionsToAppFormat({
      deposits: [],
      withdrawals: [{ l2_withdrawal: withdrawal, l1_execution: execution }],
    }).transactions[0].status;

  it("is left out when its row is malformed, without taking the other rows with it", () => {
    const rows = mapEthApiTransactionsToAppFormat({
      deposits: [],
      withdrawals: [
        { l2_withdrawal: { ...withdrawal, shares: "ten" }, l1_execution: null },
        { l2_withdrawal: { ...withdrawal, l1_vault: "0x1234" }, l1_execution: null },
        { l2_withdrawal: { ...withdrawal, nonce: (2n ** 256n).toString() }, l1_execution: null },
        { l2_withdrawal: { ...withdrawal, shares: (2n ** 256n).toString() }, l1_execution: null },
        { l2_withdrawal: withdrawal, l1_execution: null },
      ],
    });
    expect(rows.transactions.map((row) => row.txHash)).toEqual([withdrawal.transaction_hash]);
  });

  it("stays listed, without relay, when its relay row is malformed", () => {
    const rows = mapEthApiTransactionsToAppFormat({
      deposits: [],
      withdrawals: [
        { l2_withdrawal: withdrawal },
        { l2_withdrawal: withdrawal, l1_execution: { ...relay, l1_vault: 5 } },
        { l2_withdrawal: withdrawal, l1_execution: { ...relay, transaction_hash: null } },
      ],
    });
    expect(rows.transactions).toHaveLength(3);
    for (const row of rows.transactions) {
      expect(row.status).toBe("ExecutedOnL2");
      expect(row.l1ExplorerUrl).toBeUndefined();
    }
  });

  it("is listed, with one hash, whatever letter case the backend sends its addresses in", () => {
    const hashOf = (change: object) => {
      const {
        transactions: [row],
      } = mapEthApiTransactionsToAppFormat({
        deposits: [],
        withdrawals: [{ l2_withdrawal: { ...withdrawal, ...change }, l1_execution: null }],
      });
      return "withdrawalPayloadHash" in row ? row.withdrawalPayloadHash : undefined;
    };
    const mixed = STANDARD_VAULT.replace("DfA2", "dFa2");
    expect(hashOf({ l1_vault: mixed })).toBe(hashOf({}));
    expect(hashOf({ receiver: `0x${RECEIVER.slice(2).toUpperCase()}` })).toBe(hashOf({}));
  });

  it("names its amount by the vault's share token", () => {
    const symbolOf = (l1_vault: string) =>
      mapEthApiTransactionsToAppFormat({
        deposits: [],
        withdrawals: [{ l2_withdrawal: { ...withdrawal, l1_vault }, l1_execution: null }],
      }).transactions[0].symbol;
    expect([symbolOf(STANDARD_VAULT), symbolOf(YIELD_VAULT)]).toEqual(["USDC", "vUSDC"]);
  });

  it("is Relayed only with its own relay, and never shown as finished by it", () => {
    expect(statusOf(relay)).toBe("Relayed");
    expect(statusOf({ ...relay, l1_vault: YIELD_VAULT })).toBe("ExecutedOnL2");
    expect(statusOf(null)).toBe("ExecutedOnL2");
  });
});

describe("a USDC history row", () => {
  it("is left out when its timestamp is past what a date holds, and the history says it is partial", () => {
    const history = mapEthApiTransactionsToAppFormat({
      deposits: [],
      withdrawals: [
        { l2_withdrawal: { ...withdrawal, block_timestamp: "8640000000000" }, l1_execution: null },
        { l2_withdrawal: { ...withdrawal, block_timestamp: "8640000000001" }, l1_execution: null },
        { l2_withdrawal: { ...withdrawal, transaction_hash: "0x34" }, l1_execution: null },
        { l2_withdrawal: { ...withdrawal, block_timestamp: "1.5" }, l1_execution: null },
      ],
    });
    expect(history.transactions).toHaveLength(1);
    expect(history.partial).toBe(true);
  });
});

describe("a Bitcoin history row", () => {
  const TXID = "ab".repeat(32);
  const VIA_HASH = `0x${"cd".repeat(32)}`;
  const deposit = {
    status: "Processed",
    block_number: 1,
    l2_receiver: "",
    value: 100_000,
    l1_tx_id: TXID,
    l2_tx_hash: VIA_HASH,
    created_at: 1_700_000_000,
  };
  const btcWithdrawal = {
    status: "Processed",
    l2_sender: "",
    l1_receiver: "",
    amount: "100000",
    block_number: 1,
    created_at: 1_700_000_000,
    l2_tx_hash: VIA_HASH,
    bridge_withdrawal: { tx_id: TXID },
  };
  const deposits = (...changes: object[]) =>
    mapApiTransactionsToAppFormat({
      deposits: changes.map((change) => ({ ...deposit, ...change })),
      withdrawals: [],
    });

  it.each([
    ["at the largest time a date holds", { created_at: 8_640_000_000_000 }, 1],
    ["one second past it", { created_at: 8_640_000_000_001 }, 0],
    ["at zero", { created_at: 0 }, 1],
    ["before zero", { created_at: -1 }, 0],
    ["with a fractional time", { created_at: 1.5 }, 0],
    ["with a txid of 63 characters", { l1_tx_id: TXID.slice(1) }, 0],
    ["with a txid that is no hex", { l1_tx_id: "zz".repeat(32) }, 0],
    ["with a numeric status", { status: 3 }, 0],
    ["with a null status", { status: null }, 0],
    ["with a negative amount", { value: -1 }, 0],
  ])("is listed %s only when valid", (_name, change, listed) => {
    expect(deposits(change).transactions).toHaveLength(listed);
  });

  it("keeps a status this build does not know, with no terminal meaning", () => {
    expect(deposits({ status: "Reorganised" }).transactions[0].status).toBe("Unknown");
  });

  it("leaves out only the link when its Via hash or payout is malformed or missing", () => {
    expect(deposits({ l2_tx_hash: "" }).transactions[0]).toMatchObject({
      txHash: TXID,
      l2ExplorerUrl: undefined,
    });
    const withdrawals = mapApiTransactionsToAppFormat({
      deposits: [],
      withdrawals: [
        { ...btcWithdrawal, bridge_withdrawal: null },
        { ...btcWithdrawal, bridge_withdrawal: { tx_id: 5 } },
      ],
    });
    expect(withdrawals.transactions.map((row) => row.l1ExplorerUrl)).toEqual([
      undefined,
      undefined,
    ]);
    expect(withdrawals.partial).toBe(false);
  });

  it("says the history is partial when every row is malformed, never that it is empty", () => {
    const history = deposits({ l1_tx_id: "" }, { created_at: "soon" });
    expect(history).toEqual({ transactions: [], partial: true });
  });
});
