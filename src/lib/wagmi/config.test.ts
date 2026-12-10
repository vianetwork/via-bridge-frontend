// @vitest-environment jsdom
import { walletConnect } from "wagmi/connectors";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // Services read build's settings when they load.
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
    NEXT_PUBLIC_SEPOLIA_RPC_URL: "",
  });
});
// Stands in for WalletConnect's connector, whose setup loads its modal and calls WalletConnect hosts.
vi.mock("wagmi/connectors", () => ({
  walletConnect: vi.fn(() => () => ({
    id: "walletConnect",
    name: "WalletConnect",
    type: "walletConnect",
  })),
}));

/** wagmi config as page load in this browser creates it. */
async function startup() {
  vi.resetModules();
  return (await import("./config")).wagmiConfig;
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(walletConnect).mockClear();
});

describe("WalletConnect at startup", () => {
  it("is not created on a first visit", async () => {
    expect((await startup()).connectors).toEqual([]);
    expect(walletConnect).not.toHaveBeenCalled();
  });

  it("is not created after another wallet was used", async () => {
    localStorage.setItem("wagmi.recentConnectorId", JSON.stringify("io.metamask"));
    expect((await startup()).connectors).toEqual([]);
  });

  it("is created when this browser connected with WalletConnect before, so reconnect restores its session", async () => {
    // Written by wagmi's connect.
    localStorage.setItem("wagmi.recentConnectorId", JSON.stringify("walletConnect"));
    expect((await startup()).connectors.map((connector) => connector.type)).toEqual([
      "walletConnect",
    ]);
    expect(walletConnect).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "test", customStoragePrefix: "via" }),
    );
  });
});

describe("Sepolia reads", () => {
  it("go to Tenderly's gateway, which answers the claim-event search, and to viem's default node when Tenderly fails", async () => {
    const called: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        called.push(new URL(url).host);
        if (called.length === 1) return new Response("unavailable", { status: 503 });
        const { id } = JSON.parse(init.body as string);
        return Response.json({ jsonrpc: "2.0", id, result: "0x10" });
      }),
    );
    const config = await startup();
    const { getBlockNumber } = await import("wagmi/actions");
    const { sepolia } = await import("viem/chains");
    expect(await getBlockNumber(config, { chainId: sepolia.id })).toBe(16n);
    expect(called).toEqual([
      "sepolia.gateway.tenderly.co",
      new URL(sepolia.rpcUrls.default.http[0]).host,
    ]);
    vi.unstubAllGlobals();
  });
});
