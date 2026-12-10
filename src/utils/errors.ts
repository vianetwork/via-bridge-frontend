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
  error instanceof WalletRejectedError || (error instanceof BaseError && error.walk((cause) => cause instanceof UserRejectedRequestError) !== null);

/** True when person said no, in app (Cancel) or in wallet. Nothing went wrong: nothing is reported. */
export function isCancelled(error: unknown): boolean {
  return isWalletRejection(error) || (error instanceof Error && error.name === "AbortError");
}

/** Library's short sentence where it has one, without request dumps or version tags. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && "shortMessage" in error && typeof error.shortMessage === "string") return error.shortMessage;
  return error instanceof Error ? error.message : "Something went wrong";
}
