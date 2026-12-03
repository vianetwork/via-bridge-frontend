/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ethers } from "ethers";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
import { claimKey } from "@/services/ethereum/claim-status";
import { claimStatusOf, useWithdrawalReadinessStore } from "@/store/withdrawal-readiness-store";
import claimStandard from "@/services/ethereum/fixtures/vault-receipts/claim-standard.json";
import withdrawStandard from "@/services/ethereum/fixtures/vault-receipts/withdraw-standard.json";
import { useEthereumClaim, type ClaimableWithdrawal } from "./use-ethereum-claim";

const sepolia = 11155111;
const account = withdrawStandard.decodedArgs.receiver;
const otherAccount = "0x2222222222222222222222222222222222222222";

// Wallet as dapp sees it. Tests change it mid-flow to simulate user.
const wallet = { chainId: sepolia, accounts: [account], onSwitch: undefined as (() => void) | undefined };
const claimCalls: unknown[][] = [];
const chain = {
  receiptLogs: claimStandard.logs as { address: string; topics: string[]; data: string }[],
  claimGate: undefined as Promise<void> | undefined,
  rejectClaim: undefined as Error | undefined,
};

vi.mock("ethers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ethers")>();
  class Contract {
    claimWithdrawal = { populateTransaction: async (...args: unknown[]) => ({ to: "vault", data: args }) };
  }
  return { ...actual, ethers: { ...actual.ethers, Contract } };
});

const switchChain = vi.fn(async () => wallet.onSwitch?.());
vi.mock("wagmi", () => ({ useChainId: () => wallet.chainId, useSwitchChain: () => ({ mutateAsync: switchChain }) }));
vi.mock("@wagmi/core", () => ({
  getConnection: () => ({ address: account, connector: { uid: "a", name: "A" } }),
  getWalletClient: vi.fn(async () => ({})),
}));
vi.mock("@/lib/wagmi/config", () => ({ wagmiConfig: {} }));
vi.mock("@/lib/wagmi/client-to-signer", () => ({
  clientToSigner: () => ({
    address: account,
    provider: {
      send: async (method: string) => {
        if (method === "eth_chainId") return `0x${wallet.chainId.toString(16)}`;
        if (method === "eth_accounts") return wallet.accounts;
        return "0x6080"; // eth_getCode
      },
    },
    estimateGas: async () => 100_000n,
    // Same shape as ethers JsonRpcSigner.sendTransaction: it posts through this.sendUncheckedTransaction.
    async sendTransaction(this: { sendUncheckedTransaction: (tx: { data: unknown[] }) => Promise<string> }, tx: { data: unknown[] }) {
      const hash = await this.sendUncheckedTransaction(tx);
      return { hash, wait: async () => ({ logs: chain.receiptLogs }) };
    },
    sendUncheckedTransaction: async (tx: { data: unknown[] }) => {
      claimCalls.push(tx.data);
      if (chain.rejectClaim) throw chain.rejectClaim;
      await chain.claimGate;
      return "0xc1a1";
    },
  }),
}));

const { nonce, l1Vault, receiver, shares } = withdrawStandard.decodedArgs;
const payloadHash = computeWithdrawalPayloadHash(nonce, l1Vault, receiver, BigInt(shares));
const key = claimKey(sepolia, l1Vault, payloadHash);
const withdrawal: ClaimableWithdrawal = {
  key,
  nonce,
  shares,
  l1VaultAddress: l1Vault,
  l1ReceiverAddress: receiver,
  payloadHash,
  viaWithdrawalTxHash: withdrawStandard.provenance.transactionHash,
  viaExplorerUrl: "",
  timestamp: 0,
  symbol: "USDC",
  status: "claimable",
};
const status = () => claimStatusOf(useWithdrawalReadinessStore.getState(), key);

beforeEach(() => {
  claimCalls.length = 0;
  switchChain.mockClear();
  Object.assign(wallet, { chainId: sepolia, accounts: [account], onSwitch: undefined });
  Object.assign(chain, { receiptLogs: claimStandard.logs, claimGate: undefined, rejectClaim: undefined });
  useWithdrawalReadinessStore.setState({
    readinessMap: new Map([[key, { kind: "READY" }]]),
    claimedKeys: new Set(),
    claimingKeys: new Set(),
  });
});

describe("useEthereumClaim", () => {
  it("leaves a withdrawal claimable after the wallet rejects the claim", async () => {
    chain.rejectClaim = ethers.makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });
    const { result } = renderHook(() => useEthereumClaim());

    await act(() => expect(result.current.claim(withdrawal)).rejects.toThrow("user rejected"));

    expect(status()).toBe("claimable");
  });

  it("marks a withdrawal claimed when the receipt holds the vault's claim event for it", async () => {
    const { result } = renderHook(() => useEthereumClaim());

    await act(async () => expect(await result.current.claim(withdrawal)).toEqual({ txHash: "0xc1a1", claimed: true }));

    expect(status()).toBe("claimed");
  });

  it("keeps the hash but not claimed when the receipt has no matching claim event", async () => {
    chain.receiptLogs = [{ ...claimStandard.logs[0], address: otherAccount }];
    const { result } = renderHook(() => useEthereumClaim());

    await act(async () => expect(await result.current.claim(withdrawal)).toEqual({ txHash: "0xc1a1", claimed: false }));

    expect(status()).toBe("unknown");
  });

  it("sends one claim for two calls in the same tick", async () => {
    let open!: () => void;
    chain.claimGate = new Promise((resolve) => (open = resolve));
    const { result } = renderHook(() => useEthereumClaim());

    let first!: Promise<unknown>;
    await act(async () => {
      first = result.current.claim(withdrawal);
      await expect(result.current.claim(withdrawal)).rejects.toThrow("already in progress");
    });
    expect(status()).toBe("claiming");

    await act(async () => {
      open();
      await first;
    });
    expect(claimCalls).toHaveLength(1);
    expect(status()).toBe("claimed");
  });

  it("asks for no claim when the account changes during the network switch", async () => {
    wallet.chainId = 1;
    wallet.onSwitch = () => Object.assign(wallet, { chainId: sepolia, accounts: [otherAccount] });
    const { result } = renderHook(() => useEthereumClaim());

    await act(() => expect(result.current.claim(withdrawal)).rejects.toThrow("account changed"));

    expect(switchChain).toHaveBeenCalledWith(expect.objectContaining({ connector: expect.objectContaining({ uid: "a" }), chainId: sepolia }));
    expect(claimCalls).toHaveLength(0);
    expect(status()).toBe("claimable");
  });
});
