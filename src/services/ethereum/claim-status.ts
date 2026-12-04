// src/services/ethereum/claim-status.ts
import { ethers } from "ethers";

export type ClaimStatus = "unknown" | "not_ready" | "claimable" | "claiming" | "claimed";

// Latest readiness read for one withdrawal.
// UNKNOWN covers transport errors, row errors, missing rows and claim receipt without claim event.
export type ReadinessFact = { kind: "READY" } | { kind: "NOT_READY" } | { kind: "UNKNOWN" };

export interface ClaimFacts {
  // Vault's claim event in this tab's receipt, or backend claimed flag. Never cleared by later poll.
  claimed: boolean;
  // Claim attempt from this tab in flight.
  claiming: boolean;
  readiness?: ReadinessFact;
}

// Adapted from zksync-js phaseFromReadiness. Differs: Via's five statuses, no read gives unknown.
// Claimed and claiming beat any readiness read: poll started before confirmed claim cannot reopen it:
// https://github.com/matter-labs/zksync-js/blob/5aab8491dfa300d76fed6c2729455501aeee3754/src/core/resources/withdrawals/status.ts#L1-L25
export function claimStatusFromFacts(facts: ClaimFacts): ClaimStatus {
  if (facts.claimed) return "claimed";
  if (facts.claiming) return "claiming";
  switch (facts.readiness?.kind) {
    case "READY":
      return "claimable";
    case "NOT_READY":
      return "not_ready";
    default:
      return "unknown";
  }
}

// Vaults count nonces independently: bare nonce names different withdrawals in different vaults.
// Throws on invalid vault address or payload hash not 32 bytes of hex.
export function claimKey(chainId: number, l1Vault: string, payloadHash: string): string {
  const hash = payloadHash.toLowerCase();
  if (!ethers.isHexString(hash, 32)) throw new Error(`Invalid payload hash: ${payloadHash}`);
  return `${chainId}:${ethers.getAddress(l1Vault).toLowerCase()}:${hash}`;
}
