import { isError } from "ethers";
import { BaseError, UserRejectedRequestError } from "viem";
import { WalletRejectedError } from "@/services/bitcoin/xverse";

/** True when person said no, in app (Cancel) or in wallet. Nothing went wrong: nothing is reported. */
export function isCancelled(error: unknown): boolean {
  if (error instanceof WalletRejectedError || isError(error, "ACTION_REJECTED")) return true;
  if (error instanceof BaseError && error.walk((cause) => cause instanceof UserRejectedRequestError)) return true;
  return error instanceof Error && error.name === "AbortError";
}

/** Library's short sentence where it has one, without request dumps or version tags. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && "shortMessage" in error && typeof error.shortMessage === "string") return error.shortMessage;
  return error instanceof Error ? error.message : "Something went wrong";
}
