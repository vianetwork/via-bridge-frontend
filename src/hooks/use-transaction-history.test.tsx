// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { custom } from "viem";
import { createConfig, WagmiProvider } from "wagmi";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTransactionStore } from "@/store/transaction-store";
import claimStandard from "@/services/ethereum/fixtures/vault-receipts/claim-standard.json";
import { useTransactionHistory } from "./use-transaction-history";

const get = vi.hoisted(() => {
  // Services read build's settings when they load.
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
  });
  return vi.fn();
});
vi.mock("axios", async (importOriginal) => {
  const actual = await importOriginal<typeof import("axios")>();
  return { ...actual, default: { ...actual.default, get } };
});
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HASH = "ab".repeat(32);
const SENDER = `0x${"11".repeat(20)}`;
const OTHER = `0x${"22".repeat(20)}`;
const ACCOUNTS = { kind: "bitcoin", bitcoinAddress: "tb1qsender", viaAddress: SENDER } as const;
const VIA = ViaTestnet.id;
const SEPOLIA = EthereumSepolia.id;

/** Writes row as earlier visit saved it. */
const save = (row: Record<string, unknown>) => {
  const id = `${row.chainId ?? "bitcoin"}:${row.hash}`;
  localStorage.setItem(`via-bridge.history.v1:testnet4:${id}`, JSON.stringify({ amount: "0.001", symbol: "BTC", timestamp: 1_700_000_000_000, ...row, id }));
};
const reported = (status: string) => ({
  data: { success: true, data: { deposits: [{ status, block_number: 1, l2_receiver: "", value: 100_000, l1_tx_id: HASH, l2_tx_hash: "", created_at: 1_700_000_100 }], withdrawals: [] } },
});
const listed = () => history.transactions.map(({ txHash }) => txHash);
const stored = () => Object.keys(localStorage).filter((key) => key.startsWith("via-bridge.history.v1:")).length;

/** Waits inside React's act until hook shows what is expected: no fixed pause is assumed to be enough. */
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

/** Chain as app reads it: receipts and sent transactions by hash, and how many transactions each sender has mined. */
const receipts = new Map<string, { status: string; logs?: unknown[] }>();
const transactions = new Map<string, { from: string; nonce: number }>();
let mined = 0;
const chainNode = custom({
  request: async ({ method, params }: { method: string; params?: unknown[] }) => {
    const hash = String(params?.[0]);
    if (method === "eth_chainId") return "0x6287";
    if (method === "eth_blockNumber") return "0x10";
    if (method === "eth_getTransactionCount") return `0x${mined.toString(16)}`;
    if (method === "eth_getTransactionByHash") {
      const sent = transactions.get(hash);
      return sent && { hash, from: sent.from, nonce: `0x${sent.nonce.toString(16)}`, to: null, value: "0x0", gas: "0x1", input: "0x", type: "0x0", gasPrice: "0x1", blockHash: null, blockNumber: null, transactionIndex: null, v: "0x1b", r: "0x1", s: "0x1" };
    }
    if (method !== "eth_getTransactionReceipt") throw new Error(`unexpected ${method}`);
    const receipt = receipts.get(hash);
    if (!receipt) return null;
    const block = { blockNumber: "0x1", blockHash: `0x${"00".repeat(32)}`, transactionHash: hash, transactionIndex: "0x0" };
    return { ...block, status: receipt.status, from: SENDER, to: null, logs: (receipt.logs ?? []).map((log) => ({ ...block, ...(log as object) })), logsBloom: "0x", cumulativeGasUsed: "0x1", gasUsed: "0x1", effectiveGasPrice: "0x1", type: "0x2", contractAddress: null };
  },
});
const config = createConfig({ chains: [ViaTestnet, EthereumSepolia], transports: { [ViaTestnet.id]: chainNode, [EthereumSepolia.id]: chainNode }, connectors: [], storage: null });

let root: Root | undefined;
let history: ReturnType<typeof useTransactionHistory>;

function Probe({ source, onRender }: { source: Parameters<typeof useTransactionHistory>[0]; onRender: (history: ReturnType<typeof useTransactionHistory>) => void }) {
  onRender(useTransactionHistory(source));
  return null;
}

/** Mounting is what page load does: nothing is kept in memory from before. */
async function load(source: Parameters<typeof useTransactionHistory>[0]) {
  act(() => root?.unmount());
  useTransactionStore.setState({ saved: [], loaded: false });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root?.render(
      <WagmiProvider config={config}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <Probe source={source} onRender={(current) => (history = current)} />
        </QueryClientProvider>
      </WagmiProvider>,
    ),
  );
  // Fetch starts once component is mounted: its answer needs separate turn.
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
}

