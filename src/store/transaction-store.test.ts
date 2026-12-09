// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useTransactionStore } from "./transaction-store";

const OLD = `0x${"aa".repeat(32)}`;
const NEW = `0x${"bb".repeat(32)}`;
const row = { type: "withdraw", amount: "1", status: "Pending", symbol: "USDC", txHash: OLD, l2ExplorerUrl: `https://explorer.test/tx/${OLD}` } as const;
const store = () => useTransactionStore.getState();
const listed = () => store().localTransactions.map(({ txHash, l2ExplorerUrl }) => [txHash, l2ExplorerUrl]);

beforeEach(() => {
  localStorage.clear();
  useTransactionStore.setState({ localTransactions: [] });
});

describe("local transfers", () => {
  it.each(["null", "{}", '"text"', "not json", '[null, {"amount": "1"}]'])("loads nothing from stored value %j", (stored) => {
    localStorage.setItem("wallet_local_transactions", stored);
    store().loadLocalTransactions();
    expect(listed()).toEqual([]);
  });

  it("lists a hash once, however often it is recorded", () => {
    store().addLocalTransaction(row);
    store().addLocalTransaction(row);
    expect(listed()).toHaveLength(1);
  });

  it("moves a sped-up transfer to its new hash, explorer link included", () => {
    store().addLocalTransaction(row);
    store().moveLocalTransaction(OLD, NEW);
    expect(listed()).toEqual([[NEW, `https://explorer.test/tx/${NEW}`]]);
  });

  it("ends with one row when two watchers of the same transfer both report the new hash", () => {
    store().addLocalTransaction(row);
    store().moveLocalTransaction(OLD, NEW);
    store().removeLocalTransaction(OLD);
    store().addLocalTransaction({ ...row, txHash: NEW, l2ExplorerUrl: `https://explorer.test/tx/${NEW}` });
    store().moveLocalTransaction(OLD, NEW);
    expect(listed()).toEqual([[NEW, `https://explorer.test/tx/${NEW}`]]);
    expect(JSON.parse(localStorage.getItem("wallet_local_transactions")!)).toHaveLength(1);
  });
});
