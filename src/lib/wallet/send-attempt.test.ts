import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createConfig } from "wagmi";
import { connect, disconnect, getConnection, switchConnection } from "wagmi/actions";
import { injected } from "wagmi/connectors";
import { ethers, type FetchGetUrlFunc } from "ethers";
import { types } from "via-ethers";
import { defineChain, http } from "viem";
import { createSendAttempt, WalletChangedError } from "./send-attempt";
import { executeViaWithdrawal } from "@/services/bridge/withdraw";
import { isCancelled } from "@/utils/errors";

const VIA_CHAIN_ID = 25223;
const OTHER_CHAIN_ID = 11155111;
const RECIPIENT = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const FEE = {
  gas_limit: "0x30d40",
  gas_per_pubdata_limit: "0xc350",
  max_fee_per_gas: "0x5f5e100",
  max_priority_fee_per_gas: "0x5f5e100",
};

const chain = (id: number) =>
  defineChain({
    id,
    name: `chain ${id}`,
    nativeCurrency: { name: "BTC", symbol: "BTC", decimals: 18 },
    rpcUrls: { default: { http: ["http://rpc.invalid"] } },
  });

/** Injected wallet with throwaway keys. It answers way MetaMask does: selected account first. */
class FakeWallet {
  chainId = VIA_CHAIN_ID;
  requests: string[] = [];
  whilePromptOpen?: () => void | Promise<void>;
  failReads = false;
  private wallets: ethers.HDNodeWallet[];

  constructor(
    readonly name: string,
    wallets: ethers.HDNodeWallet[],
  ) {
    this.wallets = [...wallets];
  }
  get accounts() {
    return this.wallets.map((wallet) => wallet.address.toLowerCase());
  }
  select(address: string) {
    this.wallets.sort((a) => (a.address.toLowerCase() === address.toLowerCase() ? -1 : 1));
  }
  on() {}
  removeListener() {}
  request = async ({ method, params }: { method: string; params?: unknown }): Promise<unknown> => {
    this.requests.push(method);
    if (this.failReads && (method === "eth_accounts" || method === "eth_chainId"))
      throw new Error("wallet locked");
    switch (method) {
      case "eth_chainId":
        return ethers.toQuantity(this.chainId);
      case "eth_accounts":
      case "eth_requestAccounts":
        return this.accounts;
      case "eth_getTransactionCount":
        return "0x0";
      case "eth_signTypedData_v4": {
        const [address, json] = params as [string, string];
        const typed = JSON.parse(json);
        const wallet = this.wallets.find(
          (candidate) => candidate.address.toLowerCase() === address.toLowerCase(),
        );
        if (!wallet) throw Object.assign(new Error("unauthorized"), { code: 4100 });
        const messageTypes = { ...typed.types };
        delete messageTypes.EIP712Domain;
        const signature = await wallet.signTypedData(typed.domain, messageTypes, typed.message);
        await this.whilePromptOpen?.();
        return signature;
      }
      case "eth_sendTransaction":
        await this.whilePromptOpen?.();
        return `0x${"ab".repeat(32)}`;
      default:
        throw Object.assign(new Error(`unsupported ${method}`), { code: 4200 });
    }
  };
  get prompts() {
    return this.requests.filter(
      (method) => method === "eth_signTypedData_v4" || method === "eth_sendTransaction",
    ).length;
  }
}

type RpcCall = { id: number; method: string; params: string[] };

/** Via RPC as ethers transport: every HTTP request that would leave app lands here. */
class FakeViaRpc {
  posts: string[][] = [];
  accepted: string[] = [];
  answerOnce?: () => { statusCode: number; headers: Record<string, string> };

  send: FetchGetUrlFunc = async (request) => {
    const body: RpcCall | RpcCall[] = JSON.parse(ethers.toUtf8String(request.body!));
    const calls = Array.isArray(body) ? body : [body];
    this.posts.push(calls.map((call) => call.method));
    if (this.answerOnce && calls.some((call) => call.method === "eth_sendRawTransaction")) {
      const answer = this.answerOnce();
      this.answerOnce = undefined;
      return { statusMessage: "", body: null, ...answer };
    }
    const results = calls.map((call) => ({
      jsonrpc: "2.0",
      id: call.id,
      result: this.answer(call),
    }));
    return {
      statusCode: 200,
      statusMessage: "OK",
      headers: { "content-type": "application/json" },
      body: ethers.toUtf8Bytes(JSON.stringify(Array.isArray(body) ? results : results[0])),
    };
  };

