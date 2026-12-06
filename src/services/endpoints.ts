// Backend and Bitcoin API URLs.
// scripts/csp.mjs imports this file under plain Node: keep it free of "@/" imports and enums.

// Empty only before src/lib/env.ts has run, which refuses any build without it.
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
export const FEE_ESTIMATION_URL =
  process.env.NEXT_PUBLIC_FEE_ESTIMATION_URL ||
  `${API_BASE_URL}/fee-estimation`;

// Keys are BitcoinNetwork values.
export const BTC_API = {
  primary: {
    testnet4: "https://mempool.space/testnet4/api",
    mainnet: "https://mempool.space/api",
    regtest: "https://mempool.space/testnet4/api",
  },
  fallback: {
    testnet4: "https://mempool.space/testnet4/api",
    mainnet: "https://mempool.space/api",
    regtest: "https://blockstream.info/testnet/api",
  },
  explorer: {
    testnet4: "https://mempool.space/testnet4/tx/",
    mainnet: "https://mempool.space/tx/",
    regtest: "http://localhost:1880/tx/",
  },
} as const;
