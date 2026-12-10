import { isAddressEqual, parseEventLogs, type Address, type Hex, type Log } from "viem";
import { VAULT_ABI } from "./abis";

export type ClaimStatus = "not_ready" | "claimable" | "claiming" | "claimed" | "unknown";

/** Identifies one USDC Withdrawal. Vaults count nonces separately: nonce alone names several. */
export interface WithdrawalKey {
  chainId: number;
  vault: Address;
  payloadHash: Hex;
}

export const withdrawalKeyId = ({ chainId, vault, payloadHash }: WithdrawalKey) =>
  `${chainId}:${vault.toLowerCase()}:${payloadHash.toLowerCase()}`;

/**
 * Status shown for one Withdrawal.
 * Read that failed is `undefined` and gives "unknown": old answer must not reopen or hide Claim button.
 */
export function claimStatus({
  claimProven,
  claimedInVault,
  claiming,
  readiness,
}: {
  /** Vault's claim event was found in receipt during this visit. */
  claimProven: boolean;
  /** Vault's record, or `undefined` when it could not be read. */
  claimedInVault: boolean | undefined;
  claiming: boolean;
  /** Backend's latest answer, or `undefined` when it gave none for this Withdrawal. */
  readiness: "ready" | "not_ready" | undefined;
}): ClaimStatus {
  if (claimProven || claimedInVault) return "claimed";
  if (claiming) return "claiming";
  if (claimedInVault === undefined || readiness === undefined) return "unknown";
  return readiness === "ready" ? "claimable" : "not_ready";
}

/**
 * True when logs hold vault's claim event for exactly this Withdrawal.
 * Successful receipt alone proves nothing, and decoding ignores who emitted log: emitter is compared too.
 */
export function hasClaimEvent(
  logs: readonly Log[],
  expected: { key: WithdrawalKey; receiver: Address; shares: bigint },
): boolean {
  return parseEventLogs({
    abi: VAULT_ABI,
    eventName: "WithdrawalClaimed",
    args: { messageHash: expected.key.payloadHash, receiver: expected.receiver },
    logs: [...logs],
  }).some(
    (log) => isAddressEqual(log.address, expected.key.vault) && log.args.shares === expected.shares,
  );
}
