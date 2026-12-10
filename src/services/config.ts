import { BitcoinNetwork } from "@/services/bitcoin/types";
import { env } from "@/lib/env";
import { NETWORKS } from "@/lib/networks";

export const BRIDGE_CONFIG = {
  // TODO: Add real bridge addresses
  addresses: {
    [BitcoinNetwork.REGTEST]: "bcrt1p3s7m76wp5seprjy4gdxuxrr8pjgd47q5s8lu9vefxmp0my2p4t9qh6s8kq",
    [BitcoinNetwork.TESTNET]: "tb1ppsy8j80jtns42rkpdsfcv25qfschqejxmk6datkvu236eekr4fms06wnz0",
  },
  // Above this rate, in sat/vB, Deposit is refused.
  // Chosen for testnet4: mainnet needs another value.
  maxFeeRate: 5,
  defaultNetwork: env().NEXT_PUBLIC_NETWORK,
} as const;

/** Networks of this build. */
export const NETWORK = NETWORKS[BRIDGE_CONFIG.defaultNetwork];
