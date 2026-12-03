import { describe, it, expect } from "vitest";
import { ethers } from "ethers";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
import { hasClaimEvent, readinessAfterFailedClaim } from "./claim";
import claimStandard from "./fixtures/vault-receipts/claim-standard.json";
import claimYield from "./fixtures/vault-receipts/claim-yield.json";
import withdrawStandard from "./fixtures/vault-receipts/withdraw-standard.json";
import withdrawYield from "./fixtures/vault-receipts/withdraw-yield.json";

// Error ethers throws when estimateGas reverts with given data.
function revertError(data: string) {
  return ethers.AbiCoder.getBuiltinCallException("estimateGas", {}, data);
}

function errorStringData(reason: string) {
  return ethers.concat([ethers.id("Error(string)").slice(0, 10), ethers.AbiCoder.defaultAbiCoder().encode(["string"], [reason])]);
}

describe("readinessAfterFailedClaim", () => {
  it("keeps the previous readiness after a wallet rejection", () => {
    const rejected = ethers.makeError("user rejected action", "ACTION_REJECTED", { action: "sendTransaction", reason: "rejected" });
    expect(readinessAfterFailedClaim(rejected)).toBeUndefined();
  });

  it("reads 'message not found' as not ready", () => {
    expect(readinessAfterFailedClaim(revertError(errorStringData("VaultController: message not found")))).toEqual({ kind: "NOT_READY" });
  });

  it("does not treat an 'already claimed' simulation as claimed", () => {
    expect(readinessAfterFailedClaim(revertError(errorStringData("VaultController: already claimed")))).toEqual({ kind: "UNKNOWN" });
  });

  it("reads a revert without data as unknown", () => {
    expect(readinessAfterFailedClaim(revertError("0x"))).toEqual({ kind: "UNKNOWN" });
  });
});

describe("hasClaimEvent on deployed claim receipts", () => {
  // Each claim settles withdrawal fixture of same mode: its payload hash is event's message hash.
  const pairs = [
    { claim: claimStandard, withdraw: withdrawStandard },
    { claim: claimYield, withdraw: withdrawYield },
  ];
  const evidenceFor = ({ claim, withdraw }: (typeof pairs)[number]) => {
    const { nonce, l1Vault, receiver, shares } = withdraw.decodedArgs;
    return {
      vault: claim.event.emitter,
      payloadHash: computeWithdrawalPayloadHash(nonce, l1Vault, receiver, BigInt(shares)),
      receiver,
      shares: BigInt(shares),
    };
  };

  it.each(pairs)("accepts $claim.id from its vault for its withdrawal", (pair) => {
    expect(hasClaimEvent(pair.claim.logs, evidenceFor(pair))).toBe(true);
  });

  it("rejects the event from another vault", () => {
    const expected = evidenceFor(pairs[0]);
    expect(hasClaimEvent(claimStandard.logs, { ...expected, vault: claimYield.event.emitter })).toBe(false);
  });

  it("rejects a claim of another withdrawal, receiver or share amount", () => {
    const expected = evidenceFor(pairs[0]);
    expect(hasClaimEvent(claimStandard.logs, { ...expected, payloadHash: evidenceFor(pairs[1]).payloadHash })).toBe(false);
    expect(hasClaimEvent(claimStandard.logs, { ...expected, receiver: claimYield.decodedArgs.receiver })).toBe(false);
    expect(hasClaimEvent(claimStandard.logs, { ...expected, shares: expected.shares + 1n })).toBe(false);
  });

  it("rejects a successful receipt without the event", () => {
    expect(hasClaimEvent(withdrawStandard.logs, evidenceFor(pairs[0]))).toBe(false);
    expect(hasClaimEvent([], evidenceFor(pairs[0]))).toBe(false);
  });
});
