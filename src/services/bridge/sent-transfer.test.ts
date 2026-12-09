import { describe, expect, it } from "vitest";
import { TransferFailedError, TransferUnconfirmedError, trackSentTransfer } from "./sent-transfer";

function history() {
  const listed: string[] = [];
  const writes: string[] = [];
  const rows = {
    add: (hash: string) => void (writes.push(`add ${hash}`), listed.push(hash)),
    move: (from: string, to: string) => void (writes.push(`move ${to}`), listed.splice(listed.indexOf(from), 1, to)),
    remove: (hash: string) => void (writes.push(`remove ${hash}`), listed.splice(listed.indexOf(hash), 1)),
  };
  return { listed, writes, rows };
}

describe("trackSentTransfer", () => {
  it("lists the transfer once its hash is known, before the outcome", async () => {
    const { listed, rows } = history();
    let listedWhileWaiting: string[] = [];
    await trackSentTransfer(rows, async (onSent) => {
      onSent("0xsent");
      listedWhileWaiting = [...listed];
      return { txHash: "0xsent" };
    });
    expect([listedWhileWaiting, listed]).toEqual([["0xsent"], ["0xsent"]]);
  });

  it("moves the row in one write when a sped-up transfer confirms under another hash", async () => {
    const { listed, writes, rows } = history();
    await trackSentTransfer(rows, async (onSent) => {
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
      trackSentTransfer(rows, async (onSent) => {
        onSent("0xsent");
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(listed).toEqual([]);
  });

  it("keeps the row and says the outcome is unknown when only the confirmation could not be read", async () => {
    const { listed, rows } = history();
    const error = await trackSentTransfer(rows, async (onSent) => {
      onSent("0xsent");
      throw new Error("RPC unavailable");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TransferUnconfirmedError);
    expect(listed).toEqual(["0xsent"]);
  });

  it("says the outcome is unknown, not cancelled, when an abort arrives after the hash is known", async () => {
    const { listed, rows } = history();
    const error = await trackSentTransfer(rows, async (onSent) => {
      onSent("0xsent");
      throw new DOMException("The operation was aborted.", "AbortError");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TransferUnconfirmedError);
    expect(listed).toEqual(["0xsent"]);
  });

  it("lists nothing when the transfer failed before anything was sent", async () => {
    const { listed, rows } = history();
    await expect(trackSentTransfer(rows, async () => Promise.reject(new Error("rejected in simulation")))).rejects.toThrow("rejected in simulation");
    expect(listed).toEqual([]);
  });
});
