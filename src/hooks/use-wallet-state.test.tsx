/**
 * @vitest-environment jsdom
 */
import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { useWalletState } from "./use-wallet-state";

type Handler = (...args: unknown[]) => void;

// Fake provider counting live listeners.
// snapshot() returns handlers that emits begun before removal call, as Node's EventEmitter does.
function fakeEmitter(failOn?: string, failRemoveOn?: string) {
  const listeners = new Map<string, Set<Handler>>();
  return {
    on: vi.fn((event: string, handler: Handler) => {
      if (event === failOn) throw new Error(`cannot subscribe to ${event}`);
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    }),
    removeListener: vi.fn((event: string, handler: Handler) => {
      if (event === failRemoveOn) throw new Error(`cannot unsubscribe from ${event}`);
      listeners.get(event)?.delete(handler);
    }),
    emit(event: string, ...args: unknown[]) {
      for (const handler of [...(listeners.get(event) ?? [])]) handler(...args);
    },
    snapshot: (event: string) => [...(listeners.get(event) ?? [])],
    count: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

const store = {
  isMetamaskConnected: true,
  checkXverseConnection: vi.fn(async () => {}),
  checkMetamaskNetwork: vi.fn(async () => {}),
  checkL1Network: vi.fn(async () => {}),
  setViaAddress: vi.fn(),
  setIsMetamaskConnected: vi.fn(),
  disconnectMetamask: vi.fn(),
  resetXverse: vi.fn(),
};
vi.mock("@/store/wallet-store", () => ({ useWalletStore: () => store }));

const evm = vi.hoisted(() => ({ getPreferredWeb3ProviderAsync: vi.fn() }));
vi.mock("@/utils/ethereum-provider", () => evm);

// sats-connect's addListener registers on injected Bitcoin provider and returns its release callback.
let btc = fakeEmitter();
const satsConnect = vi.hoisted(() => ({ addListener: vi.fn() }));
vi.mock("sats-connect", () => satsConnect);

function Consumer() {
  useWalletState();
  return null;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return { promise, resolve };
}

const asWallet = (provider: ReturnType<typeof fakeEmitter>) => ({ provider, name: "Fake", rdns: "test.fake" });

beforeEach(() => {
  vi.clearAllMocks();
  btc = fakeEmitter();
  satsConnect.addListener.mockImplementation(({ eventName, cb }: { eventName: string; cb: Handler }) => {
    btc.on(eventName, cb);
    return () => btc.removeListener(eventName, cb);
  });
});

describe("useWalletState listeners", () => {
  it("releases every listener when setup finished before teardown", async () => {
    const eth = fakeEmitter();
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue(asWallet(eth));

    const { unmount } = render(<Consumer />);
    await waitFor(() => expect(eth.count()).toBe(2));
    await waitFor(() => expect(btc.count()).toBe(2));

    unmount();
    expect(eth.count()).toBe(0);
    expect(btc.count()).toBe(0);
  });

  it("leaves no listener when setup completes after teardown", async () => {
    const eth = fakeEmitter();
    const lookup = deferred<ReturnType<typeof asWallet>>();
    evm.getPreferredWeb3ProviderAsync.mockReturnValue(lookup.promise);

    const { unmount } = render(<Consumer />);
    unmount();
    await act(async () => lookup.resolve(asWallet(eth)));

    expect(eth.count()).toBe(0);
    expect(btc.count()).toBe(0);
  });

  // Remounts between providers. Live switch under one mounted consumer is not covered here.
  it("drops a late callback from provider A after its consumer unmounts and a new one binds B", async () => {
    const a = fakeEmitter();
    const b = fakeEmitter();
    evm.getPreferredWeb3ProviderAsync.mockResolvedValueOnce(asWallet(a)).mockResolvedValueOnce(asWallet(b));

    const first = render(<Consumer />);
    await waitFor(() => expect(a.count()).toBe(2));
    const [lateFromA] = a.snapshot("accountsChanged");
    first.unmount();

    render(<Consumer />);
    await waitFor(() => expect(b.count()).toBe(2));

    lateFromA(["0xaaaa000000000000000000000000000000000000"]);
    expect(store.setViaAddress).not.toHaveBeenCalled();

    b.emit("accountsChanged", ["0xbbbb000000000000000000000000000000000000"]);
    expect(store.setViaAddress).toHaveBeenCalledExactlyOnceWith("0xbbbb000000000000000000000000000000000000");
  });

  it("releases the first EIP-1193 listener when the second registration fails", async () => {
    const eth = fakeEmitter("chainChanged");
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue(asWallet(eth));
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<Consumer />);
    await waitFor(() => expect(eth.on).toHaveBeenCalledTimes(2));
    expect(eth.count()).toBe(0);
  });

  it("releases the first sats-connect listener when the second registration fails", async () => {
    btc = fakeEmitter("disconnect");
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue(null);
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<Consumer />);
    await waitFor(() => expect(satsConnect.addListener).toHaveBeenCalledTimes(2));
    expect(btc.count()).toBe(0);
  });

  it("releases every other listener when the first release throws", async () => {
    const eth = fakeEmitter(undefined, "accountsChanged");
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue(asWallet(eth));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { unmount } = render(<Consumer />);
    await waitFor(() => expect(eth.count()).toBe(2));
    await waitFor(() => expect(btc.count()).toBe(2));

    expect(() => unmount()).not.toThrow();
    expect(eth.snapshot("chainChanged")).toHaveLength(0);
    expect(btc.count()).toBe(0);
  });

  it("registers nothing on a provider that cannot remove listeners", async () => {
    const eth = { ...fakeEmitter(), removeListener: undefined };
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue({ provider: eth, name: "Fake", rdns: "test.fake" });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    render(<Consumer />);
    await waitFor(() => expect(evm.getPreferredWeb3ProviderAsync).toHaveBeenCalled());
    await act(async () => {});
    expect(eth.on).not.toHaveBeenCalled();
  });

  it("delivers each event once to one consumer under Strict Mode", async () => {
    const eth = fakeEmitter();
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue(asWallet(eth));

    const { unmount } = render(
      <StrictMode>
        <Consumer />
      </StrictMode>,
    );
    await waitFor(() => expect(evm.getPreferredWeb3ProviderAsync).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(eth.count()).toBe(2);
    expect(btc.count()).toBe(2);

    eth.emit("accountsChanged", ["0xcccc000000000000000000000000000000000000"]);
    btc.emit("disconnect");
    expect(store.setViaAddress).toHaveBeenCalledTimes(1);
    expect(store.resetXverse).toHaveBeenCalledTimes(1);

    unmount();
    expect(eth.count()).toBe(0);
    expect(btc.count()).toBe(0);
  });

  it("returns to baseline after mount, unmount and remount", async () => {
    const eth = fakeEmitter();
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue(asWallet(eth));

    const first = render(<Consumer />);
    first.unmount();
    const second = render(<Consumer />);
    await waitFor(() => expect(eth.count()).toBe(2));
    await waitFor(() => expect(btc.count()).toBe(2));

    second.unmount();
    expect(eth.count()).toBe(0);
    expect(btc.count()).toBe(0);
  });
});
