"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { useBalance as useEvmBalance } from "wagmi";
import { ViaTestnet } from "@/lib/networks";
import { getUTXOs } from "@/services/bitcoin/utxo";
import { BRIDGE_CONFIG } from "@/services/config";
import { L1_BTC_DECIMALS, L2_BTC_DECIMALS } from "@/services/constants";

const VIA_UNITS_PER_SAT = 10n ** BigInt(L2_BTC_DECIMALS - L1_BTC_DECIMALS);

/**
 * BTC that address holds, in sats: on Bitcoin, or on Via.
 * Keyed by network and address: balance read for one account is never shown for another.
 */
export function useBtcBalance(source: "bitcoin" | "evm", address: string | undefined) {
  const network = BRIDGE_CONFIG.defaultNetwork;
  const bitcoin = useQuery({
    queryKey: ["bitcoin-balance", network, address],
    queryFn:
      source === "bitcoin" && address
        ? async ({ signal }) =>
            (await getUTXOs(address, network, signal)).reduce(
              (sum, utxo) => sum + BigInt(utxo.value),
              0n,
            )
        : skipToken,
  });
  const via = useEvmBalance({
    address: source === "evm" ? (address as `0x${string}` | undefined) : undefined,
    chainId: ViaTestnet.id,
    query: { enabled: source === "evm" && !!address },
  });
  return source === "bitcoin"
    ? { sats: bitcoin.data, isLoading: bitcoin.isLoading }
    : { sats: via.data && via.data.value / VIA_UNITS_PER_SAT, isLoading: via.isLoading };
}
