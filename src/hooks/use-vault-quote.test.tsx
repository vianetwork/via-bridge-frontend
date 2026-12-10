// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  custom,
  decodeFunctionData,
  encodeFunctionResult,
  erc4626Abi,
  formatUnits,
  multicall3Abi,
  type Hex,
} from "viem";
import { createConfig, WagmiProvider } from "wagmi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EthereumSepolia } from "@/lib/networks";
import { depositRefusal, formatDown, useVaultQuote } from "./use-vault-quote";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const VAULT = `0x${"15".repeat(20)}` as const;
const USDC = 6;
/** Vault as chain answers it: USDC per share as `num / den`, shares with `shareDecimals`. */
const vault = { num: 105n, den: 100n, shareDecimals: 18, fails: false, tvlFails: false };

function answer(data: Hex): Hex {
  if (vault.fails) throw new Error("execution reverted");
  const { functionName, args } = decodeFunctionData({ abi: erc4626Abi, data });
  if (vault.tvlFails && functionName === "totalAssets") throw new Error("execution reverted");
  const scale = 10n ** BigInt(vault.shareDecimals - USDC);
  const value = {
    decimals: () => vault.shareDecimals,
    totalAssets: () => 1_000_000_000_000n,
    previewDeposit: () => ((args![0] as bigint) * scale * vault.den) / vault.num,
    convertToAssets: () => ((args![0] as bigint) * vault.num) / (vault.den * scale),
  }[functionName as "decimals"]();
  return encodeFunctionResult({
    abi: erc4626Abi,
    functionName: functionName as "decimals",
    result: value as never,
  });
}

const node = custom({
  request: async ({ method, params }: { method: string; params?: [{ to: string; data: Hex }] }) => {
    if (method === "eth_chainId") return `0x${EthereumSepolia.id.toString(16)}`;
    if (method !== "eth_call") throw new Error(`unexpected ${method}`);
    const { to, data } = params![0];
    if (to.toLowerCase() === VAULT) return answer(data);
    const { args } = decodeFunctionData({ abi: multicall3Abi, data });
    const calls = args[0] as readonly { callData: Hex }[];
    const results = calls.map(({ callData }) => {
      try {
        return { success: true, returnData: answer(callData) };
      } catch {
        return { success: false, returnData: "0x" as Hex };
      }
    });
    return encodeFunctionResult({
      abi: multicall3Abi,
      functionName: "aggregate3",
      result: results,
    });
  },
});
const config = createConfig({
  chains: [EthereumSepolia],
  transports: { [EthereumSepolia.id]: node },
  connectors: [],
  storage: null,
});

let root: Root | undefined;
let quote: ReturnType<typeof useVaultQuote>;
type Props = Parameters<typeof useVaultQuote>[0];
function Probe(props: Props & { onRender: (current: ReturnType<typeof useVaultQuote>) => void }) {
  props.onRender(useVaultQuote(props));
  return null;
}
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
let queries = client();
const show = (props: Props) =>
  act(async () =>
    root?.render(
      <WagmiProvider config={config}>
        <QueryClientProvider client={queries}>
          <Probe {...props} onRender={(current) => (quote = current)} />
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
  Object.assign(vault, { num: 105n, den: 100n, shareDecimals: 18, fails: false, tvlFails: false });
  queries = client();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

describe("Vault estimate", () => {
  it.each([
    ["1.05", 105n, "95.238095238095238095", "0.9523"],
    ["0.95", 95n, "105.263157894736842105", "1.0526"],
  ])(
    "gives the shares previewDeposit reads at a rate of %s, with 18-decimal shares for 6-decimal USDC",
    async (_rate, num, shares, perUsdc) => {
      vault.num = num;
      await show({ deposit: true, vault: VAULT, assetDecimals: USDC, units: 100_000_000n });
      await shows(() =>
        expect([quote.estimate.status, quote.rate.status]).toEqual(["ready", "ready"]),
      );
      if (quote.estimate.status !== "ready" || quote.rate.status !== "ready")
        throw new Error("not ready");
      expect(formatUnits(quote.estimate.value, quote.receiveDecimals!)).toBe(shares);
      expect(formatDown(quote.rate.value, quote.receiveDecimals!, 4)).toBe(perUsdc);
    },
  );

  it.each([
    ["1.05", 105n, "105", "1.05"],
    ["0.95", 95n, "95", "0.95"],
  ])(
    "gives the USDC convertToAssets reads at a rate of %s, each direction read on its own",
    async (_rate, num, usdc, perShare) => {
      vault.num = num;
      await show({ deposit: false, vault: VAULT, assetDecimals: USDC, units: 100n * 10n ** 18n });
      await shows(() =>
        expect([quote.estimate.status, quote.rate.status]).toEqual(["ready", "ready"]),
      );
      if (quote.estimate.status !== "ready" || quote.rate.status !== "ready")
        throw new Error("not ready");
      expect(formatUnits(quote.estimate.value, USDC)).toBe(usdc);
      expect(formatDown(quote.rate.value, USDC, 4)).toBe(perShare);
    },
  );

  it("shows no figure from an earlier amount while a new one is typed", async () => {
    await show({ deposit: true, vault: VAULT, assetDecimals: USDC, units: 100_000_000n });
    await shows(() => expect(quote.estimate.status).toBe("ready"));
    await show({ deposit: true, vault: VAULT, assetDecimals: USDC, units: 200_000_000n });
    expect(quote.estimate.status).toBe("loading");
  });

  it("stays readable when only the TVL cannot be read", async () => {
    vault.tvlFails = true;
    await show({ deposit: true, vault: VAULT, assetDecimals: USDC, units: 100_000_000n });
    await shows(() =>
      expect([quote.estimate.status, quote.tvl.status]).toEqual(["ready", "error"]),
    );
  });

  it("is unavailable, never 0, when the vault cannot be read, and the TVL says so too", async () => {
    vault.fails = true;
    await show({ deposit: false, vault: VAULT, assetDecimals: USDC, units: 10n ** 18n });
    await shows(() => expect(quote.estimate.status).toBe("error"));
    expect(quote.tvl.status).toBe("error");
  });
});

describe("a yield Deposit", () => {
  it("is refused when the vault would give 0 shares, or its estimate could not be read", () => {
    expect(depositRefusal({ status: "ready", value: 0n })).toBe(
      "Amount is too small to receive any shares",
    );
    expect(depositRefusal({ status: "error" })).toBe("Could not read the vault estimate");
    expect(depositRefusal({ status: "loading" })).toBe("Reading the vault estimate…");
    expect(depositRefusal({ status: "ready", value: 1n })).toBe("");
  });
});
