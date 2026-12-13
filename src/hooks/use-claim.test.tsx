// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
import { useTransactionStore, type SavedRow } from "@/store/transaction-store";
import type { Transaction } from "@/services/api/transactions";
import { useClaim, useClaimStatuses } from "./use-claim";
// Receipt of Claim captured from deployed standard vault on Sepolia: Withdrawal 14 below.
import claimStandard from "@/services/ethereum/fixtures/vault-receipts/claim-standard.json";

const { post, vaultSays, searchEvents } = vi.hoisted(() => {
  // Services read build's settings when they load.
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
  });
  return { post: vi.fn(), vaultSays: { claimed: false, unreadable: false }, searchEvents: vi.fn() };
});
// Log search on Sepolia, as wagmi's action gives it.
vi.mock("wagmi/actions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi/actions")>()),
  getContractEvents: searchEvents,
}));
vi.mock("axios", async (importOriginal) => {
  const actual = await importOriginal<typeof import("axios")>();
  return { ...actual, default: { ...actual.default, post } };
});
// Vault's record, as wagmi's read gives it.
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useReadContracts: () =>
    vaultSays.unreadable
      ? { data: undefined, isError: true, isFetching: false }
      : {
          data: [{ status: "success", result: [vaultSays.claimed] }],
          isError: false,
          isFetching: false,
        },
  useConfig: () => ({}),
  useConnection: () => ({ address: `0x${"99".repeat(20)}`, connector: { uid: "wallet" } }),
}));
// USDC closed to new transfers: known vaults keep its withdrawals listed and claimable.
vi.mock("@/services/ethereum/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/ethereum/config")>();
  return {
    ...actual,
    SUPPORTED_ASSETS: actual.SUPPORTED_ASSETS.map((asset) => ({ ...asset, active: false })),
  };
});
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
const claimRow = (change: object = {}) =>
  ({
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
let listed = [withdrawal];
let dialogOpen = true;
function Probe({ onRender }: { onRender: (current: ReturnType<typeof useClaimStatuses>) => void }) {
  onRender(useClaimStatuses(listed, dialogOpen));
  return null;
}
const status = () => claims.statusOf(claims.withdrawals[0]);
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));

let client: QueryClient;
const render = () =>
  act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <Probe onRender={(current) => (claims = current)} />
      </QueryClientProvider>,
    ),
  );
async function mount(store: Partial<ReturnType<typeof useTransactionStore.getState>>) {
  useTransactionStore.setState({ saved: [], loaded: true, ...store });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  client = new QueryClient();
  await render();
}

beforeEach(() => {
  listed = [withdrawal];
  dialogOpen = true;
  vaultSays.claimed = false;
  vaultSays.unreadable = false;
  searchEvents.mockReset();
  post.mockResolvedValue({
    data: { success: true, data: [{ payload_hash: PAYLOAD, is_ready: true }] },
  });
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("Claim status of a ready withdrawal", () => {
  it("offers Claim when no Claim is saved for it, also when its asset is closed to new transfers", async () => {
    await mount({});
    await shows(() => expect(status()).toBe("claimable"));
  });

  it("leaves out a withdrawal to a vault this build does not know", async () => {
    const vault = `0x${"ab".repeat(20)}`;
    listed = [
      {
        ...withdrawal,
        id: "x",
        withdrawalL1Vault: vault,
        withdrawalPayloadHash: computeWithdrawalPayloadHash("14", vault, RECEIVER, "10000000"),
      },
      withdrawal,
    ];
    await mount({});
    expect(claims.withdrawals.map(({ key }) => key.vault.toLowerCase())).toEqual([VAULT]);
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
    await shows(() =>
      expect([status(), claims.isClaimProven(claims.withdrawals[0])]).toEqual(["claimed", true]),
    );
  });

  it("is proven claimed after a reload once the vault's claim event is found on Sepolia", async () => {
    vaultSays.claimed = true;
    searchEvents.mockResolvedValue(claimStandard.logs);
    await mount({});
    await shows(() =>
      expect([status(), claims.isClaimProven(claims.withdrawals[0])]).toEqual(["claimed", true]),
    );
  });

  it("retries a missing log on a later opening and retains proof if the Vault read fails", async () => {
    vaultSays.claimed = true;
    searchEvents.mockResolvedValueOnce([]).mockResolvedValue(claimStandard.logs);
    dialogOpen = false;
    await mount({});
    await shows(() => expect(status()).toBe("claimed"));
    expect(searchEvents).not.toHaveBeenCalled();
    expect(claims.isClaimProven(claims.withdrawals[0])).toBe(false);
    for (const [seconds, calls, proven] of [
      [0, 1, false],
      [1, 1, false],
      [121, 2, true],
      [242, 2, true],
    ] as const) {
      vi.setSystemTime(1_700_000_000_000 + seconds * 1000);
      dialogOpen = true;
      await render();
      await shows(() => expect(claims.isClaimProven(claims.withdrawals[0])).toBe(proven));
      expect(searchEvents).toHaveBeenCalledTimes(calls);
      dialogOpen = false;
      await render();
    }
    vaultSays.unreadable = true;
    await render();
    await shows(() => expect(status()).toBe("claimed"));
  });

  it("stays claimed by the vault's word when the node refuses the log search", async () => {
    vaultSays.claimed = true;
    searchEvents.mockRejectedValue(new Error("eth_getLogs is limited to a 10,000 range"));
    await mount({});
    await shows(() => expect(searchEvents).toHaveBeenCalledTimes(1));
    await shows(() =>
      expect([status(), claims.isClaimProven(claims.withdrawals[0])]).toEqual(["claimed", false]),
    );
  });

  it("does not search while the vault says unclaimed", async () => {
    await mount({});
    await shows(() => expect(status()).toBe("claimable"));
    expect(searchEvents).not.toHaveBeenCalled();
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
    await act(async () =>
      other.render(
        <QueryClientProvider client={new QueryClient()}>
          <Button onRender={(current) => (claim = current)} />
        </QueryClientProvider>,
      ),
    );
    // Saved by another tab: in storage, not yet in this tab's copy.
    localStorage.setItem(
      `via-bridge.history.v1:testnet4:${claimRow().id}`,
      JSON.stringify(claimRow()),
    );
    await act(async () => claim.claim());
    expect(claim.isIdle).toBe(true);
    act(() => other.unmount());
  });
});
