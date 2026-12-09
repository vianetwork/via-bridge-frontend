"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/use-debounce";
import { fetchDepositFeeEstimation, fetchFeeEstimation } from "@/services/api";
import type { BridgeMode } from "@/components/bridge/bridge-mode-tabs";

/**
 * Bridge fee in sats for amount as it stands, or `undefined` while there is none to show:
 * no valid amount, person is typing, quote is on its way, or it failed.
 * Quote is keyed by amount: one for earlier amount is never shown.
 */
export function useFeeEstimate(mode: BridgeMode, sats: bigint | undefined): number | undefined {
  const settled = useDebounce(sats, 600);
  const amount = settled === sats && settled !== undefined ? Number(settled) : undefined;
  const { data, isError } = useQuery({
    queryKey: ["fee-estimate", mode, amount],
    queryFn:
      amount === undefined
        ? skipToken
        : ({ signal }) => (mode === "deposit" ? fetchDepositFeeEstimation(amount, signal) : fetchFeeEstimation(amount, signal)),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return amount === undefined || isError ? undefined : data;
}
