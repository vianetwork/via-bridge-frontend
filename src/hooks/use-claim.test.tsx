// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
import { useTransactionStore, type SavedRow } from "@/store/transaction-store";
import type { Transaction } from "@/services/api/transactions";
import { useClaim, useClaimStatuses } from "./use-claim";

const { post, vaultSays } = vi.hoisted(() => {
  // Services read build's settings when they load.
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
  });
  return { post: vi.fn(), vaultSays: { claimed: false } };
});
vi.mock("axios", async (importOriginal) => {
  const actual = await importOriginal<typeof import("axios")>();
  return { ...actual, default: { ...actual.default, post } };
});
// Vault's record, as wagmi's read gives it.
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useReadContracts: () => ({ data: [{ status: "success", result: [vaultSays.claimed] }], isError: false, isFetching: false }),
  useConfig: () => ({}),
  useConnection: () => ({ address: `0x${"99".repeat(20)}`, connector: { uid: "wallet" } }),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const VAULT = "0xdfa2de059b80dd48c6f51e1ee791241f144a7f54";
const RECEIVER = "0x855a5019f724a836356e99eb00eb17ec2a644de8";
const PAYLOAD = computeWithdrawalPayloadHash("14", VAULT, RECEIVER, "10000000");
const withdrawal: Transaction = {
  id: "w",
  type: "withdraw",
  amount: "10",
  status: "Relayed",
  timestamp: 1,
  txHash: `0x${"34".repeat(32)}`,
  symbol: "USDC",
  withdrawalId: "14",
  withdrawalShares: "10000000",
  withdrawalRecipient: RECEIVER,
  withdrawalL1Vault: VAULT,
  withdrawalPayloadHash: PAYLOAD,
};
const CLAIM = `0x${"c1".repeat(32)}`;
const claimRow = (change: object = {}) => ({
  id: `11155111:${CLAIM}`,
  type: "claim" as const,
  chainId: 11155111,
  hash: CLAIM,
  from: `0x${"99".repeat(20)}`,
  amount: "10",
  symbol: "USDC",
  timestamp: 1,
  claim: { vault: VAULT, payloadHash: PAYLOAD, receiver: RECEIVER, shares: "10000000" },
  ...change,
}) as SavedRow;

let root: Root | undefined;
let claims: ReturnType<typeof useClaimStatuses>;
function Probe({ onRender }: { onRender: (current: ReturnType<typeof useClaimStatuses>) => void }) {
  onRender(useClaimStatuses([withdrawal]));
  return null;
}
const status = () => claims.statusOf(claims.withdrawals[0]);
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));

async function mount(store: Partial<ReturnType<typeof useTransactionStore.getState>>) {
  useTransactionStore.setState({ saved: [], loaded: true, ...store });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root?.render(<QueryClientProvider client={new QueryClient()}><Probe onRender={(current) => (claims = current)} /></QueryClientProvider>));
}

beforeEach(() => {
  vaultSays.claimed = false;
  post.mockResolvedValue({ data: { success: true, data: [{ payload_hash: PAYLOAD, is_ready: true }] } });
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("Claim status of a ready withdrawal", () => {
  it("offers Claim when no Claim is saved for it", async () => {
    await mount({});
    await shows(() => expect(status()).toBe("claimable"));
  });

  it("offers nothing before saved Claims are read", async () => {
    await mount({ loaded: false });
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(status()).toBe("unknown");
  });

  it("is on its way while a Claim is saved for it, whichever account sent that Claim", async () => {
    await mount({ saved: [claimRow()] });
    await shows(() => expect(status()).toBe("claiming"));
  });

  it("is claimed once the saved Claim's receipt held the vault's event, even while the vault's record still says unclaimed", async () => {
    await mount({ saved: [claimRow({ claimed: true })] });
    await shows(() => expect([status(), claims.isClaimProven(claims.withdrawals[0])]).toEqual(["claimed", true]));
  });
});

describe("Claim button", () => {
  it("starts no Claim when another tab saved one for this Withdrawal since this tab last read", async () => {
    await mount({});
    await shows(() => expect(status()).toBe("claimable"));
    let claim!: ReturnType<typeof useClaim>;
    function Button({ onRender }: { onRender: (current: ReturnType<typeof useClaim>) => void }) {
      onRender(useClaim(claims.withdrawals[0]));
      return null;
    }
    const other = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => other.render(<QueryClientProvider client={new QueryClient()}><Button onRender={(current) => (claim = current)} /></QueryClientProvider>));
    // Saved by another tab: in storage, not yet in this tab's copy.
    localStorage.setItem(`via-bridge.history.v1:testnet4:${claimRow().id}`, JSON.stringify(claimRow()));
    await act(async () => claim.claim());
    expect(claim.isIdle).toBe(true);
    act(() => other.unmount());
  });
});
