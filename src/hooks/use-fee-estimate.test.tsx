// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { custom } from "viem";
import { createConfig, WagmiProvider } from "wagmi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViaTestnet } from "@/lib/networks";
import { useFeeEstimate } from "./use-fee-estimate";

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

/** Via node: gas price in wei, or a failure. */
const via: { gasPrice: bigint; fails: boolean; reads: number; hold?: Promise<void> } = {
  gasPrice: 120_000_000n,
  fails: false,
  reads: 0,
};
const node = custom({
  request: async ({ method }: { method: string }) => {
    if (method === "eth_chainId") return `0x${ViaTestnet.id.toString(16)}`;
    if (method !== "eth_gasPrice") throw new Error(`unexpected ${method}`);
    via.reads += 1;
    await via.hold;
    if (via.fails) throw new Error("node down");
    return `0x${via.gasPrice.toString(16)}`;
  },
});
const config = createConfig({
  chains: [ViaTestnet],
  transports: { [ViaTestnet.id]: node },
  connectors: [],
  storage: null,
});

let root: Root | undefined;
let fee: ReturnType<typeof useFeeEstimate>;
let queries: QueryClient;
function Probe({
  mode,
  sats,
  onRender,
}: {
  mode: "deposit" | "withdraw";
  sats: bigint | undefined;
  onRender: (current: ReturnType<typeof useFeeEstimate>) => void;
}) {
  onRender(useFeeEstimate(mode, sats));
  return null;
}
const show = (mode: "deposit" | "withdraw", sats: bigint | undefined) =>
  act(async () =>
    root?.render(
      <WagmiProvider config={config}>
        <QueryClientProvider client={queries}>
          <Probe mode={mode} sats={sats} onRender={(current) => (fee = current)} />
        </QueryClientProvider>
      </WagmiProvider>,
    ),
  );
// Each poll lets React apply what timers and fetches changed meanwhile, such as a settled amount.
const shows = (expectation: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => {});
      expectation();
    },
    { timeout: 3000 },
  );

beforeEach(() => {
  Object.assign(via, { gasPrice: 120_000_000n, fails: false, reads: 0, hold: undefined });
  get.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("Deposit fee", () => {
  it("is read once while the amount is edited: it does not depend on the amount", async () => {
    await show("deposit", 100_000n);
    await shows(() => expect(fee).toMatchObject({ status: "ready", sats: 3600n }));
    await show("deposit", 200_000n);
    await show("deposit", 300_000n);
    expect(fee).toMatchObject({ status: "ready", sats: 3600n });
    expect(via.reads).toBe(1);
  });

  it("shows a fee of 0 that the network returns as 0", async () => {
    via.gasPrice = 0n;
    await show("deposit", 100_000n);
    await shows(() => expect(fee).toMatchObject({ status: "ready", sats: 0n }));
  });

  it("is an error, not a quote, when the gas price gives more sats than a count holds", async () => {
    via.gasPrice = 10n ** 30n;
    await show("deposit", 100_000n);
    await shows(() => expect(fee.status).toBe("error"));
  });

  it("is not ready while it is read again: submit waits for the answer", async () => {
    await show("deposit", 100_000n);
    await shows(() => expect(fee.status).toBe("ready"));
    let answer!: () => void;
    via.hold = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => fee.retry());
    await shows(() => expect(fee.status).toBe("loading"));
    await act(async () => answer());
    await shows(() => expect(fee.status).toBe("ready"));
  });

  it("is never guessed when the node cannot be read", async () => {
    via.fails = true;
    await show("deposit", 100_000n);
    await shows(() =>
      expect(fee).toEqual({ status: "error", stale: undefined, retry: expect.any(Function) }),
    );
  });

  it("keeps the last fee only as stale when a refresh fails", async () => {
    await show("deposit", 100_000n);
    await shows(() => expect(fee.status).toBe("ready"));
    via.fails = true;
    await act(async () => fee.retry());
    await shows(() => expect(fee).toMatchObject({ status: "error", stale: 3600n }));
  });
});

describe("Withdrawal fee", () => {
  it("is read for the settled amount, and an unreadable answer is an error", async () => {
    get.mockResolvedValueOnce({ data: { success: true, data: 1200 } });
    await show("withdraw", 50_000n);
    await shows(() => expect(fee).toMatchObject({ status: "ready", sats: 1200n }));
    expect(get).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ params: { amount: 50_000 } }),
    );
    get.mockResolvedValueOnce({ data: { success: true, data: -1 } });
    await show("withdraw", 60_000n);
    await shows(() => expect(fee.status).toBe("error"));
  });
});
