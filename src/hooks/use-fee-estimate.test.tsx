/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { parseTokenAmount } from "@/utils/token-amount";
import { useFeeEstimate } from "./use-fee-estimate";

const { fetchFeeEstimation, fetchDepositFeeEstimation } = vi.hoisted(() => ({
  fetchFeeEstimation: vi.fn(),
  fetchDepositFeeEstimation: vi.fn(),
}));
vi.mock("@/services/api", () => ({ fetchFeeEstimation, fetchDepositFeeEstimation }));

type Deferred = { promise: Promise<number>; resolve: (fee: number) => void; reject: (error: Error) => void };
const defer = (): Deferred => {
  const deferred = {} as Deferred;
  deferred.promise = new Promise<number>((resolve, reject) => Object.assign(deferred, { resolve, reject }));
  return deferred;
};

const deposit = GetCurrentRoute("deposit");
const withdraw = GetCurrentRoute("withdraw");
const DEBOUNCE_MS = 600;

// Each withdrawal estimate settles when test decides, keyed by requested sats
let withdrawEstimates: Record<number, Deferred[]>;
const pendingWithdrawEstimate = (sats: number) => withdrawEstimates[sats].at(-1)!;
const advance = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

// Same validated amount bridge-form passes: null for invalid draft
const validSats = (amount: string) => {
  const { baseUnits, error } = parseTokenAmount(amount, 8);
  return error ? null : baseUnits ?? null;
};

// Library defaults on purpose: hook's options are under test
const renderFee = (initial: { route: typeof deposit; amount: string }) => {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ route, amount }) => useFeeEstimate(route, validSats(amount)), { initialProps: initial, wrapper });
};

beforeEach(() => {
  vi.useFakeTimers();
  withdrawEstimates = {};
  fetchFeeEstimation.mockReset().mockImplementation((sats: number) => {
    const deferred = defer();
    (withdrawEstimates[sats] ??= []).push(deferred);
    return deferred.promise;
  });
  fetchDepositFeeEstimation.mockReset();
});
afterEach(() => {
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

describe("withdrawal fee estimate", () => {
  it("shows the newest answer when an older request completes after it", async () => {
    const { result, rerender } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    rerender({ route: withdraw, amount: "0.002" });
    await advance(DEBOUNCE_MS);

    pendingWithdrawEstimate(200_000).resolve(20);
    await advance();
    pendingWithdrawEstimate(100_000).resolve(10);
    await advance();

    expect(result.current).toBe(20);
  });

  it("hides an answer that arrives while the new amount is still debouncing", async () => {
    const { result, rerender } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    rerender({ route: withdraw, amount: "0.002" });

    pendingWithdrawEstimate(100_000).resolve(10);
    await advance(DEBOUNCE_MS / 2);

    expect(result.current).toBeUndefined();
    expect(fetchFeeEstimation).toHaveBeenCalledTimes(1);
  });

  it("hides the old amount's fee as soon as the amount changes", async () => {
    const { result, rerender } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    pendingWithdrawEstimate(100_000).resolve(10);
    await advance();
    expect(result.current).toBe(10);

    rerender({ route: withdraw, amount: "0.002" });
    expect(result.current).toBeUndefined();
  });

  it("ignores a stale success, error or finalisation while the newest request is pending", async () => {
    const { result, rerender } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    rerender({ route: withdraw, amount: "0.002" });
    await advance(DEBOUNCE_MS);
    rerender({ route: withdraw, amount: "0.003" });
    await advance(DEBOUNCE_MS);

    pendingWithdrawEstimate(100_000).resolve(10);
    pendingWithdrawEstimate(200_000).reject(new Error("execution reverted"));
    await advance();
    // Neither settled request ends newest one or replaces its answer
    expect(result.current).toBeUndefined();

    pendingWithdrawEstimate(300_000).resolve(30);
    await advance();
    expect(result.current).toBe(30);
    expect(fetchFeeEstimation).toHaveBeenCalledTimes(3);
  });

  it("goes from A to B and back to A showing only the current amount's fee", async () => {
    const { result, rerender } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    pendingWithdrawEstimate(100_000).resolve(10);
    await advance();

    rerender({ route: withdraw, amount: "0.002" });
    await advance(DEBOUNCE_MS);
    pendingWithdrawEstimate(200_000).resolve(20);
    await advance();
    expect(result.current).toBe(20);

    rerender({ route: withdraw, amount: "0.001" });
    expect(result.current).toBeUndefined();
    await advance(DEBOUNCE_MS);
    expect(result.current).toBe(10);

    pendingWithdrawEstimate(100_000).resolve(11);
    await advance();
    expect(result.current).toBe(11);
  });

  it.each(["", "abc", "0", "0.000000001"])("clears the estimate for the invalid draft %j", async (amount) => {
    const { result, rerender } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    pendingWithdrawEstimate(100_000).resolve(10);
    await advance();

    rerender({ route: withdraw, amount });
    expect(result.current).toBeUndefined();
    await advance(DEBOUNCE_MS);
    expect(result.current).toBeUndefined();
    expect(fetchFeeEstimation).toHaveBeenCalledTimes(1);
  });
});

describe("fee estimate request policy", () => {
  it("sends one request for a rejected estimate", async () => {
    const { result } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    pendingWithdrawEstimate(100_000).reject(new Error("execution reverted"));
    await advance(60_000);

    expect(result.current).toBeUndefined();
    expect(fetchFeeEstimation).toHaveBeenCalledTimes(1);
  });

  it("does not refetch a shown estimate when the window regains focus or the network returns", async () => {
    const { result } = renderFee({ route: withdraw, amount: "0.001" });
    await advance(DEBOUNCE_MS);
    pendingWithdrawEstimate(100_000).resolve(10);
    await advance();

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    await advance();

    expect(result.current).toBe(10);
    expect(fetchFeeEstimation).toHaveBeenCalledTimes(1);
  });
});

describe("deposit fee estimate", () => {
  it("does not refetch when a valid amount changes", async () => {
    fetchDepositFeeEstimation.mockResolvedValue(5);
    const { result, rerender } = renderFee({ route: deposit, amount: "0.001" });
    await advance();
    expect(result.current).toBe(5);

    rerender({ route: deposit, amount: "0.002" });
    await advance(DEBOUNCE_MS);

    expect(result.current).toBe(5);
    expect(fetchDepositFeeEstimation).toHaveBeenCalledTimes(1);
  });

  it("clears the estimate for an invalid draft and shows it again for a valid one", async () => {
    fetchDepositFeeEstimation.mockResolvedValue(5);
    const { result, rerender } = renderFee({ route: deposit, amount: "0.001" });
    await advance();

    rerender({ route: deposit, amount: "abc" });
    expect(result.current).toBeUndefined();

    rerender({ route: deposit, amount: "0.002" });
    expect(result.current).toBe(5);
  });

  it("clears the estimate when the direction changes", async () => {
    fetchDepositFeeEstimation.mockResolvedValue(5);
    const { result, rerender } = renderFee({ route: deposit, amount: "0.001" });
    await advance();
    expect(result.current).toBe(5);

    rerender({ route: withdraw, amount: "0.001" });
    expect(result.current).toBeUndefined();
  });
});
