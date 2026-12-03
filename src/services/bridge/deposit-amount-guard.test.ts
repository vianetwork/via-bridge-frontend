import { describe, it, expect, vi } from "vitest";

const { getUTXOs } = vi.hoisted(() => ({ getUTXOs: vi.fn(async () => []) }));
vi.mock("../bitcoin/utxo", () => ({ getUTXOs, checkIfEnoughBalance: vi.fn() }));
vi.mock("sats-connect", () => ({ signTransaction: vi.fn(), BitcoinNetworkType: {} }));
vi.mock("@/services/config", () => ({ BRIDGE_CONFIG: { defaultNetwork: "testnet4", addresses: { testnet4: "tb1qbridge" } } }));
vi.mock("../bitcoin/transaction", () => ({
  buildTransaction: vi.fn(),
  broadcastTransaction: vi.fn(),
  finalizeTransaction: vi.fn(),
  getTransactionExplorerUrl: vi.fn(),
}));

import { executeDeposit } from "./deposit";

describe("executeDeposit amount guard", () => {
  it.each(["1e-3", "0.001 BTC", ""])("rejects %j before touching UTXOs", async (amountInBtc) => {
    await expect(
      executeDeposit({ bitcoinAddress: "tb1qexample", bitcoinPublicKey: "02", recipientViaAddress: "00", amountInBtc }),
    ).rejects.toThrow("Invalid deposit amount");
    expect(getUTXOs).not.toHaveBeenCalled();
  });
});
