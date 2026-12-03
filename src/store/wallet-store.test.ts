import { beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_CONFIG, VIA_NETWORK_CONFIG } from "@/services/config";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { useWalletStore } from "./wallet-store";

const satsConnect = vi.hoisted(() => ({
  request: vi.fn(),
  AddressPurpose: { Payment: "payment" },
}));
vi.mock("sats-connect", () => satsConnect);

const evm = vi.hoisted(() => ({ getPreferredWeb3ProviderAsync: vi.fn() }));
vi.mock("@/utils/ethereum-provider", () => evm);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return { promise, resolve };
}

const viaChainId = VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork].chainId;
const l1ChainId = `0x${GetCurrentRoute("deposit", "ethereum").fromNetwork.chainId!.toString(16)}`;
const evmChecks = [
  ["Via network flag", "checkMetamaskNetwork", "isCorrectViaNetwork", viaChainId],
  ["L1 network flag", "checkL1Network", "isCorrectL1Network", l1ChainId],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  useWalletStore.setState({
    bitcoinAddress: null,
    bitcoinPublicKey: null,
    isXverseConnected: false,
    isCorrectBitcoinNetwork: false,
    viaAddress: "0xaaaa000000000000000000000000000000000000",
    isMetamaskConnected: true,
    isCorrectViaNetwork: false,
    isCorrectL1Network: false,
  });
});

describe("wallet checks that finish after a disconnect", () => {
  it("do not reconnect Xverse when getAddresses answers late", async () => {
    const addresses = deferred<unknown>();
    satsConnect.request.mockImplementation((method: string) =>
      method === "wallet_getNetwork"
        ? Promise.resolve({ status: "success", result: { bitcoin: { name: BRIDGE_CONFIG.defaultNetwork } } })
        : addresses.promise,
    );

    const check = useWalletStore.getState().checkXverseConnection();
    await vi.waitFor(() => expect(satsConnect.request).toHaveBeenCalledWith("getAddresses", expect.anything()));
    useWalletStore.getState().resetXverse();
    addresses.resolve({
      status: "success",
      result: { addresses: [{ purpose: "payment", address: "tb1qlate", publicKey: "02late" }] },
    });
    await check;

    const state = useWalletStore.getState();
    expect(state.isXverseConnected).toBe(false);
    expect(state.bitcoinAddress).toBeNull();
    expect(state.isCorrectBitcoinNetwork).toBe(false);
  });

  it.each(evmChecks)("do not publish the old EVM wallet's %s", async (_flag, check, flag, correctChainId) => {
    const chainId = deferred<string>();
    const provider = { request: vi.fn(() => chainId.promise) };
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue({ provider, name: "Fake", rdns: "test.fake" });

    const running = useWalletStore.getState()[check]();
    await vi.waitFor(() => expect(provider.request).toHaveBeenCalled());
    useWalletStore.getState().disconnectMetamask();
    chainId.resolve(correctChainId);
    await running;

    expect(useWalletStore.getState()[flag]).toBe(false);
  });

  it.each(evmChecks)("still publish %s when no disconnect interrupted", async (_flag, check, flag, correctChainId) => {
    const provider = { request: vi.fn(async () => correctChainId) };
    evm.getPreferredWeb3ProviderAsync.mockResolvedValue({ provider, name: "Fake", rdns: "test.fake" });

    await useWalletStore.getState()[check]();

    expect(useWalletStore.getState()[flag]).toBe(true);
  });
});
