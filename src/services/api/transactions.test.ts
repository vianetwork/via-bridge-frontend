import { describe, expect, it, vi } from "vitest";
import { mapEthApiTransactionsToAppFormat, matchingRelay } from "./transactions";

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
    expect(matchingRelay(withdrawal, relay)).toBe(relay);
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
    expect(matchingRelay(withdrawal, { transaction_hash: relay.transaction_hash, block_timestamp: relay.block_timestamp })).toBeUndefined();
    expect(matchingRelay(withdrawal, null)).toBeUndefined();
  });
});

describe("a USDC withdrawal in the history", () => {
  const statusOf = (execution: typeof relay | null) =>
    mapEthApiTransactionsToAppFormat({ deposits: [], withdrawals: [{ l2_withdrawal: withdrawal, l1_execution: execution }] })[0].status;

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
    expect(rows.map((row) => row.txHash)).toEqual([withdrawal.transaction_hash]);
  });

  it("stays listed, without relay, when its relay row is malformed", () => {
    const malformed = [{ ...relay, l1_vault: 5 }, { ...relay, transaction_hash: null }] as unknown as (typeof relay)[];
    const rows = mapEthApiTransactionsToAppFormat({
      deposits: [],
      withdrawals: malformed.map((l1_execution) => ({ l2_withdrawal: withdrawal, l1_execution })),
    });
    expect(rows.map((row) => row.status)).toEqual(["ExecutedOnL2", "ExecutedOnL2"]);
  });

  it("is listed, with one hash, whatever letter case the backend sends its addresses in", () => {
    const hashOf = (change: object) => {
      const [row] = mapEthApiTransactionsToAppFormat({ deposits: [], withdrawals: [{ l2_withdrawal: { ...withdrawal, ...change }, l1_execution: null }] });
      return "withdrawalPayloadHash" in row ? row.withdrawalPayloadHash : undefined;
    };
    const mixed = STANDARD_VAULT.replace("DfA2", "dFa2");
    expect(hashOf({ l1_vault: mixed })).toBe(hashOf({}));
    expect(hashOf({ receiver: `0x${RECEIVER.slice(2).toUpperCase()}` })).toBe(hashOf({}));
  });

  it("names its amount by the vault's share token", () => {
    const symbolOf = (l1_vault: string) => mapEthApiTransactionsToAppFormat({ deposits: [], withdrawals: [{ l2_withdrawal: { ...withdrawal, l1_vault }, l1_execution: null }] })[0].symbol;
    expect([symbolOf(STANDARD_VAULT), symbolOf(YIELD_VAULT)]).toEqual(["USDC", "vUSDC"]);
  });

  it("is Relayed only with its own relay, and never shown as finished by it", () => {
    expect(statusOf(relay)).toBe("Relayed");
    expect(statusOf({ ...relay, l1_vault: YIELD_VAULT })).toBe("ExecutedOnL2");
    expect(statusOf(null)).toBe("ExecutedOnL2");
  });
});
