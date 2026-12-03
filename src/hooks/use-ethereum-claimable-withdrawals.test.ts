/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { claimKey } from "@/services/ethereum/claim-status";
import { useWithdrawalReadinessStore } from "@/store/withdrawal-readiness-store";
import type { Transaction } from "@/store/wallet-store";
import { useEthereumClaimableWithdrawals } from "./use-ethereum-claimable-withdrawals";

const vault = "0x00000000000000000000000000000000000000aa";
const row = (n: number): Transaction => ({
  id: `w${n}`,
  type: "withdraw",
  amount: "1",
  status: "Pending",
  timestamp: 0,
  txHash: `0x0${n}`,
  withdrawalId: String(n),
  withdrawalShares: "1000000",
  withdrawalRecipient: "0x00000000000000000000000000000000000000cc",
  withdrawalL1Vault: vault,
  withdrawalPayloadHash: `0x${String(n).repeat(64)}`,
});
const claimed = row(1);
const waiting = row(2);

vi.mock("@/hooks/use-wallet-state", () => ({ useWalletState: () => ({ viaAddress: undefined }) }));
vi.mock("@/store/wallet-store", () => ({ useWalletStore: () => ({ ethTransactions: [claimed, waiting] }) }));

beforeEach(() => {
  useWithdrawalReadinessStore.setState({
    readinessMap: new Map(),
    claimedKeys: new Set([claimKey(11155111, vault, claimed.withdrawalPayloadHash!)]),
    claimingKeys: new Set(),
    startPeriodicCheck: vi.fn(),
    stopPeriodicCheck: vi.fn(),
  });
});

describe("useEthereumClaimableWithdrawals", () => {
  it("does not count a claimed withdrawal as pending", () => {
    const { result } = renderHook(() => useEthereumClaimableWithdrawals());

    expect(result.current.pendingWithdrawals.map((w) => w.viaWithdrawalTxHash)).toEqual([waiting.txHash]);
    expect(result.current.readyCount).toBe(0);
  });
});
