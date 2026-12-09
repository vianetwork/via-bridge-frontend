import * as btc from "@scure/btc-signer";
import { BitcoinNetwork } from "@/services/bitcoin/types";

export const BTC_NETWORK_NAMES: Record<BitcoinNetwork, string> = {
  [BitcoinNetwork.MAINNET]: "Bitcoin Mainnet",
  [BitcoinNetwork.TESTNET]: "Bitcoin Testnet4",
  [BitcoinNetwork.REGTEST]: "Bitcoin Regtest",
} as const;

/** Address and script parameters per network. Regtest differs from testnet only in its bech32 prefix. */
export const BTC_NETWORK_PARAMS: Record<BitcoinNetwork, typeof btc.NETWORK> = {
  [BitcoinNetwork.MAINNET]: btc.NETWORK,
  [BitcoinNetwork.TESTNET]: btc.TEST_NETWORK,
  [BitcoinNetwork.REGTEST]: { ...btc.TEST_NETWORK, bech32: "bcrt" },
};
