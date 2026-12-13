// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { custom, MethodNotFoundRpcError } from "viem";
import { createConfig, WagmiProvider } from "wagmi";
import { EthereumSepolia, ViaTestnet } from "@/lib/networks";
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
const VAULT = `0x${"33".repeat(20)}`;
const OTHER = `0x${"22".repeat(20)}`;
const ACCOUNTS = { kind: "bitcoin", bitcoinAddress: "tb1qsender", viaAddress: SENDER } as const;
const VIA = ViaTestnet.id;
const SEPOLIA = EthereumSepolia.id;

/** Writes row as earlier visit saved it. */
const save = (row: Record<string, unknown>) => {
  const id = `${row.chainId ?? "bitcoin"}:${row.hash}`;
  localStorage.setItem(
    `via-bridge.history.v1:testnet4:${id}`,
    JSON.stringify({ amount: "0.001", symbol: "BTC", timestamp: 1_700_000_000_000, ...row, id }),
  );
};
const reported = (status: string) => ({
  data: {
    success: true,
    data: {
      deposits: [
        {
          status,
          block_number: 1,
          l2_receiver: "",
          value: 100_000,
          l1_tx_id: HASH,
          l2_tx_hash: "",
          created_at: 1_700_000_100,
        },
      ],
      withdrawals: [],
    },
  },
});
/** Bitcoin network's `/tx/:txid` answer per txid: its status, or HTTP status code it fails with. No entry: not known (404). */
const bitcoin = new Map<string, { confirmed: boolean } | number>();
const backend = vi.fn();
const httpError = (status: number) =>
  Object.assign(new AxiosError("refused"), { response: { status } });
const routeGet = (url: string, ...rest: unknown[]) => {
  const txid = /\/tx\/(\w+)$/.exec(url)?.[1];
  if (!txid) return backend(url, ...rest);
  const answer = bitcoin.get(txid);
  if (answer === undefined) return Promise.reject(httpError(404));
  return typeof answer === "number"
    ? Promise.reject(httpError(answer))
    : Promise.resolve({ data: { txid, status: answer } });
};
const listed = () => history.transactions.map(({ txHash }) => txHash);
const stored = () =>
  Object.keys(localStorage).filter((key) => key.startsWith("via-bridge.history.v1:")).length;

/** Waits inside React's act until hook shows what is expected: no fixed pause is assumed to be enough. */
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));
const settle = () =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

