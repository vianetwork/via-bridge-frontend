/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { BridgeRoute } from "@/services/bridge/types";
import { useBridgeSubmit } from "./use-bridge-submit";

const { addLocalTransaction } = vi.hoisted(() => ({ addLocalTransaction: vi.fn() }));
vi.mock("@/store/wallet-store", () => ({ useWalletStore: () => ({ addLocalTransaction }) }));
vi.mock("@/services/bridge/deposit", () => ({
  executeDeposit: vi.fn(async () => ({ txId: "deposit-tx", explorerUrl: "https://explorer/deposit-tx" })),
}));
vi.mock("@/services/bridge/withdraw", () => ({
  executeWithdraw: vi.fn(async () => ({ txHash: "0xwithdraw", explorerUrl: "https://explorer/0xwithdraw" })),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const btc = { symbol: "BTC" };
const route = (from: "bitcoin" | "evm", to: "bitcoin" | "evm", direction: "deposit" | "withdraw") =>
  ({
    direction,
    token: btc,
    fromNetwork: { type: from, displayName: from },
    toNetwork: { type: to, displayName: to },
  }) as unknown as BridgeRoute;

beforeEach(() => addLocalTransaction.mockClear());

describe("useBridgeSubmit local rows", () => {
  it("tags a Bitcoin deposit's pending row as BTC", async () => {
    const { result } = renderHook(() => useBridgeSubmit());
    await act(() =>
      result.current.submit({
        route: route("bitcoin", "evm", "deposit"),
        amount: "0.001",
        recipientAddress: "0x0000000000000000000000000000000000000001",
        bitcoinAddress: "tb1qexample",
        bitcoinPublicKey: "02".padEnd(66, "0"),
      }),
    );
    expect(addLocalTransaction).toHaveBeenCalledWith(expect.objectContaining({ symbol: "BTC" }));
  });

  it("tags a Bitcoin withdrawal's pending row as BTC", async () => {
    const { result } = renderHook(() => useBridgeSubmit());
    await act(() =>
      result.current.submit({
        route: route("evm", "bitcoin", "withdraw"),
        amount: "0.001",
        recipientAddress: "tb1qrecipient",
        bitcoinAddress: null,
        bitcoinPublicKey: null,
      }),
    );
    expect(addLocalTransaction).toHaveBeenCalledWith(expect.objectContaining({ symbol: "BTC" }));
  });
});
