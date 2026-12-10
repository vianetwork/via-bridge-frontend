import { describe, expect, it } from "vitest";
import { UserRejectedRequestError } from "viem";
import { NETWORKS } from "@/lib/networks";
import {
  NoHashError,
  TransferFailedError,
  TransferUnconfirmedError,
  trackSentTransfer,
} from "./sent-transfer";

const SEPOLIA = NETWORKS.testnet4.ethereum;

function history(saves = true) {
  const listed: string[] = [];
  const writes: string[] = [];
  const rows = {
    add: (hash: string) => (writes.push(`add ${hash}`), listed.push(hash), saves),
    move: (from: string, to: string) => (
      writes.push(`move ${to}`),
      listed.splice(listed.indexOf(from), 1, to),
      saves
    ),
    remove: (hash: string) =>
      void (writes.push(`remove ${hash}`), listed.splice(listed.indexOf(hash), 1)),
  };
  return { listed, writes, rows };
}

describe("trackSentTransfer", () => {
  it("lists the transfer once its hash is known, before the outcome", async () => {
    const { listed, rows } = history();
    let listedWhileWaiting: string[] = [];
    await trackSentTransfer(SEPOLIA, rows, async (onSent) => {
      onSent("0xsent");
      listedWhileWaiting = [...listed];
      return { txHash: "0xsent" };
    });
    expect([listedWhileWaiting, listed]).toEqual([["0xsent"], ["0xsent"]]);
  });

  it("moves the row in one write when a sped-up transfer confirms under another hash", async () => {
    const { listed, writes, rows } = history();
    await trackSentTransfer(SEPOLIA, rows, async (onSent) => {
      onSent("0xsent");
      return { txHash: "0xrepriced" };
    });
    expect(listed).toEqual(["0xrepriced"]);
    expect(writes).toEqual(["add 0xsent", "move 0xrepriced"]);
  });

  it("removes the row when the transfer is known to have failed", async () => {
    const { listed, rows } = history();
    const failure = new TransferFailedError("The transaction failed on the network.");
    await expect(
      trackSentTransfer(SEPOLIA, rows, async (onSent) => {
        onSent("0xsent");
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(listed).toEqual([]);
  });

  it("keeps the row and says the outcome is unknown when only the confirmation could not be read", async () => {
    const { listed, rows } = history();
    const error = await trackSentTransfer(SEPOLIA, rows, async (onSent) => {
      onSent("0xsent");
      throw new Error("RPC unavailable");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TransferUnconfirmedError);
    expect(listed).toEqual(["0xsent"]);
  });

  it("says the outcome is unknown, not cancelled, when an abort arrives after the hash is known", async () => {
    const { listed, rows } = history();
    const error = await trackSentTransfer(SEPOLIA, rows, async (onSent) => {
      onSent("0xsent");
      throw new DOMException("The operation was aborted.", "AbortError");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TransferUnconfirmedError);
    expect(listed).toEqual(["0xsent"]);
  });

  it("lists nothing when the transfer failed before anything was sent", async () => {
    const { listed, rows } = history();
    await expect(
      trackSentTransfer(SEPOLIA, rows, async () =>
        Promise.reject(new Error("rejected in simulation")),
      ),
    ).rejects.toThrow("rejected in simulation");
    expect(listed).toEqual([]);
  });

  it("changes nothing when the same hash is reported again", async () => {
    const { writes, rows } = history();
    await trackSentTransfer(SEPOLIA, rows, async (onSent) => {
      onSent("0xsent");
      onSent("0xsent");
      return { txHash: "0xsent" };
    });
    expect(writes).toEqual(["add 0xsent"]);
  });

  it("says when browser storage refused the row", async () => {
    const { rows } = history(false);
    const sent = await trackSentTransfer(
      SEPOLIA,
      rows,
      async (onSent) => (onSent("0xsent"), { txHash: "0xsent" }),
    );
    expect(sent.savedOnDevice).toBe(false);
  });

  it("says no hash came back when the wallet may have sent the transfer", async () => {
    const { listed, rows } = history();
    const error = await trackSentTransfer(SEPOLIA, rows, async (_onSent, onDispatch) => {
      onDispatch();
      throw new Error("connection to the wallet closed");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NoHashError);
    expect((error as Error).message).toBe(
      `We did not receive a transaction hash. Check wallet activity on ${SEPOLIA.displayName} before trying again.`,
    );
    expect(listed).toEqual([]);
  });

  it("keeps a locked Ledger a Ledger error, although the request reached it", async () => {
    const { rows } = history();
    const locked = Object.assign(new Error("could not coalesce error"), {
      error: { message: "Ledger: Device is locked. Unlock it to continue" },
    });
    await expect(
      trackSentTransfer(SEPOLIA, rows, async (_onSent, onDispatch) => {
        onDispatch();
        throw locked;
      }),
    ).rejects.toBe(locked);
  });

  it("says history was not saved when the outcome could not be read either", async () => {
    const { rows } = history(false);
    const error = await trackSentTransfer(SEPOLIA, rows, async (onSent) => {
      onSent("0xsent");
      throw new Error("RPC unavailable");
    }).catch((caught: unknown) => caught);
    expect((error as Error).message).toContain(
      "History could not be saved on this device: keep hash 0xsent",
    );
  });

  it("keeps a refusal in the wallet a refusal, although the request reached it", async () => {
    const { rows } = history();
    const refusal = new UserRejectedRequestError(new Error("User rejected"));
    await expect(
      trackSentTransfer(SEPOLIA, rows, async (_onSent, onDispatch) => {
        onDispatch();
        throw refusal;
      }),
    ).rejects.toBe(refusal);
  });
});
