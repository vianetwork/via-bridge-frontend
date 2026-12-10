import { BaseError, UserRejectedRequestError } from "viem";

/** Person declined in wallet. It is their answer, not failure to report. */
export class WalletRejectedError extends Error {
  constructor() {
    super("Rejected in the wallet");
    this.name = "WalletRejectedError";
  }
}

/** True when person said no in wallet. Wallet that aborts by itself has not said no. */
export const isWalletRejection = (error: unknown) =>
  error instanceof WalletRejectedError ||
  (error instanceof BaseError &&
    error.walk((cause) => cause instanceof UserRejectedRequestError) !== null);

/** True when person said no, in app (Cancel) or in wallet. Nothing went wrong: nothing is reported. */
export function isCancelled(error: unknown): boolean {
  return isWalletRejection(error) || (error instanceof Error && error.name === "AbortError");
}

// Copied from Rabby (changed: quotes, codes match whole tokens): status words and names locked Ledger sends via wallet.
// https://github.com/RabbyHub/Rabby/blob/0ed467e60e74e455a5d5148fae3d144ea5e8b0d8/src/ui/utils/ledger.ts#L60-L78
const LEDGER_LOCK_ERROR_CODES = /\b0x(?:5515|6b0c|650f)\b/i;
const LEDGER_LOCK_ERROR_MARKERS = ["devicelockederror", "device is locked"];

export const isLedgerLockError = (message = "") =>
  LEDGER_LOCK_ERROR_CODES.test(message) ||
  LEDGER_LOCK_ERROR_MARKERS.some((marker) => message.toLowerCase().includes(marker));

// Only wallet's text: ethers' and viem's full messages carry request payload, whose hex may hold status code.
// ethers keeps wallet's error in `.error` (UNKNOWN_ERROR), viem its message in `.details`.
function walletMessage(error: unknown): string {
  if (error instanceof BaseError) return error.details;
  const wallet =
    error instanceof Error && "error" in error
      ? (error.error as { message?: unknown } | null)?.message
      : undefined;
  return typeof wallet === "string" ? wallet : "";
}

/** Ledger locked or asleep: it signed nothing. */
export const isLedgerLocked = (error: unknown) => isLedgerLockError(walletMessage(error));

/** Library's short sentence where it has one, without request dumps or version tags. */
export function errorMessage(error: unknown): string {
  if (isLedgerLocked(error))
    return "Your Ledger is locked. Unlock it, open the app, and try again.";
  if (error instanceof Error && "shortMessage" in error && typeof error.shortMessage === "string")
    return error.shortMessage;
  return error instanceof Error ? error.message : "Something went wrong";
}
