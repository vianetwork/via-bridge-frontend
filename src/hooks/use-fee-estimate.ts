"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { useGasPrice } from "wagmi";
import { useDebounce } from "@/hooks/use-debounce";
import { ViaTestnet } from "@/lib/networks";
import { depositFee, fetchWithdrawalFee } from "@/services/api/fee-estimation";
import { BRIDGE_CONFIG } from "@/services/config";
import type { Direction } from "@/services/bridge/types";

/** Bridge fee in sats. A failed refresh keeps the last fee only as `stale`: it never allows submit. */
export type FeeQuote =
  | { status: "idle" | "loading" }
  | { status: "error"; stale?: bigint }
  | { status: "ready"; sats: bigint };

type FeeRead = { data?: bigint; isError: boolean; isFetching: boolean; refetch: () => unknown };

// A fee being read again is not ready: submit waits for the answer.
function quoteOf({ data, isError, isFetching }: FeeRead): FeeQuote {
  if (isError) return { status: "error", stale: data };
  return isFetching || data === undefined ? { status: "loading" } : { status: "ready", sats: data };
}

/**
 * Deposit fee is read once and reused while amount is edited: it depends only on Via's gas price.
 * Withdrawal fee is read per settled amount: one for earlier amount is never shown.
 */
export function useFeeEstimate(
  mode: Direction,
  sats: bigint | undefined,
): FeeQuote & { retry: () => void } {
  const deposit = mode === "deposit";
  const gasPrice = useGasPrice({
    chainId: ViaTestnet.id,
    query: { enabled: deposit, staleTime: 60_000, retry: false, select: depositFee },
  });
  const settled = useDebounce(sats, 600);
  const amount = !deposit && settled === sats ? settled : undefined;
  const withdrawal = useQuery({
    queryKey: ["fee-estimate", BRIDGE_CONFIG.defaultNetwork, "withdraw", amount?.toString()],
    queryFn: amount === undefined ? skipToken : ({ signal }) => fetchWithdrawalFee(amount, signal),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const read: FeeRead = deposit ? gasPrice : withdrawal;
  const retry = () => void read.refetch();
  if (sats === undefined) return { status: "idle", retry };
  if (!deposit && amount === undefined) return { status: "loading", retry };
  return { ...quoteOf(read), retry };
}
