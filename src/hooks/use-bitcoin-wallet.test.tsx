// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBitcoinWallet, useBitcoinWalletEvents } from "./use-bitcoin-wallet";

vi.mock("@/services/config", () => ({ BRIDGE_CONFIG: { defaultNetwork: "testnet4" } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ACCESS_DENIED = -32002;
const account = (address: string, network = "Testnet4") => ({
  id: "1",
  walletType: "software",
  addresses: [
    {
      address,
      publicKey: "02ab",
      purpose: "payment",
      addressType: "p2wpkh",
      walletType: "software",
    },
  ],
  network: { bitcoin: { name: network }, stacks: { name: "testnet" }, spark: { name: "regtest" } },
});

/** Xverse as page sees it: JSON-RPC answers, and listeners that hand back release function. */
class FakeXverse {
  listeners = new Map<string, () => void>();
  released: string[] = [];
  getAccount: () => Promise<unknown> = async () => this.error(ACCESS_DENIED);
  failListener?: string;
  calls: string[] = [];

  ok = (result: unknown) => ({ jsonrpc: "2.0", id: "1", result });
  error = (code: number) => ({ jsonrpc: "2.0", id: "1", error: { code, message: "refused" } });
  request = async (method: string) => {
    this.calls.push(method);
    if (method === "getInfo")
      return this.ok({ version: "1.9.0", platform: "web", methods: [], supports: [] });
    if (method === "wallet_getAccount") return this.getAccount();
    if (method === "wallet_disconnect") return this.error(-32603);
    return this.ok(null);
  };
  addListener = ({ eventName, cb }: { eventName: string; cb: () => void }) => {
    if (eventName === this.failListener) throw new Error("listener refused");
    this.listeners.set(eventName, cb);
    return () => this.released.push(eventName);
  };
  emit = (eventName: string) => act(() => this.listeners.get(eventName)?.());
}

/** Waits inside React's act until hook shows what is expected: no fixed pause is assumed to be enough. */
const shows = (expectation: () => void) => act(async () => void (await vi.waitFor(expectation)));

let root: Root | undefined;
let wallet: ReturnType<typeof useBitcoinWallet>;

function Probe({ onRender }: { onRender: (wallet: ReturnType<typeof useBitcoinWallet>) => void }) {
  useBitcoinWalletEvents();
  onRender(useBitcoinWallet());
  return null;
}

async function mount() {
  const queryClient = new QueryClient();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root?.render(
      <QueryClientProvider client={queryClient}>
        <Probe onRender={(current) => (wallet = current)} />
      </QueryClientProvider>,
    ),
  );
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

function install() {
  const xverse = new FakeXverse();
  Object.assign(window, { XverseProviders: { BitcoinProvider: xverse } });
  return xverse;
}

beforeEach(() => {
  Reflect.deleteProperty(window, "XverseProviders");
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("useBitcoinWallet", () => {
  it("reports no account, and asks nothing, when Xverse is not installed", async () => {
    await mount();
    await settle();
    await shows(() => expect(wallet.account).toBeNull());
  });

  it("reports no account when the site has no access, without prompting", async () => {
    const xverse = install();
    await mount();
    await settle();
    await shows(() => expect(wallet.account).toBeNull());
    expect(xverse.calls).not.toContain("wallet_connect");
  });

  it("reads address and network together", async () => {
    install().getAccount = async function (this: FakeXverse) {
      return this.ok(account("tb1qfirst"));
    };
    await mount();
    await settle();
    await shows(() =>
      expect(wallet.account).toEqual({
        address: "tb1qfirst",
        publicKey: "02ab",
        network: "Testnet4",
      }),
    );
    await shows(() => expect(wallet.isCorrectNetwork).toBe(true));
  });

  it("flags a wallet on another network", async () => {
    const xverse = install();
    xverse.getAccount = async () => xverse.ok(account("bc1qmain", "Mainnet"));
    await mount();
    await settle();
    await shows(() => expect(wallet.isCorrectNetwork).toBe(false));
  });

  it.each(["accountChange", "networkChange", "disconnect"])(
    "reads again after %s",
    async (eventName) => {
      const xverse = install();
      xverse.getAccount = async () => xverse.ok(account("tb1qfirst"));
      await mount();
      await settle();
      xverse.getAccount = async () => xverse.ok(account("tb1qsecond"));
      await xverse.emit(eventName);
      await settle();
      await shows(() => expect(wallet.account?.address).toBe("tb1qsecond"));
    },
  );

  it("never shows an answer that was already on its way when the wallet changed", async () => {
    const xverse = install();
    let answerFirstRead!: (value: unknown) => void;
    xverse.getAccount = () => new Promise((resolve) => (answerFirstRead = resolve));
    await mount();
    await settle();
    xverse.getAccount = async () => xverse.ok(account("tb1qsecond"));
    await xverse.emit("accountChange");
    await settle();
    await act(async () => answerFirstRead(xverse.ok(account("tb1qfirst"))));
    await settle();
    await shows(() => expect(wallet.account?.address).toBe("tb1qsecond"));
  });

  it("reads again after a disconnect the wallet answered with an error", async () => {
    const xverse = install();
    xverse.getAccount = async () => xverse.ok(account("tb1qfirst"));
    await mount();
    await settle();
    xverse.getAccount = async () => xverse.error(ACCESS_DENIED);
    await act(async () => void (await wallet.disconnect.mutateAsync().catch(() => undefined)));
    await settle();
    await shows(() => expect(wallet.account).toBeNull());
  });

  it("releases every listener on unmount", async () => {
    const xverse = install();
    await mount();
    act(() => root?.unmount());
    expect(xverse.released.sort()).toEqual(["accountChange", "disconnect", "networkChange"]);
  });

  it("keeps the other listeners, and releases them, when one cannot be bound", async () => {
    const xverse = install();
    xverse.failListener = "networkChange";
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await mount();
    act(() => root?.unmount());
    expect(xverse.released.sort()).toEqual(["accountChange", "disconnect"]);
  });
});