/** Chain as app reads it: receipts and sent transactions by hash. */
const receipts = new Map<string, { status: string; logs?: unknown[] }>();
const transactions = new Map<string, { from: string; nonce: number; input?: string }>();
/** Transaction mined in each `sender:nonce` slot, for nodes that answer lookup by sender and nonce. */
const slots = new Map<string, string>();
let slotLookup = true;
/** Mined count node reports, when set: else one past highest filled nonce slot of sender. */
let minedCount: number | undefined;
const rpcCalls: string[] = [];
const chainNode = custom({
  request: async ({ method, params }: { method: string; params?: unknown[] }) => {
    rpcCalls.push(method);
    const hash = String(params?.[0]);
    if (method === "eth_chainId") return "0x6287";
    if (method === "eth_blockNumber") return "0x10";
    const asRpc = (hash: string) => {
      const sent = transactions.get(hash);
      return (
        sent && {
          hash,
          from: sent.from,
          nonce: `0x${sent.nonce.toString(16)}`,
          to: VAULT,
          value: "0x0",
          gas: "0x1",
          input: sent.input ?? "0x",
          type: "0x0",
          gasPrice: "0x1",
          blockHash: null,
          blockNumber: receipts.has(hash) ? "0x1" : null,
          transactionIndex: null,
          v: "0x1b",
          r: "0x1",
          s: "0x1",
        }
      );
    };
    if (method === "eth_getTransactionByHash") return asRpc(hash) ?? null;
    // Mined count: one past sender's highest filled slot. Nonce n is mined in block n + 1: count at block b is at most b.
    if (method === "eth_getTransactionCount") {
      if (minedCount !== undefined) return `0x${minedCount.toString(16)}`;
      const nonces = [...slots.keys()]
        .filter((key) => key.startsWith(`${hash.toLowerCase()}:`))
        .map((key) => Number(key.split(":")[1]));
      const count = nonces.length ? Math.max(...nonces) + 1 : 0;
      const tag = String(params?.[1]);
      return `0x${(tag.startsWith("0x") ? Math.min(count, Number(tag)) : count).toString(16)}`;
    }
    if (method === "eth_getBlockByNumber") {
      const nonce = Number(hash) - 1;
      const mined = [...slots]
        .filter(([key]) => Number(key.split(":")[1]) === nonce)
        .flatMap(([, found]) => asRpc(found) ?? []);
      return {
        number: hash,
        hash: `0x${"00".repeat(32)}`,
        parentHash: `0x${"00".repeat(32)}`,
        timestamp: "0x1",
        transactions: mined,
        logsBloom: null,
        nonce: null,
        baseFeePerGas: null,
        difficulty: "0x0",
        extraData: "0x",
        gasLimit: "0x1",
        gasUsed: "0x1",
        miner: VAULT,
        mixHash: `0x${"00".repeat(32)}`,
        receiptsRoot: `0x${"00".repeat(32)}`,
        sha3Uncles: `0x${"00".repeat(32)}`,
        size: "0x1",
        stateRoot: `0x${"00".repeat(32)}`,
        totalDifficulty: null,
        transactionsRoot: `0x${"00".repeat(32)}`,
        uncles: [],
      };
    }
    if (method === "eth_getTransactionBySenderAndNonce") {
      if (!slotLookup) throw new MethodNotFoundRpcError(new Error("Method not found"));
      const found = slots.get(`${String(params?.[0]).toLowerCase()}:${Number(params?.[1])}`);
      return (found && asRpc(found)) ?? null;
    }
    if (method !== "eth_getTransactionReceipt") throw new Error(`unexpected ${method}`);
    const receipt = receipts.get(hash);
    if (!receipt) return null;
    const block = {
      blockNumber: "0x1",
      blockHash: `0x${"00".repeat(32)}`,
      transactionHash: hash,
      transactionIndex: "0x0",
    };
    return {
      ...block,
      status: receipt.status,
      from: SENDER,
      to: null,
      logs: (receipt.logs ?? []).map((log) => ({ ...block, ...(log as object) })),
      logsBloom: "0x",
      cumulativeGasUsed: "0x1",
      gasUsed: "0x1",
      effectiveGasPrice: "0x1",
      type: "0x2",
      contractAddress: null,
    };
  },
});
const config = createConfig({
  chains: [ViaTestnet, EthereumSepolia],
  transports: { [ViaTestnet.id]: chainNode, [EthereumSepolia.id]: chainNode },
  connectors: [],
  storage: null,
});

let root: Root | undefined;
let history: ReturnType<typeof useTransactionHistory>;
let client: QueryClient;

function Probe({
  source,
  onRender,
}: {
  source: Parameters<typeof useTransactionHistory>[0];
  onRender: (history: ReturnType<typeof useTransactionHistory>) => void;
}) {
  onRender(useTransactionHistory(source));
  return null;
}

