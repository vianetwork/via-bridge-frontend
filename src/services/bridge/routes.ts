import { NETWORK } from "@/services/config";
import type { BridgeRoute, Direction } from "./types";

export const BRIDGES = {
  bitcoin: NETWORK.bitcoin.bridgeAddress && NETWORK.bitcoin,
  ethereum: NETWORK.ethereum,
};

export const UNCONFIGURED = "This route is not configured for this build";

export function routeFor(bridge: keyof typeof BRIDGES, direction: Direction): BridgeRoute {
  const network = BRIDGES[bridge];
  if (!network) throw new Error(UNCONFIGURED);
  return direction === "deposit"
    ? { fromNetwork: network, toNetwork: NETWORK.via, direction }
    : { fromNetwork: NETWORK.via, toNetwork: network, direction };
}
