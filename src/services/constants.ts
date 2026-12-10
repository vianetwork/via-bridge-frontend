export const L1_BTC_DECIMALS = 8;
export const L2_BTC_DECIMALS = 18;
// Bitcoin Core MAX_MONEY: no larger amount exists, and it stays exact as JavaScript number.
export const MAX_SATS = 2_100_000_000_000_000n;
export const SYSTEM_CONTRACTS_ADDRESSES_RANGE = "0x000000000000000000000000000000000000ffff";

// BTC domain constants
export const MIN_DEPOSIT_SATS = 20_000n; // 0.0002 BTC
// Left in wallet by Max on Deposit, to pay Bitcoin network fee.
export const FEE_RESERVE_SATS = 10_000n; // 0.0001 BTC
export const MIN_WITHDRAW_SATS = 2_000n; // 0.00002 BTC

/** Largest time JavaScript date holds, in milliseconds (ECMAScript TimeClip). */
export const MAX_DATE_MS = 8_640_000_000_000_000;