/** Mounting is what page load does: nothing is kept in memory from before. */
async function load(source: Parameters<typeof useTransactionHistory>[0]) {
  act(() => root?.unmount());
  useTransactionStore.setState({ saved: [], loaded: false });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root?.render(
      <WagmiProvider config={config}>
        <QueryClientProvider client={client}>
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
  slotLookup = true;
  minedCount = undefined;
  rpcCalls.length = 0;
  backend.mockReset();
  bitcoin.clear();
  slots.clear();
  get.mockReset().mockImplementation(routeGet);
  localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

const CALL = "0xb6b55f25";
const SPED_UP = `0x${"ef".repeat(32)}`;

describe("a USDC withdrawal sent before the page was reloaded", () => {
  const SENT = `0x${"cd".repeat(32)}`;
  const SENDER_VIEW = { kind: "ethereum", address: SENDER } as const;
  beforeEach(() =>
    save({ type: "withdraw", chainId: VIA, hash: SENT, from: SENDER, symbol: "USDC" }),
  );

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

  it("stays listed when the block search on a node without nonce lookup names no transaction", async () => {
    slotLookup = false;
    slots.set(`${SENDER}:4`, SPED_UP);
    save({
      type: "withdraw",
      chainId: VIA,
      hash: SENT,
      from: SENDER,
      symbol: "USDC",
      sent: { nonce: 4, to: VAULT, input: CALL, value: "0" },
    });
    await load(SENDER_VIEW);
    await shows(() => expect(rpcCalls).toContain("eth_getBlockByNumber"));
    await settle();
    expect(listed()).toEqual([SENT]);
  });

  it("moves to its speed-up, mined before the reload, on a node that cannot look up its nonce", async () => {
    slotLookup = false;
    slots.set(`${SENDER}:4`, SPED_UP);
    transactions.set(SPED_UP, { from: SENDER, nonce: 4, input: CALL });
    receipts.set(SPED_UP, { status: "0x1" });
    save({
      type: "withdraw",
      chainId: VIA,
      hash: SENT,
      from: SENDER,
      symbol: "USDC",
      sent: { nonce: 4, to: VAULT, input: CALL, value: "0" },
    });
    await load(SENDER_VIEW);
    await shows(() => expect(listed()).toEqual([SPED_UP]));
    expect(rpcCalls).toContain("eth_getBlockByNumber");
  });

  it("is not shown to another account", async () => {
    await load({ kind: "ethereum", address: OTHER });
    await settle();
    expect(history.transactions).toEqual([]);
  });
});

describe("a Claim sent before the page was reloaded", () => {
  const CLAIM = claimStandard.provenance.transactionHash;
  const claim = {
    vault: claimStandard.event.emitter,
    payloadHash: claimStandard.decodedArgs.messageHash,
    receiver: claimStandard.decodedArgs.receiver,
    shares: claimStandard.decodedArgs.shares,
  };
  beforeEach(() =>
    save({
      type: "claim",
      chainId: SEPOLIA,
      hash: CLAIM,
      from: SENDER,
      sent: { nonce: 3, to: VAULT, input: CALL, value: "0" },
      symbol: "USDC",
      amount: "10",
      claim,
    }),
  );
  const view = { kind: "ethereum", address: SENDER } as const;

  it("is listed as on its way while the chain has no answer", async () => {
    await load(view);
    await shows(() =>
      expect(history.transactions.map(({ type, status }) => [type, status])).toEqual([
        ["claim", "Pending"],
      ]),
    );
  });

  it("is shown as done, and stays listed, once its receipt holds the vault's claim event", async () => {
    receipts.set(CLAIM, { status: "0x1", logs: claimStandard.logs });
    await load(view);
    await shows(() =>
      expect(history.transactions.map(({ status }) => status)).toEqual(["Processed"]),
    );
    expect(useTransactionStore.getState().saved[0]).toMatchObject({ claimed: true });
  });

  it("moves to its speed-up and is shown as done once that receipt holds the vault's claim event", async () => {
    slots.set(`${SENDER}:3`, SPED_UP);
    transactions.set(SPED_UP, { from: SENDER, nonce: 3, input: CALL });
    receipts.set(SPED_UP, { status: "0x1", logs: claimStandard.logs });
    await load(view);
    await shows(() =>
      expect(useTransactionStore.getState().saved).toMatchObject([
        { hash: SPED_UP, claimed: true },
      ]),
    );
  });

  it("is shown as done when a replacement with other calldata, found while waiting, holds the vault's claim event", async () => {
    minedCount = 0;
    slots.set(`${SENDER}:3`, SPED_UP);
    transactions.set(SPED_UP, { from: SENDER, nonce: 3, input: "0x" });
    receipts.set(SPED_UP, { status: "0x1", logs: claimStandard.logs });
    await load(view);
    await shows(() =>
      expect(useTransactionStore.getState().saved).toMatchObject([
        { hash: SPED_UP, claimed: true },
      ]),
    );
  });

  it("is removed once its nonce is consumed and the node finds nothing in that slot", async () => {
    minedCount = 4;
    await load(view);
    await shows(() => expect(stored()).toBe(0));
  });

  it("is removed once its nonce went to a transaction without the vault's claim event, found block by block", async () => {
    slotLookup = false;
    slots.set(`${SENDER}:3`, SPED_UP);
    transactions.set(SPED_UP, { from: SENDER, nonce: 3, input: "0x" });
    receipts.set(SPED_UP, { status: "0x1", logs: [] });
    await load(view);
    await shows(() => expect(stored()).toBe(0));
  });

  it.each([
    ["it reverted", () => receipts.set(CLAIM, { status: "0x0" })],
    [
      "it was mined without the vault's claim event",
      () => receipts.set(CLAIM, { status: "0x1", logs: [] }),
    ],
    [
      "its nonce went to another transaction while the node still knows it",
      () => {
        transactions.set(CLAIM, { from: SENDER, nonce: 3, input: CALL });
        transactions.set(SPED_UP, { from: SENDER, nonce: 3, input: "0x" });
        slots.set(`${SENDER}:3`, SPED_UP);
        receipts.set(SPED_UP, { status: "0x1" });
      },
    ],
    [
      "its nonce went to another transaction",
      () => {
        slots.set(`${SENDER}:3`, SPED_UP);
        transactions.set(SPED_UP, { from: SENDER, nonce: 3, input: "0x" });
        receipts.set(SPED_UP, { status: "0x1" });
      },
    ],
  ])("is removed once %s", async (_name, chain) => {
    chain();
    await load(view);
    await shows(() => expect(history.transactions).toEqual([]));
    expect(stored()).toBe(0);
  });
});

describe("Bitcoin history in a fresh browser", () => {
  it.each(["Pending", "offline"])("refreshes only the credit after %s", async (initial) => {
    if (initial === "offline") backend.mockRejectedValueOnce(httpError(503));
    else backend.mockResolvedValueOnce(reported(initial));
    backend.mockResolvedValue(reported("Processed"));
    await load(ACCOUNTS);
    await shows(() =>
      expect(history.isUnavailable ? "offline" : history.transactions[0]?.status).toBe(initial),
    );
    const target = { address: SENDER, chainId: VIA };
    const pending = Promise.withResolvers<number>();
    const queryFn = vi.fn(async () => 105).mockReturnValueOnce(pending.promise);
    const balance = new QueryObserver(client, { queryKey: ["balance", target], queryFn });
    const stop = balance.subscribe(() => {});
    expect(queryFn).toHaveBeenCalledOnce();
    const keys = [
      ["bitcoin-balance", "testnet4", ACCOUNTS.bitcoinAddress],
      ["balance", { ...target, scopeKey: "inactive" }],
      ["balance", { address: OTHER, chainId: VIA }],
      ["balance", { address: SENDER, chainId: SEPOLIA }],
    ];
    for (const changed of [true, false]) {
      keys.forEach((key) => client.setQueryData(key, 1));
      await act(async () => void (await history.refresh()));
      if (changed) pending.resolve(100);
      const stale = keys.filter((key) => client.getQueryState(key)?.isInvalidated);
      expect(stale).toEqual(changed ? [keys[1]] : []);
    }
    stop();
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(balance.getCurrentResult().data).toBe(105);
  });

  it("makes no request without an account", async () => {
    await load({ kind: "bitcoin", bitcoinAddress: undefined, viaAddress: undefined });
    expect(backend).not.toHaveBeenCalled();
  });
});

describe("a transfer sent before the page was reloaded", () => {
  beforeEach(() => {
    save({ type: "deposit", hash: HASH, from: "tb1qsender" });
    bitcoin.set(HASH, { confirmed: false });
  });

  it("is listed under its original hash for the account that sent it", async () => {
    backend.mockRejectedValueOnce(httpError(400));
    await load({ kind: "bitcoin", bitcoinAddress: "tb1qsender", viaAddress: undefined });
    await shows(() =>
      expect(history.transactions.map(({ txHash, status }) => [txHash, status])).toEqual([
        [HASH, "Pending"],
      ]),
    );
    expect(history.isUnavailable).toBe(true);
  });

  it("is not listed for another Bitcoin account", async () => {
    await load({ kind: "bitcoin", bitcoinAddress: "tb1qother", viaAddress: undefined });
    await settle();
    expect(history.transactions).toEqual([]);
  });

  it("is listed once, with the backend's status, as soon as the backend reports it", async () => {
    backend.mockResolvedValueOnce(reported("Processed"));
    await load(ACCOUNTS);
    await shows(() =>
      expect(history.transactions.map(({ txHash, status }) => [txHash, status])).toEqual([
        [HASH, "Processed"],
      ]),
    );
    await shows(() => expect(stored()).toBe(0));
  });

  it("stays saved when the backend reports it with a status this build does not know", async () => {
    backend.mockResolvedValueOnce(reported("Reorganised"));
    await load(ACCOUNTS);
    await shows(() =>
      expect(history.transactions.map(({ status }) => status)).toEqual(["Unknown"]),
    );
    expect(stored()).toBe(1);
  });

  it("stays listed, with the history marked unavailable, while the backend cannot be reached", async () => {
    backend.mockRejectedValueOnce(new Error("offline"));
    await load(ACCOUNTS);
    await shows(() => expect([listed(), history.isUnavailable]).toEqual([[HASH], true]));
  });

  it("reads the history again by itself after the backend could not be reached", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // Nothing saved: no open row keeps list refreshing.
      localStorage.clear();
      backend
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(reported("Processed"));
      await load(ACCOUNTS);
      await shows(() => expect(history.isUnavailable).toBe(true));
      await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
      await shows(() =>
        expect([history.isUnavailable, history.transactions.map(({ status }) => status)]).toEqual([
          false,
          ["Processed"],
        ]),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays marked unavailable while the read is tried again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      localStorage.clear();
      backend
        .mockRejectedValueOnce(new Error("offline"))
        .mockReturnValueOnce(new Promise(() => {}));
      await load(ACCOUNTS);
      await shows(() => expect(history.isUnavailable).toBe(true));
      await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
      await shows(() => expect(backend).toHaveBeenCalledTimes(2));
      expect([history.isUnavailable, history.isLoading]).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays listed, with the history marked unavailable, when the backend's answer is not a history", async () => {
    backend.mockResolvedValueOnce({
      data: { success: true, data: { deposits: null, withdrawals: [] } },
    });
    await load(ACCOUNTS);
    await shows(() => expect([listed(), history.isUnavailable]).toEqual([[HASH], true]));
  });

  it("is not listed among the transfers of the other bridge", async () => {
    await load({ kind: "ethereum", address: SENDER });
    await settle();
    expect(history.transactions).toEqual([]);
  });
});

describe("a USDC deposit sped up in the wallet before the page was reloaded", () => {
  const SENT = `0x${"cd".repeat(32)}`;
  const view = { kind: "ethereum", address: SENDER } as const;
  // Node no longer knows first hash, and replacement was mined before page loaded.
  beforeEach(() => {
    save({
      type: "deposit",
      chainId: SEPOLIA,
      hash: SENT,
      from: SENDER,
      symbol: "USDC",
      sent: { nonce: 4, to: VAULT, input: CALL, value: "0" },
    });
    slots.set(`${SENDER}:4`, SPED_UP);
    receipts.set(SPED_UP, { status: "0x1" });
  });

  it("moves to the hash it confirmed under", async () => {
    transactions.set(SPED_UP, { from: SENDER, nonce: 4, input: CALL });
    await load(view);
    await shows(() => expect(listed()).toEqual([SPED_UP]));
    expect(stored()).toBe(1);
  });

  it("stays listed when its nonce is used but the node names no transaction in that slot", async () => {
    slots.clear();
    minedCount = 5;
    await load(view);
    await shows(() => expect(rpcCalls).toContain("eth_getTransactionBySenderAndNonce"));
    await settle();
    expect(listed()).toEqual([SENT]);
  });

  it("is removed when its nonce went to a transaction with other calldata", async () => {
    transactions.set(SPED_UP, { from: SENDER, nonce: 4, input: "0x" });
    await load(view);
    await shows(() => expect(history.transactions).toEqual([]));
    expect(stored()).toBe(0);
  });
});

describe("a Bitcoin deposit sent before the page was reloaded", () => {
  const view = { kind: "bitcoin", bitcoinAddress: "tb1qsender", viaAddress: undefined } as const;
  const saveSent = (ageMs: number) =>
    save({ type: "deposit", hash: HASH, from: "tb1qsender", timestamp: Date.now() - ageMs });

  it("is removed once the network no longer knows it", async () => {
    saveSent(3_600_000);
    await load(view);
    await shows(() => expect(history.transactions).toEqual([]));
    expect(stored()).toBe(0);
  });

  it("stays listed while the network does not know it yet: its broadcast may still be under way", async () => {
    saveSent(0);
    await load(view);
    await settle();
    expect(listed()).toEqual([HASH]);
  });

  it.each([
    ["it waits in the mempool", { confirmed: false }],
    ["it is confirmed", { confirmed: true }],
    ["the network cannot be read", 503],
  ] as const)("stays listed while %s", async (_name, answer) => {
    saveSent(3_600_000);
    bitcoin.set(HASH, answer);
    await load(view);
    await shows(() =>
      expect(get).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`/tx/${HASH}$`)),
        expect.anything(),
      ),
    );
    await settle();
    expect(listed()).toEqual([HASH]);
  });

  it("stays listed when the network's 'unknown' was asked during its broadcast and answered after it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      saveSent(0);
      get.mockImplementation((url: string, ...rest: unknown[]) => {
        if (!url.includes("/tx/")) return backend(url, ...rest);
        vi.setSystemTime(Date.now() + 3_600_000);
        return Promise.reject(httpError(404));
      });
      await load(view);
      await shows(() => expect(get).toHaveBeenCalled());
      await settle();
      expect(listed()).toEqual([HASH]);
    } finally {
      vi.useRealTimers();
    }
  });
});
