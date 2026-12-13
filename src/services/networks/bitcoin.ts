import * as btc from "@scure/btc-signer";
import { BitcoinNetwork } from "@/services/bitcoin/types";

/** Address and script parameters per network. Regtest differs from testnet only in its bech32 prefix. */
export const BTC_NETWORK_PARAMS: Record<BitcoinNetwork, typeof btc.NETWORK> = {
  [BitcoinNetwork.MAINNET]: btc.NETWORK,
  [BitcoinNetwork.TESTNET]: btc.TEST_NETWORK,
  [BitcoinNetwork.REGTEST]: { ...btc.TEST_NETWORK, bech32: "bcrt" },
};

const TESTNET4_MAX_SAT_PER_VB = 10_000n;
export const depositFeeLimit = (virtualBytes: number) =>
  TESTNET4_MAX_SAT_PER_VB * BigInt(virtualBytes);

/** The testnet4 ceiling includes any change too small to return to the wallet. */
export function checkDepositFee(sats: bigint, virtualBytes: number) {
  if (sats > depositFeeLimit(virtualBytes)) {
    throw new Error(
      `The Bitcoin miner fee exceeds the testnet4 limit of ${TESTNET4_MAX_SAT_PER_VB.toLocaleString("en-US")} sat/vB. Nothing was sent.`,
    );
  }
}
