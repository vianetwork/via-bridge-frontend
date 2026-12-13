import type { Network } from "@/lib/networks";

/** Deposit into Via, or Withdrawal out of it. */
export type Direction = "deposit" | "withdraw";

export type BridgeRoute = {
  fromNetwork: Network;
  toNetwork: Network;
  direction: Direction;
};

/**
 * Where transfer is while it is being sent.
 * Names follow Hyperlane's TransferStatus. "Broadcasting" is bridge's send after signature.
 * "Signing" step starts when request is handed to wallet. Cancel is offered only before first one.
 */
export type TransferStep =
  | "Preparing"
  | "SigningApprove"
  | "ConfirmingApprove"
  | "SigningTransfer"
  | "ConfirmingOrigin"
  | "Broadcasting";

export type TransactionFeeKind = "networkGas" | "viaVerifier";

/** What summary of one transfer shows. Amounts carry their unit. */
export interface TransferSummary {
  amount: string;
  fee: string;
  feeKind: TransactionFeeKind;
  receive: string;
  /** Receive figure is estimate, not promised payout. */
  estimated: boolean;
  note?: string;
}

/** What person submitted, fixed at submit: later form changes never reach review. */
export interface TransferReview extends TransferSummary {
  fromNetwork: Network;
  toNetwork: Network;
  recipient: string;
}
