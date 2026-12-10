import * as btc from "@scure/btc-signer";
import { BitcoinNetwork } from "@/services/bitcoin/types";

/** Address and script parameters per network. Regtest differs from testnet only in its bech32 prefix. */
export const BTC_NETWORK_PARAMS: Record<BitcoinNetwork, typeof btc.NETWORK> = {
  [BitcoinNetwork.MAINNET]: btc.NETWORK,
  [BitcoinNetwork.TESTNET]: btc.TEST_NETWORK,
  [BitcoinNetwork.REGTEST]: { ...btc.TEST_NETWORK, bech32: "bcrt" },
};
