import { describe, expect, it } from "vitest";
import { NETWORKS, transactionExplorerUrl } from "./networks";

const EVM_HASH = `0x${"ab".repeat(32)}`;
const TXID = "cd".repeat(32);

describe("transactionExplorerUrl", () => {
  it("links each network's hash to that network's explorer", () => {
    expect(transactionExplorerUrl(NETWORKS.testnet4.via, EVM_HASH)).toBe(
      `https://explorer.testnet.vianetwork.xyz/tx/${EVM_HASH}`,
    );
    expect(transactionExplorerUrl(NETWORKS.testnet4.ethereum, EVM_HASH)).toBe(
      `https://sepolia.etherscan.io/tx/${EVM_HASH}`,
    );
    expect(transactionExplorerUrl(NETWORKS.testnet4.bitcoin, TXID)).toBe(
      `https://mempool.space/testnet4/tx/${TXID}`,
    );
  });

  it("never links a regtest hash to the public explorer", () => {
    expect(transactionExplorerUrl(NETWORKS.regtest.via, EVM_HASH)).toBe(
      `http://0.0.0.0:4000/tx/${EVM_HASH}`,
    );
    expect(NETWORKS.regtest.via.id).not.toBe(NETWORKS.testnet4.via.id);
    expect(NETWORKS.regtest.via.chain.id).toBe(NETWORKS.testnet4.via.chain.id);
  });

  it("gives no link for a hash that is not the network's own", () => {
    expect(transactionExplorerUrl(NETWORKS.testnet4.via, TXID)).toBeUndefined();
    expect(transactionExplorerUrl(NETWORKS.testnet4.bitcoin, EVM_HASH)).toBeUndefined();
    expect(transactionExplorerUrl(NETWORKS.testnet4.via, "0x1234")).toBeUndefined();
  });

  it("gives no link on a network without an explorer", () => {
    expect(
      transactionExplorerUrl({ ...NETWORKS.testnet4.bitcoin, explorer: undefined }, TXID),
    ).toBeUndefined();
  });
});