  private answer(call: RpcCall): unknown {
    switch (call.method) {
      case "eth_chainId":
        return ethers.toQuantity(VIA_CHAIN_ID);
      case "eth_blockNumber":
        return "0x10";
      case "eth_getBalance":
        return ethers.toQuantity(10n ** 18n);
      case "zks_estimateFee":
        return FEE;
      case "eth_sendRawTransaction":
        this.accepted.push(call.params[0]);
        return types.Transaction.from(call.params[0]).hash;
      default:
        throw new Error(`fake Via RPC: unsupported ${call.method}`);
    }
  }

  get broadcasts() {
    return this.posts.filter((methods) => methods.includes("eth_sendRawTransaction")).length;
  }
}

async function setup() {
  const [a, b] = [ethers.Wallet.createRandom(), ethers.Wallet.createRandom()];
  const wallet = new FakeWallet("wallet", [a, b]);
  const sameAccountElsewhere = new FakeWallet("other wallet", [a]);
  const config = createConfig({
    chains: [chain(VIA_CHAIN_ID), chain(OTHER_CHAIN_ID)],
    transports: { [VIA_CHAIN_ID]: http(), [OTHER_CHAIN_ID]: http() },
    connectors: [],
    multiInjectedProviderDiscovery: false,
    storage: null,
  });
  const connectorFor = (target: FakeWallet) =>
    injected({
      target: { id: target.name, name: target.name, provider: target as never },
      shimDisconnect: false,
    });
  await connect(config, { connector: connectorFor(sameAccountElsewhere) });
  await connect(config, { connector: connectorFor(wallet) });
  const connections = [...config.state.connections.values()];
  const cancel = new AbortController();
  const onPrompt = vi.fn();
  const shown = getConnection(config);
  const reviewed = { address: shown.address!, connectorUid: shown.connector!.uid };
  const attempt = await createSendAttempt({
    config,
    chainId: VIA_CHAIN_ID,
    signal: cancel.signal,
    reviewed,
  });
  attempt.onPrompt = onPrompt;
  wallet.requests = [];
  return {
    config,
    wallet,
    reviewed,
    attempt,
    cancel,
    onPrompt,
    accountB: b.address,
    otherConnector: connections.find(
      (connection) => connection.connector.name === sameAccountElsewhere.name,
    )!.connector,
  };
}
type Context = Awaited<ReturnType<typeof setup>>;

const sendTransaction = (context: Context) =>
  context.attempt.wallet.request({
    method: "eth_sendTransaction",
    params: [{ from: context.attempt.address }],
  });

/** Every way wallet stops being reviewed one, each as smallest change that causes it. */
const CHANGES: [name: string, change: (context: Context) => unknown, expected: unknown][] = [
  [
    "the wallet switches to another account that is also authorised",
    (c) => c.wallet.select(c.accountB),
    new WalletChangedError("account"),
  ],
  [
    "the wallet switches to another network",
    (c) => void (c.wallet.chainId = OTHER_CHAIN_ID),
    new WalletChangedError("network"),
  ],
  [
    "another wallet with the same account is selected in the app",
    (c) => switchConnection(c.config, { connector: c.otherConnector }),
    new WalletChangedError("connection"),
  ],
  [
    "the wallet is disconnected in the app",
    (c) => disconnect(c.config, { connector: c.attempt.connector }),
    new WalletChangedError("connection"),
  ],
  [
    "the same wallet is disconnected and connected again",
    async (c) => {
      await disconnect(c.config, { connector: c.attempt.connector });
      await connect(c.config, { connector: c.attempt.connector });
      expect(getConnection(c.config).connector?.uid).toBe(c.attempt.connector.uid);
    },
    new WalletChangedError("connection"),
  ],
  [
    "the wallet stops answering",
    (c) => void (c.wallet.failReads = true),
    new WalletChangedError("connection"),
  ],
  ["the person cancels", (c) => c.cancel.abort(), expect.objectContaining({ name: "AbortError" })],
];

