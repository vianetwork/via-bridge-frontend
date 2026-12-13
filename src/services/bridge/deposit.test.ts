// @vitest-environment jsdom
import { BitcoinNetworkType } from "sats-connect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WalletChangedError } from "@/lib/wallet/send-attempt";
import { readBitcoinAccount } from "@/services/bitcoin/xverse";
import { executeBitcoinDeposit } from "./deposit";

const { broadcast, getUTXOs } = vi.hoisted(() => ({ broadcast: vi.fn(), getUTXOs: vi.fn() }));
vi.mock("@/services/config", () => ({
  BRIDGE_CONFIG: { defaultNetwork: "testnet4" },
  NETWORK: { bitcoin: { bridgeAddress: "tb1qbridge" } },
}));
vi.mock("@/services/bitcoin/utxo", () => ({ getUTXOs }));
vi.mock("@/services/bitcoin/esplora", () => ({
  fetchDepositFeeRate: async () => 1n,
  broadcastTransaction: broadcast,
}));
vi.mock("@/services/bitcoin/transaction", () => ({
  buildDepositTransaction: () => ({ tx: {}, psbtBase64: "cHNidP8=", inputCount: 1, fee: 1n }),
  finalizeSignedDeposit: () => ({ rawTx: "00", txId: TXID }),
}));

const TXID = "ab".repeat(32);
const ACCOUNT = {
  address: "tb1qreviewed",
  publicKey: "02ab",
  network: BitcoinNetworkType.Testnet4,
};
const answer = (address: string) => ({
  jsonrpc: "2.0",
  id: "1",
  result: {
    addresses: [{ address, publicKey: "02ab", purpose: "payment" }],
    network: { bitcoin: { name: "Testnet4" } },
  },
});

/** Xverse as page sees it: account reads in order, signing prompt, and its events. */
class FakeXverse {
  reads: (() => Promise<unknown>)[] = [];
  listeners = new Map<string, () => void>();
  onPrompt = () => {};
  prompted = false;
  request = async (method: string) => {
    if (method === "getInfo")
      return { jsonrpc: "2.0", id: "1", result: { version: "1.9.0", methods: [], supports: [] } };
    if (method === "wallet_getAccount")
      return (this.reads.shift() ?? (async () => answer(ACCOUNT.address)))();
    if (method === "signPsbt") {
      this.prompted = true;
      this.onPrompt();
      return { jsonrpc: "2.0", id: "1", result: { psbt: "cHNidP8=" } };
    }
    throw new Error(`unexpected ${method}`);
  };
  addListener = ({ eventName, cb }: { eventName: string; cb: () => void }) => {
    this.listeners.set(eventName, cb);
    return () => this.listeners.delete(eventName);
  };
}

let xverse: FakeXverse;
const onSent = vi.fn();
const report = vi.fn();
const deposit = (signal = new AbortController().signal) =>
  executeBitcoinDeposit({
    account: ACCOUNT,
    recipient: `0x${"11".repeat(20)}`,
    sats: 10_000n,
    signal,
    report,
    onSent,
  });

beforeEach(() => {
  xverse = new FakeXverse();
  Object.assign(window, { XverseProviders: { BitcoinProvider: xverse } });
  broadcast.mockReset();
  getUTXOs.mockReset().mockResolvedValue([]);
  onSent.mockReset();
  report.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("executeBitcoinDeposit", () => {
  it("broadcasts what was signed when the wallet stayed the same", async () => {
    await expect(deposit()).resolves.toEqual({ txHash: TXID });
    expect(report).toHaveBeenCalledWith(
      "SigningTransfer",
      expect.stringContaining("Bitcoin miner fee: 1 sat"),
    );
    expect(onSent).toHaveBeenCalledWith(TXID);
    expect(broadcast).toHaveBeenCalledOnce();
    expect(xverse.listeners.size).toBe(0);
  });

  it("broadcasts nothing when Xverse reported an account switch during the prompt, even if it switched back", async () => {
    xverse.onPrompt = () => xverse.listeners.get("accountChange")?.();
    await expect(deposit()).rejects.toEqual(new WalletChangedError("account"));
    expect(broadcast).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });

  it("prompts for nothing when Xverse reported a switch while the coins were read, even if it switched back", async () => {
    getUTXOs.mockImplementation(async () => (xverse.listeners.get("networkChange")?.(), []));
    await expect(deposit()).rejects.toEqual(new WalletChangedError("network"));
    expect(xverse.prompted).toBe(false);
  });

  it("broadcasts nothing when Xverse is on another account after signing, without having said so", async () => {
    xverse.reads = [async () => answer(ACCOUNT.address), async () => answer("tb1qother")];
    await expect(deposit()).rejects.toEqual(new WalletChangedError("account"));
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("broadcasts nothing when Xverse does not answer the read after signing within the limit", async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => limit.signal);
    xverse.reads = [
      async () => answer(ACCOUNT.address),
      () => new Promise(() => limit.abort(new DOMException("timed out", "TimeoutError"))),
    ];
    await expect(deposit()).rejects.toThrow("Xverse did not answer");
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("ends with Cancel while Xverse does not answer the read before the prompt", async () => {
    const cancel = new AbortController();
    xverse.reads = [() => new Promise(() => cancel.abort())];
    await expect(deposit(cancel.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(xverse.prompted).toBe(false);
  });
});

describe("readBitcoinAccount", () => {
  it("lets go of the caller's signal once the limit passes, also when Xverse never answers", async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => limit.signal);
    xverse.reads = [
      () => new Promise(() => limit.abort(new DOMException("timed out", "TimeoutError"))),
    ];
    const caller = new AbortController();
    const removed = vi.spyOn(caller.signal, "removeEventListener");
    await expect(readBitcoinAccount(caller.signal)).rejects.toThrow("Xverse did not answer");
    expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("ends with Cancel when already cancelled, also without Xverse installed", async () => {
    Reflect.deleteProperty(window, "XverseProviders");
    const cancel = new AbortController();
    cancel.abort();
    await expect(readBitcoinAccount(cancel.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
