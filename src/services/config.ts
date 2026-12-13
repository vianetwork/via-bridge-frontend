import { env } from "@/lib/env";
import { NETWORKS } from "@/lib/networks";

export const BRIDGE_CONFIG = {
  defaultNetwork: env().NEXT_PUBLIC_NETWORK,
} as const;

/** Networks of this build. */
export const NETWORK = NETWORKS[BRIDGE_CONFIG.defaultNetwork];