beforeEach(() => {
  // wagmi's injected connector finds no provider without window object.
  vi.stubGlobal("window", {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("starting an attempt", () => {
  const start = (context: Context, chainId = VIA_CHAIN_ID) =>
    createSendAttempt({
      config: context.config,
      chainId,
      signal: context.cancel.signal,
      reviewed: context.reviewed,
    });

  it("refuses when another wallet was selected after the person submitted", async () => {
    const context = await setup();
    await switchConnection(context.config, { connector: context.otherConnector });
    await expect(start(context)).rejects.toEqual(new WalletChangedError("connection"));
  });

  it("refuses when the app is on another network than the transfer", async () => {
    const context = await setup();
    await expect(start(context, OTHER_CHAIN_ID)).rejects.toEqual(new WalletChangedError("network"));
  });

  it("ends when the wallet is disconnected and connected again while its provider is being looked up", async () => {
    const context = await setup();
    const connector = context.attempt.connector;
    const lookup = connector.getProvider.bind(connector);
    let reconnected = false;
    connector.getProvider = async () => {
      if (!reconnected) {
        reconnected = true;
        await disconnect(context.config, { connector });
        await connect(context.config, { connector });
      }
      return lookup();
    };
    const attempt = await start(context);
    await expect(attempt.wallet.request({ method: "eth_sendTransaction" })).rejects.toEqual(
      new WalletChangedError("connection"),
    );
    expect(context.wallet.prompts).toBe(0);
  });
});

describe("a request that makes the wallet sign or send", () => {
  it("reaches the wallet when nothing changed, and reports the prompt in the same turn", async () => {
    const context = await setup();
    const forwarded = vi.spyOn(context.wallet, "request");
    context.onPrompt.mockImplementation(() =>
      expect(forwarded).not.toHaveBeenCalledWith(
        expect.objectContaining({ method: "eth_sendTransaction" }),
      ),
    );
    await expect(sendTransaction(context)).resolves.toMatch(/^0x/);
    expect(context.onPrompt).toHaveBeenCalledTimes(1);
    expect(context.wallet.prompts).toBe(1);
  });

  it.each(CHANGES)("never reaches the wallet after %s", async (_name, change, expected) => {
    const context = await setup();
    await change(context);
    await expect(sendTransaction(context)).rejects.toEqual(expected);
    expect(context.wallet.prompts).toBe(0);
    expect(context.onPrompt).not.toHaveBeenCalled();
    expect(context.attempt.stopped).toEqual(expected);
  });

  it("stays stopped: a second request on a stopped attempt is refused although the wallet is back as reviewed", async () => {
    const context = await setup();
    context.wallet.chainId = OTHER_CHAIN_ID;
    await expect(sendTransaction(context)).rejects.toEqual(new WalletChangedError("network"));
    context.wallet.chainId = VIA_CHAIN_ID;
    await expect(sendTransaction(context)).rejects.toEqual(new WalletChangedError("network"));
    expect(context.wallet.prompts).toBe(0);
  });

  it("never reaches the wallet when Cancel lands while the wallet is still being read", async () => {
    const context = await setup();
    const sent = sendTransaction(context);
    queueMicrotask(() => context.cancel.abort());
    await expect(sent).rejects.toMatchObject({ name: "AbortError" });
    expect(context.wallet.prompts).toBe(0);
  });

  it("checks a method it does not know instead of passing it through", async () => {
    const context = await setup();
    context.wallet.select(context.accountB);
    await expect(
      context.attempt.wallet.request({ method: "wallet_futureSend" }),
    ).rejects.toBeInstanceOf(WalletChangedError);
    expect(context.wallet.requests).not.toContain("wallet_futureSend");
  });

  it("lets plain reads through without a prompt", async () => {
    const context = await setup();
    await expect(context.attempt.wallet.request({ method: "eth_chainId" })).resolves.toBe(
      ethers.toQuantity(VIA_CHAIN_ID),
    );
    expect(context.onPrompt).not.toHaveBeenCalled();
  });
});

describe("a Via Withdrawal: signature in the wallet, broadcast on the Via RPC", () => {
  const steps: string[] = [];
  const sent: string[] = [];
  beforeEach(() => void (steps.length = sent.length = 0));

  it("makes the hash known when the signed transaction leaves, also when the answer never comes", async () => {
    const context = await setup();
    const rpc = new FakeViaRpc();
    rpc.answerOnce = () => ({ statusCode: 500, headers: {} });
    await expect(withdraw(context, rpc)).rejects.toThrow();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^0x[0-9a-f]{64}$/);
  });

  const withdraw = (context: Context, rpc: FakeViaRpc) =>
    executeViaWithdrawal({
      attempt: context.attempt,
      chainId: VIA_CHAIN_ID,
      rpcUrl: "http://via-rpc.invalid",
      sats: 10_000n,
      recipient: RECIPIENT,
      report: (step) => steps.push(step),
      onSent: (hash) => sent.push(hash),
      send: rpc.send,
    });

  it("signs once and broadcasts once when nothing changes", async () => {
    const context = await setup();
    const rpc = new FakeViaRpc();
    const { txHash } = await withdraw(context, rpc);
    const sent = types.Transaction.from(rpc.accepted[0]);
    expect(txHash).toBe(sent.hash);
    expect(sent.type).toBe(113);
    expect(sent.from?.toLowerCase()).toBe(context.attempt.address.toLowerCase());
    expect(sent.value).toBe(10_000n * 10n ** 10n);
    expect([context.wallet.prompts, rpc.broadcasts]).toEqual([1, 1]);
    expect(steps).toEqual(["SigningTransfer", "Broadcasting"]);
  });

  it.each(CHANGES)("does not ask for a signature after %s", async (_name, change, expected) => {
    const context = await setup();
    const rpc = new FakeViaRpc();
    await change(context);
    await expect(withdraw(context, rpc)).rejects.toEqual(expected);
    expect([context.wallet.prompts, rpc.broadcasts]).toEqual([0, 0]);
  });

  it.each(CHANGES.filter(([name]) => name !== "the wallet stops answering"))(
    "does not broadcast the signed transaction when, while the prompt is open, %s",
    async (_name, change, expected) => {
      const context = await setup();
      const rpc = new FakeViaRpc();
      context.wallet.whilePromptOpen = async () => void (await change(context));
      await expect(withdraw(context, rpc)).rejects.toEqual(expected);
      expect([context.wallet.prompts, rpc.broadcasts]).toEqual([1, 0]);
    },
  );

  it.each([
    ["a refusal in the wallet is Cancel", 4001, true],
    ["a WalletConnect refusal is Cancel", 5000, true],
    ["a locked device is an error, asked once", -32603, false],
    ["a wallet that aborts by itself is an error", "AbortError", false],
  ])("%s", async (_name, code, cancelled) => {
    const context = await setup();
    const rpc = new FakeViaRpc();
    context.wallet.whilePromptOpen = () => {
      throw typeof code === "string"
        ? new DOMException("transport aborted", code)
        : Object.assign(new Error("wallet said no"), { code });
    };
    const error = await withdraw(context, rpc).catch((caught: unknown) => caught);
    expect(isCancelled(error)).toBe(cancelled);
    expect([context.wallet.prompts, rpc.broadcasts]).toEqual([1, 0]);
  });

  it("checks again before a retry: a 429, then an account switch, sends nothing more", async () => {
    const context = await setup();
    const rpc = new FakeViaRpc();
    rpc.answerOnce = () => {
      context.wallet.select(context.accountB);
      return { statusCode: 429, headers: { "retry-after": "1" } };
    };
    await expect(withdraw(context, rpc)).rejects.toEqual(new WalletChangedError("account"));
    expect([rpc.broadcasts, rpc.accepted.length]).toEqual([1, 0]);
  });

  it("does not follow a redirect, which would skip the check", async () => {
    const context = await setup();
    const rpc = new FakeViaRpc();
    rpc.answerOnce = () => ({ statusCode: 302, headers: { location: "http://elsewhere.invalid" } });
    await expect(withdraw(context, rpc)).rejects.toThrow();
    expect([rpc.broadcasts, rpc.accepted.length]).toEqual([1, 0]);
  });
});
