import { transactionExplorerUrl, type Network } from "@/lib/networks";
import { WalletChangedError } from "@/lib/wallet/send-attempt";
import type { BridgeRoute } from "@/services/bridge/types";
import { isCancelled, isLedgerLocked } from "@/utils/errors";

/** Transfer that was sent: what person submitted, and hash its source network knows it by. */
export interface SentTransfer {
  route: BridgeRoute;
  amount: string;
  symbol: string;
  hash: string;
  /** False when browser storage refused its history row: it lives in this page only. */
  savedOnDevice: boolean;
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
  constructor(
    readonly txHash: string,
    cause: unknown,
    savedOnDevice = true,
  ) {
    const kept = savedOnDevice
      ? "It stays in your history: check it there"
      : `History could not be saved on this device: keep hash ${txHash} and check it`;
    super(
      `The transfer was sent, but its outcome could not be read. ${kept} before sending again.`,
      { cause },
    );
    this.name = "TransferUnconfirmedError";
  }
}

/** Explorer page of transfer whose outcome could not be read: person checks it there before sending again. */
export const unconfirmedLink = (error: unknown, route: BridgeRoute | undefined) =>
  error instanceof TransferUnconfirmedError && route
    ? transactionExplorerUrl(route.fromNetwork, error.txHash)
    : undefined;

/** Wallet may have sent transfer, and gave no hash. Sending again could pay twice. */
export class NoHashError extends Error {
  constructor(network: Network, cause: unknown) {
    super(
      `We did not receive a transaction hash. Check wallet activity on ${network.displayName} before trying again.`,
      { cause },
    );
    this.name = "NoHashError";
  }
}

/**
 * Keeps local history in step with what is known about one transfer.
 * Row is added when hash becomes known, moved when transfer lands under another hash, removed only on known failure.
 */
export async function trackSentTransfer<Result extends { txHash: string }>(
  network: Network,
  rows: {
    add: (txHash: string) => boolean;
    move: (from: string, to: string) => boolean;
    remove: (txHash: string) => void;
  },
  /** `onSent` with each hash transfer is known by, `onDispatch` when wallet is handed request that sends it. */
  run: (onSent: (txHash: string) => void, onDispatch: () => void) => Promise<Result>,
): Promise<Result & { savedOnDevice: boolean }> {
  let sent: string | undefined;
  let savedOnDevice = true;
  let dispatched = false;
  const record = (txHash: string) => {
    if (sent === txHash) return;
    savedOnDevice = sent ? rows.move(sent, txHash) : rows.add(txHash);
    sent = txHash;
  };
  try {
    const result = await run(record, () => void (dispatched = true));
    // Sped-up transaction confirms under new hash.
    record(result.txHash);
    return { ...result, savedOnDevice };
  } catch (error) {
    // Refusal in wallet, Cancel, changed wallet and locked Ledger all mean nothing was sent.
    if (
      !sent &&
      dispatched &&
      !isCancelled(error) &&
      !isLedgerLocked(error) &&
      !(error instanceof WalletChangedError)
    )
      throw new NoHashError(network, error);
    // Once hash is known, outcome is never Cancel: transaction may land whatever stopped wait.
    if (!sent) throw error;
    if (error instanceof TransferFailedError) {
      rows.remove(sent);
      throw error;
    }
    throw new TransferUnconfirmedError(sent, error, savedOnDevice);
  }
}
