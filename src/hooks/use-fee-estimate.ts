import { useQuery } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/use-debounce";
import { fetchDepositFeeEstimation, fetchFeeEstimation } from "@/services/api";
import type { BridgeRoute } from "@/services/bridge/types";
import { BRIDGE_CONFIG } from "@/services/config";

const AMOUNT_DEBOUNCE_MS = 600;

/**
 * Fee estimate for current draft, undefined while none matches. `sats`: validated positive amount, null if invalid.
 * Idea only from dapp-portal's latest-estimate counter. Differs: deposit key omits amount, deposit fee ignores it:
 * https://github.com/matter-labs/dapp-portal/blob/321753a21ab06f9ae3113e233a8c0304a6bbafa0/composables/zksync/useFee.ts#L170-L199
 */
export function useFeeEstimate(route: BridgeRoute, sats: bigint | null): number | undefined {
  const network = BRIDGE_CONFIG.defaultNetwork;
  const isDeposit = route.direction === "deposit";
  const settledSats = useDebounce(sats, AMOUNT_DEBOUNCE_MS);
  // During debounce, settled amount's withdrawal fee belongs to older draft.
  const withdrawSats = sats !== null && sats === settledSats ? sats : null;
  const enabled = isDeposit ? sats !== null : withdrawSats !== null;

  const { data } = useQuery({
    // Query key is draft: no other draft's answer leaks.
    queryKey: ["fee", network, route.id, isDeposit ? null : String(withdrawSats)],
    queryFn: ({ signal }) =>
      isDeposit ? fetchDepositFeeEstimation() : fetchFeeEstimation(Number(withdrawSats), signal),
    enabled,
    // Quote changes only with its draft. Retries and refocus refetches would re-quote behind open approval.
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Disabled query keeps returning its key's cached answer.
  return enabled ? data : undefined;
}
