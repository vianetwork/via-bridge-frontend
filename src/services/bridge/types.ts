import type { Network } from "@/lib/networks";

/**
 * Represents a bridgeable asset (native currency or token)
 * 
 * Note: We use "token" as a general term for any transferable asset, including native cryptocurrencies like BTC and ETH
 *
 * @example
 * ```TypeScript
 * // Native asset (Bitcoin)
 * const btc: TokenInfo = {
 *   symbol: 'BTC',
 *   name: 'Bitcoin',
 *   decimals: 8,
 *   icon: '/icons/bitcoin.svg',
 * };
 * 
 * // ERC-20 token (USDC)
 * const usdc: TokenInfo = {
 *   symbol: 'USDC',
 *   name: 'USD Coin',
 *   decimals: 6,
 *   icon: '/icons/usdc.svg',
 *   contractAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
 * };
 * ```
 */
export type TokenInfo = {
  /** Token symbol (e.g., 'BTC', 'USDC', 'ETH') */
  symbol: string;

  /** Full token name (e.g., 'Bitcoin', 'USD Coin', 'Ether') */
  name: string;

  /** Number of decimals (e.g., 8 for BTC, 18 for ETH, 6 for USDC) */
  decimals: number;

  /** Icon path or identifier (e.g., '/icons/bitcoin.svg', 'bitcoin') */
  icon?: string;

  /** 
   * ERC-20 contract address (undefined for native assets)
   * @example '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' (USDC on Ethereum)
   */
  contractAddress?: string;
};

/** Deposit into Via, or Withdrawal out of it. */
export type Direction = "deposit" | "withdraw";

/** Route: one direction between two networks for one token. Unused one stays listed, disabled. */
export type BridgeRoute = {
  /** Unique route identifier (e.g., 'bitcoin-mainnet-to-via-mainnet', 'usdc-ethereum-to-via-mainnet') */
  id: string;

  /** Source network where the asset originates */
  fromNetwork: Network;

  /** Destination network where the asset will be received */
  toNetwork: Network;

  /** Token/asset being bridged */
  token: TokenInfo;

  /** Bridge direction: 'deposit' (L1→L2) or 'withdraw' (L2→L1) */
  direction: Direction;

  /** Whether this route is currently active and available to users */
  enabled: boolean;

  /** 
   * Minimum amount in token's display units (e.g., '0.00002' for BTC, '10' for USDC)
   * Uses string to avoid floating-point precision issues
   */
  minAmount?: string;

  /** 
   * Maximum amount in token's display units (e.g., '10.0' for BTC, '100000' for USDC)
   * Uses string to avoid floating-point precision issues
   */
  maxAmount?: string;

  /** 
   * Estimated completion time (e.g., '15-30 minutes', '5-10 minutes')
   * Based on network confirmation times and bridge processing
   */
  estimatedTime?: string;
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
  fromToken: TokenInfo;
  toToken: TokenInfo;
  recipient: string;
}
