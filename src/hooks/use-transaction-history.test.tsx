// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { custom } from "viem";
import { createConfig, WagmiProvider } from "wagmi";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTransactionStore, type Transaction } from "@/store/transaction-store";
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
const ACCOUNTS = { kind: "bitcoin", bitcoinAddress: "tb1qsender", viaAddress: `0x${"11".repeat(20)}` } as const;
const pending = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: HASH,
  type: "deposit",
  amount: "0.001",
  status: "Pending",
  timestamp: 1_700_000_000_000,
  txHash: HASH,
  symbol: "BTC",
  ...overrides,
});
const reported = (status: string) => ({
  data: { success: true, data: { deposits: [{ status, block_number: 1, l2_receiver: "", value: 100_000, l1_tx_id: HASH, l2_tx_hash: "", created_at: 1_700_000_100 }], withdrawals: [] } },
});

/** Waits inside React's act until hook shows what is expected: no fixed pause is assumed to be enough. */
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));

/** Chain as app reads it: answers receipt requests from `receipts`, by transaction hash. */
const receipts = new Map<string, string>();
const chainNode = custom({
  request: async ({ method, params }: { method: string; params?: unknown[] }) => {
    if (method === "eth_chainId") return "0x6287";
    if (method === "eth_blockNumber") return "0x10";
    if (method !== "eth_getTransactionReceipt") throw new Error(`unexpected ${method}`);
    const hash = String(params?.[0]);
    const status = receipts.get(hash);
    if (!status) return null;
    return { transactionHash: hash, status, blockNumber: "0x1", blockHash: `0x${"00".repeat(32)}`, transactionIndex: "0x0", from: `0x${"11".repeat(20)}`, to: null, logs: [], logsBloom: "0x", cumulativeGasUsed: "0x1", gasUsed: "0x1", effectiveGasPrice: "0x1", type: "0x2", contractAddress: null };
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
  useTransactionStore.setState({ localTransactions: [] });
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
  get.mockReset();
  localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("a USDC withdrawal sent before the page was reloaded", () => {
  const SENT = `0x${"cd".repeat(32)}`;
  beforeEach(() => localStorage.setItem("wallet_local_transactions", JSON.stringify([pending({ id: SENT, txHash: SENT, type: "withdraw", symbol: "USDC" })])));

  it("is removed once the chain shows it reverted", async () => {
    receipts.set(SENT, "0x0");
    await load({ kind: "ethereum", address: undefined });
    await shows(() => expect(history.transactions).toEqual([]));
    expect(JSON.parse(localStorage.getItem("wallet_local_transactions")!)).toEqual([]);
  });

  it("stays listed once the chain shows it succeeded, until the backend reports it", async () => {
    receipts.set(SENT, "0x1");
    await load({ kind: "ethereum", address: undefined });
    await shows(() => expect(history.transactions.map(({ txHash }) => txHash)).toEqual([SENT]));
  });

  it("stays listed when the chain's answer has no readable status", async () => {
    receipts.set(SENT, "0x2");
    await load({ kind: "ethereum", address: undefined });
    await shows(() => expect(get).not.toHaveBeenCalled());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(history.transactions.map(({ txHash }) => txHash)).toEqual([SENT]);
  });

  it("stays listed while the chain has no answer", async () => {
    await load({ kind: "ethereum", address: undefined });
    await shows(() => expect(history.transactions.map(({ txHash }) => txHash)).toEqual([SENT]));
  });
});

describe("a transfer sent before the page was reloaded", () => {
  beforeEach(() => localStorage.setItem("wallet_local_transactions", JSON.stringify([pending()])));

  it("is still listed under its original hash, before any wallet is connected", async () => {
    await load({ kind: "bitcoin", bitcoinAddress: undefined, viaAddress: undefined });
    await shows(() => expect(history.transactions.map(({ txHash, status }) => [txHash, status])).toEqual([[HASH, "Pending"]]));
    expect(get).not.toHaveBeenCalled();
  });

  it("is listed once, with the backend's status, as soon as the backend reports it", async () => {
    get.mockResolvedValueOnce(reported("Processed"));
    await load(ACCOUNTS);
    await shows(() => expect(history.transactions.map(({ txHash, status }) => [txHash, status])).toEqual([[HASH, "Processed"]]));
    await shows(() => expect(JSON.parse(localStorage.getItem("wallet_local_transactions")!)).toEqual([]));
  });

  it("stays listed while the backend cannot be reached", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    await load(ACCOUNTS);
    await shows(() => expect(history.transactions.map(({ txHash }) => txHash)).toEqual([HASH]));
  });

  it("is not listed among the transfers of the other bridge", async () => {
    await load({ kind: "ethereum", address: undefined });
    await shows(() => expect(history.transactions).toEqual([]));
  });
});
