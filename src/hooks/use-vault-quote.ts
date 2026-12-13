"use client";

import { erc4626Abi, formatUnits, type Address } from "viem";
import { useReadContract } from "wagmi";
import { useDebounce } from "@/hooks/use-debounce";
import { EthereumSepolia } from "@/lib/networks";

/** One chain read as form shows it. Failed read is never shown as 0 or as earlier answer. */
export type Read<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; value: T };

const stateOf = <T>(query: {
  status: "pending" | "error" | "success";
  data?: T;
  fetchStatus: string;
}): Read<T> => {
  if (query.status === "error") return { status: "error" };
  if (query.status === "success" && query.data !== undefined)
    return { status: "ready", value: query.data };
  return query.fetchStatus === "idle" ? { status: "idle" } : { status: "loading" };
};

/** Rounded down to `places`: an estimate never shows more than vault gives. */
export function formatDown(units: bigint, decimals: number, places: number): string {
  const step = 10n ** BigInt(Math.max(0, decimals - places));
  return formatUnits(units - (units % step), decimals);
}

/** Why a yield Deposit cannot be sent: vault refuses 0 shares, and unknown shares cannot be reviewed. "" when it can. */
export function depositRefusal(estimate: Read<bigint>): string {
  if (estimate.status === "error") return "Could not read the vault estimate";
  if (estimate.status !== "ready") return "Reading the vault estimate…";
  return estimate.value === 0n ? "Amount is too small to receive any shares" : "";
}

/**
 * What Ethereum vault says Deposit or Withdrawal gives, read on Ethereum whatever chain wallet is on.
 * Deposit: shares from `previewDeposit`. Withdrawal: USDC from `convertToAssets`, which is indicative:
 * payout is set on Ethereum when withdrawal batch finalizes.
 * Each direction is read on its own: inverting one rate rounds wrong way.
 */
export function useVaultQuote({
  deposit,
  vault,
  assetDecimals,
  units,
}: {
  deposit: boolean;
  vault: Address;
  assetDecimals: number;
  units: bigint | undefined;
}) {
  const at = { chainId: EthereumSepolia.id, address: vault, abi: erc4626Abi } as const;
  // Read apart: a failed TVL read must not take share decimals, and so the estimate, with it.
  const decimals = useReadContract({
    ...at,
    functionName: "decimals",
    query: { retry: false, staleTime: 300_000 },
  });
  const tvl = useReadContract({ ...at, functionName: "totalAssets", query: { retry: false } });
  const shareDecimals = decimals.data;
  const receiveDecimals = deposit ? shareDecimals : assetDecimals;
  const one = 10n ** BigInt(deposit ? assetDecimals : (shareDecimals ?? 0));
  const rate = useReadContract({
    ...at,
    functionName: deposit ? "previewDeposit" : "convertToAssets",
    args: [one],
    query: { enabled: deposit || shareDecimals !== undefined, retry: false },
  });
  // Figure for earlier amount is never shown: while typing, estimate is loading.
  const settled = useDebounce(units, 400);
  const typing = settled !== units;
  const amount = useReadContract({
    ...at,
    functionName: deposit ? "previewDeposit" : "convertToAssets",
    args: settled === undefined ? undefined : [settled],
    query: { enabled: settled !== undefined && settled > 0n, retry: false },
  });

  let estimate: Read<bigint> = stateOf(amount);
  // Estimate that cannot be shown in its unit counts as not read.
  if (estimate.status === "ready" && receiveDecimals === undefined)
    estimate = decimals.isError ? { status: "error" } : { status: "loading" };
  if (typing) estimate = { status: "loading" };
  if (units === undefined) estimate = { status: "idle" };
  return {
    shareDecimals,
    /** Assets vault holds, in asset units. */
    tvl: stateOf(tvl),
    /** What one whole unit sent gives, in units received. */
    rate: stateOf(rate),
    estimate,
    /** Decimals of what is received: shares on Deposit, asset on Withdrawal. */
    receiveDecimals,
  };
}
