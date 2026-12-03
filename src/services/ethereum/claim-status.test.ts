import { describe, it, expect } from "vitest";
import { claimKey, claimStatusFromFacts } from "./claim-status";

// Adapted from zksync-js src/core/resources/withdrawals/__tests__/status.test.ts@5aab849.
describe("claimStatusFromFacts", () => {
  const idle = { claimed: false, claiming: false };

  it("maps READY to claimable", () => {
    expect(claimStatusFromFacts({ ...idle, readiness: { kind: "READY" } })).toBe("claimable");
  });

  it("maps NOT_READY to not_ready", () => {
    expect(claimStatusFromFacts({ ...idle, readiness: { kind: "NOT_READY" } })).toBe("not_ready");
  });

  it("maps an unknown read and a missing read to unknown, not not_ready", () => {
    expect(claimStatusFromFacts({ ...idle, readiness: { kind: "UNKNOWN" } })).toBe("unknown");
    expect(claimStatusFromFacts(idle)).toBe("unknown");
  });

  it("keeps a confirmed claim over a stale ready read", () => {
    expect(claimStatusFromFacts({ claimed: true, claiming: false, readiness: { kind: "READY" } })).toBe("claimed");
    expect(claimStatusFromFacts({ claimed: true, claiming: true, readiness: { kind: "READY" } })).toBe("claimed");
  });

  it("shows an attempt in flight as claiming over any readiness read", () => {
    expect(claimStatusFromFacts({ claimed: false, claiming: true, readiness: { kind: "READY" } })).toBe("claiming");
    expect(claimStatusFromFacts({ claimed: false, claiming: true })).toBe("claiming");
  });
});

describe("claimKey", () => {
  const hash = `0x${"ab".repeat(32)}`;
  const vault = "0x00000000000000000000000000000000000000aa";

  it("scopes the key by destination chain and vault", () => {
    expect(claimKey(11155111, vault, hash)).not.toBe(claimKey(1, vault, hash));
    expect(claimKey(11155111, vault, hash)).not.toBe(
      claimKey(11155111, "0x00000000000000000000000000000000000000bb", hash),
    );
  });

  it("ignores case in the vault and hash", () => {
    expect(claimKey(11155111, vault.toUpperCase().replace("0X", "0x"), hash.toUpperCase().replace("0X", "0x"))).toBe(
      claimKey(11155111, vault, hash),
    );
  });

  it("rejects a payload hash that is not 32 bytes and a vault that is not an address", () => {
    expect(() => claimKey(11155111, vault, "0x1234")).toThrow();
    expect(() => claimKey(11155111, "not-a-vault", hash)).toThrow();
  });
});
