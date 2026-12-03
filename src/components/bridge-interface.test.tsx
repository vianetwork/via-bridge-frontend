/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BridgeInterface from "./bridge-interface";

const indexedDeposit = {
  id: "deposit-abc",
  type: "deposit" as const,
  amount: "0.001",
  status: "Processed" as const,
  timestamp: Date.now(),
  txHash: "abc",
  symbol: "BTC",
};

const store = {
  bitcoinAddress: "tb1qexample",
  viaAddress: null,
  isXverseConnected: true,
  isMetamaskConnected: false,
  transactions: [],
  btcTransactions: [indexedDeposit],
  isLoadingTransactions: false,
  fetchTransactions: vi.fn(),
};
vi.mock("@/store/wallet-store", () => ({
  useWalletStore: () => store,
  walletEvents: {
    metamaskConnected: { on: () => () => {} },
    xverseConnected: { on: () => () => {} },
    networkChanged: { on: () => () => {} },
  },
}));
vi.mock("@/components/bridge", () => ({ BridgeForm: () => null }));

describe("BridgeInterface history", () => {
  it("shows the fetched Bitcoin history", async () => {
    render(<BridgeInterface />);
    await userEvent.click(screen.getByRole("button", { name: /transaction history/i }));
    expect(screen.getByText(/deposit 0\.001 BTC/i)).toBeTruthy();
  });
});