beforeEach(() => {
  receipts.clear();
  transactions.clear();
  mined = 0;
  get.mockReset();
  localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("a USDC withdrawal sent before the page was reloaded", () => {
  const SENT = `0x${"cd".repeat(32)}`;
  const SENDER_VIEW = { kind: "ethereum", address: SENDER } as const;
  beforeEach(() => save({ type: "withdraw", chainId: VIA, hash: SENT, from: SENDER, symbol: "USDC" }));

  it("is removed once the chain shows it reverted", async () => {
    receipts.set(SENT, { status: "0x0" });
    await load(SENDER_VIEW);
    await shows(() => expect(history.transactions).toEqual([]));
    expect(stored()).toBe(0);
  });

  it("stays listed once the chain shows it succeeded, until the backend reports it", async () => {
    receipts.set(SENT, { status: "0x1" });
    await load(SENDER_VIEW);
    await shows(() => expect(listed()).toEqual([SENT]));
  });

  it("stays listed when the chain's answer has no readable status", async () => {
    receipts.set(SENT, { status: "0x2" });
    await load(SENDER_VIEW);
    await settle();
    expect(listed()).toEqual([SENT]);
  });

  it("stays listed while the chain has no answer", async () => {
    await load(SENDER_VIEW);
    await shows(() => expect(listed()).toEqual([SENT]));
  });

  it("stays listed when its nonce went to another transaction: that may be its speed-up", async () => {
    mined = 4;
    await load(SENDER_VIEW);
    await settle();
    expect(listed()).toEqual([SENT]);
  });

  it("is not shown to another account", async () => {
    await load({ kind: "ethereum", address: OTHER });
    await settle();
    expect(history.transactions).toEqual([]);
  });
});

describe("a Claim sent before the page was reloaded", () => {
  const CLAIM = claimStandard.provenance.transactionHash;
  const claim = { vault: claimStandard.event.emitter, payloadHash: claimStandard.decodedArgs.messageHash, receiver: claimStandard.decodedArgs.receiver, shares: claimStandard.decodedArgs.shares };
  beforeEach(() => save({ type: "claim", chainId: SEPOLIA, hash: CLAIM, from: SENDER, nonce: 3, symbol: "USDC", amount: "10", claim }));
  const view = { kind: "ethereum", address: SENDER } as const;

  it("is listed as on its way while the chain has no answer", async () => {
    await load(view);
    await shows(() => expect(history.transactions.map(({ type, status }) => [type, status])).toEqual([["claim", "Pending"]]));
  });

  it("is shown as done, and stays listed, once its receipt holds the vault's claim event", async () => {
    receipts.set(CLAIM, { status: "0x1", logs: claimStandard.logs });
    await load(view);
    await shows(() => expect(history.transactions.map(({ status }) => status)).toEqual(["Processed"]));
    expect(useTransactionStore.getState().saved[0]).toMatchObject({ claimed: true });
  });

  it.each([
    ["it reverted", () => receipts.set(CLAIM, { status: "0x0" })],
    ["it was mined without the vault's claim event", () => receipts.set(CLAIM, { status: "0x1", logs: [] })],
    ["its nonce went to another transaction", () => (mined = 4)],
  ])("is removed once %s", async (_name, chain) => {
    chain();
    await load(view);
    await shows(() => expect(history.transactions).toEqual([]));
    expect(stored()).toBe(0);
  });
});

describe("a transfer sent before the page was reloaded", () => {
  beforeEach(() => save({ type: "deposit", hash: HASH, from: "tb1qsender" }));

  it("is listed under its original hash for the account that sent it", async () => {
    await load({ kind: "bitcoin", bitcoinAddress: "tb1qsender", viaAddress: undefined });
    await shows(() => expect(history.transactions.map(({ txHash, status }) => [txHash, status])).toEqual([[HASH, "Pending"]]));
    expect(get).not.toHaveBeenCalled();
  });

  it("is not listed for another Bitcoin account", async () => {
    await load({ kind: "bitcoin", bitcoinAddress: "tb1qother", viaAddress: undefined });
    await settle();
    expect(history.transactions).toEqual([]);
  });

  it("is listed once, with the backend's status, as soon as the backend reports it", async () => {
    get.mockResolvedValueOnce(reported("Processed"));
    await load(ACCOUNTS);
    await shows(() => expect(history.transactions.map(({ txHash, status }) => [txHash, status])).toEqual([[HASH, "Processed"]]));
    await shows(() => expect(stored()).toBe(0));
  });

  it("stays saved when the backend reports it with a status this build does not know", async () => {
    get.mockResolvedValueOnce(reported("Reorganised"));
    await load(ACCOUNTS);
    await shows(() => expect(history.transactions.map(({ status }) => status)).toEqual(["Unknown"]));
    expect(stored()).toBe(1);
  });

  it("stays listed, with the history marked unavailable, while the backend cannot be reached", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    await load(ACCOUNTS);
    await shows(() => expect([listed(), history.isUnavailable]).toEqual([[HASH], true]));
  });

  it("stays listed, with the history marked unavailable, when the backend's answer is not a history", async () => {
    get.mockResolvedValueOnce({ data: { success: true, data: { deposits: null, withdrawals: [] } } });
    await load(ACCOUNTS);
    await shows(() => expect([listed(), history.isUnavailable]).toEqual([[HASH], true]));
  });

  it("is not listed among the transfers of the other bridge", async () => {
    await load({ kind: "ethereum", address: SENDER });
    await settle();
    expect(history.transactions).toEqual([]);
  });
});
