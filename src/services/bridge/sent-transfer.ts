import type { Direction } from "@/services/bridge/types";

/** Transfer that was sent, as success dialog shows it. */
export interface TransactionResult {
  txHash: string;
  /** Absent when source network has no explorer: hash is then shown as text. */
  explorerUrl?: string;
  type: Direction;
  amount: string;
  tokenSymbol: string;
  sourceNetworkName?: string;
  destinationNetworkName?: string;
}

/** Transfer is known not to have happened: refused by network, reverted, or cancelled or replaced in wallet. */
export class TransferFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransferFailedError";
  }
}

/** Transfer was handed to network and its outcome could not be read. It may arrive later. */
export class TransferUnconfirmedError extends Error {
  constructor(readonly txHash: string, cause: unknown) {
    super("The transfer was sent, but its outcome could not be read. It stays in your history: check it there before sending again.", { cause });
    this.name = "TransferUnconfirmedError";
  }
}

/**
 * Keeps local history in step with what is known about one transfer.
 * Row is added when hash becomes known, moved when transfer lands under another hash, removed only on known failure.
 */
export async function trackSentTransfer<Result extends { txHash: string }>(
  rows: { add: (txHash: string) => void; move: (from: string, to: string) => void; remove: (txHash: string) => void },
  run: (onSent: (txHash: string) => void) => Promise<Result>,
): Promise<Result> {
  let sent: string | undefined;
  const record = (txHash: string) => {
    if (sent === txHash) return;
    if (sent) rows.move(sent, txHash);
    else rows.add(txHash);
    sent = txHash;
  };
  try {
    const result = await run(record);
    // Sped-up transaction confirms under new hash.
    record(result.txHash);
    return result;
  } catch (error) {
    // Once hash is known, outcome is never Cancel: transaction may land whatever stopped wait.
    if (!sent) throw error;
    if (error instanceof TransferFailedError) {
      rows.remove(sent);
      throw error;
    }
    throw new TransferUnconfirmedError(sent, error);
  }
}
