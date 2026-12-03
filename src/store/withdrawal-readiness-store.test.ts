import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
import { claimKey } from "@/services/ethereum/claim-status";
import { claimStatusOf, useWithdrawalReadinessStore } from "./withdrawal-readiness-store";

vi.mock("axios", () => ({ default: { post: vi.fn() } }));
const post = vi.mocked(axios.post);

const chainId = 11155111;
const receiver = "0x00000000000000000000000000000000000000cc";
const standardVault = "0x00000000000000000000000000000000000000aa";
const yieldVault = "0x00000000000000000000000000000000000000bb";

// Standard and yield vaults both count nonces from 0.
function withdrawal(l1Vault: string) {
  const payloadHash = computeWithdrawalPayloadHash(0n, l1Vault, receiver, 1_000_000n);
  return { chainId, l1Vault, nonce: "0", payloadHash, key: claimKey(chainId, l1Vault, payloadHash) };
}
const standard = withdrawal(standardVault);
const yieldW = withdrawal(yieldVault);

const status = (key: string) => claimStatusOf(useWithdrawalReadinessStore.getState(), key);
const respond = (data: unknown[]) => ({ data: { success: true, data } });

beforeEach(() => {
  post.mockReset();
  useWithdrawalReadinessStore.setState({
    readinessMap: new Map(),
    lastCheckMap: new Map(),
    claimedKeys: new Set(),
    claimingKeys: new Set(),
    isChecking: false,
  });
});

describe("withdrawal readiness store", () => {
  it("keeps a claim confirmed while an older poll was in flight", async () => {
    let resolve!: (value: unknown) => void;
    post.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const poll = useWithdrawalReadinessStore.getState().checkWithdrawals([standard]);

    useWithdrawalReadinessStore.getState().markAsClaimed(standard.key);
    resolve(respond([{ payload_hash: standard.payloadHash, is_ready: true, is_claimed: false }]));
    await poll;

    expect(status(standard.key)).toBe("claimed");
  });

  it("pairs results by payload hash for equal nonces in two vaults", async () => {
    post.mockResolvedValueOnce(
      respond([
        { payload_hash: yieldW.payloadHash, is_ready: false, is_claimed: false },
        { payload_hash: standard.payloadHash, is_ready: true, is_claimed: false },
      ]),
    );
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard, yieldW]);

    expect(status(standard.key)).toBe("claimable");
    expect(status(yieldW.key)).toBe("not_ready");

    useWithdrawalReadinessStore.getState().markAsClaimed(standard.key);
    expect(status(yieldW.key)).toBe("not_ready");
  });

  it("shows a transport error as unknown, not not ready", async () => {
    post.mockRejectedValueOnce(new Error("Network Error"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard]);

    expect(status(standard.key)).toBe("unknown");
  });

  it("shows a missing row, a row error and a failed response as unknown", async () => {
    post.mockResolvedValueOnce(respond([{ payload_hash: standard.payloadHash, is_ready: false, error: "rpc timeout" }]));
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard, yieldW]);
    expect(status(standard.key)).toBe("unknown");
    expect(status(yieldW.key)).toBe("unknown");

    post.mockResolvedValueOnce({ data: { success: false } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard], 0);
    expect(status(standard.key)).toBe("unknown");
  });

  it("never marks a row with an error claimed and checks it again", async () => {
    post.mockResolvedValueOnce(respond([{ payload_hash: standard.payloadHash, is_claimed: true, error: "rpc timeout" }]));
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard]);
    expect(status(standard.key)).toBe("unknown");

    post.mockResolvedValueOnce(respond([{ payload_hash: standard.payloadHash, is_ready: true, is_claimed: false }]));
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard], 0);
    expect(post).toHaveBeenCalledTimes(2);
    expect(status(standard.key)).toBe("claimable");
  });

  it("refuses a second claim attempt for the same key until the first is released", () => {
    const { acquireClaim, releaseClaim } = useWithdrawalReadinessStore.getState();
    expect(acquireClaim(standard.key)).toBe(true);
    expect(acquireClaim(standard.key)).toBe(false);
    expect(acquireClaim(yieldW.key)).toBe(true);
    releaseClaim(standard.key);
    expect(acquireClaim(standard.key)).toBe(true);
  });

  it("marks a withdrawal claimed when the backend reports it claimed", async () => {
    post.mockResolvedValueOnce(respond([{ payload_hash: standard.payloadHash, is_ready: true, is_claimed: true }]));
    await useWithdrawalReadinessStore.getState().checkWithdrawals([standard]);

    expect(status(standard.key)).toBe("claimed");
  });
});
