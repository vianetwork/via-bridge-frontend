import type { QueryClient } from "@tanstack/react-query";

// Query families transfer or Claim changes: history, claim readiness, Bitcoin balance, wagmi's balance and contract reads.
const CHANGED_BY_TRANSFER = new Set([
  "history",
  "claim-readiness",
  "bitcoin-balance",
  "balance",
  "readContract",
  "readContracts",
]);

/** Reads again what transfer or Claim may have changed, also when it ended in error after being sent. */
export const refreshAfterTransfer = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (query) => CHANGED_BY_TRANSFER.has(String(query.queryKey[0])),
  });
