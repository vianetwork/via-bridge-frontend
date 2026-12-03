import { describe, it, expect, vi, beforeEach } from "vitest";
import { executeDeposit } from "./deposit";

const { signTransaction, getUTXOs, buildTransaction } = vi.hoisted(() => ({
  signTransaction: vi.fn(),
  getUTXOs: vi.fn(),
  buildTransaction: vi.fn(),
}));

vi.mock("sats-connect", () => ({ signTransaction, BitcoinNetworkType: { Testnet4: "Testnet4", Mainnet: "Mainnet" } }));
vi.mock("../bitcoin/utxo", () => ({ getUTXOs, checkIfEnoughBalance: () => {} }));
vi.mock("../bitcoin/transaction", () => ({
  buildTransaction,
  broadcastTransaction: vi.fn(),
  finalizeTransaction: vi.fn(),
  getTransactionExplorerUrl: () => "",
}));

const params = { bitcoinAddress: "tb1qexample", bitcoinPublicKey: "02ab", recipientViaAddress: "0x1111111111111111111111111111111111111111" };

describe("executeDeposit amount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUTXOs.mockResolvedValue([{ txid: "a", vout: 0, value: 1_000_000 }]);
    buildTransaction.mockRejectedValue(new Error("stop after build"));
  });

  it.each(["0.001000009", "abc", "-1", "0", ""])("rejects %j before reading UTXOs or opening the wallet", async (amountInBtc) => {
    await expect(executeDeposit({ ...params, amountInBtc })).rejects.toThrow();
    expect(getUTXOs).not.toHaveBeenCalled();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it("builds the PSBT with the exact sats the user entered", async () => {
    await expect(executeDeposit({ ...params, amountInBtc: "0.00100001" })).rejects.toThrow("stop after build");
    expect(buildTransaction.mock.calls[0][2]).toMatchObject({ satsAmount: 100_001 });
  });
});
