import type { BridgeRoute, Direction } from "./types";
import { NETWORK } from "@/services/config";
import { TOKENS } from "@/services/bridge/tokens";

/** Routes between networks of this build. `GetCurrentRoute` picks enabled one. */
const BRIDGE_ROUTES: BridgeRoute[] = [
  {
    id: "bitcoin-testnet4-to-via-testnet",
    fromNetwork: NETWORK.bitcoin,
    toNetwork: NETWORK.via,
    token: TOKENS.BTC,
    direction: "deposit",
    enabled: true,
    // TODO add estimated time and or min/max amount
  },
  {
    id: "via-testnet-to-bitcoin-testnet4",
    fromNetwork: NETWORK.via,
    toNetwork: NETWORK.bitcoin,
    token: TOKENS.BTC,
    direction: "withdraw",
    enabled: true,
  },
  {
    id: "usdc-ethereum-sepolia-to-via-testnet",
    fromNetwork: NETWORK.ethereum,
    toNetwork: NETWORK.via,
    token: TOKENS.USDC,
    direction: "deposit",
    enabled: true,
  },
  {
    id: "usdc-via-testnet-to-ethereum-sepolia",
    fromNetwork: NETWORK.via,
    toNetwork: NETWORK.ethereum,
    token: TOKENS.USDC,
    direction: "withdraw",
    enabled: true,
  },
];

type BridgeType = "bitcoin" | "ethereum";

/**
 * Get the current route based on direction and environment
 *
 * @param direction - 'deposit' or 'withdraw'
 * @param bridgeType - Which bridge: 'bitcoin' (default) or 'ethereum'
 * @param token - Token symbol (defaults based on bridgeType: 'BTC' for bitcoin, 'USDC' for ethereum)
 *
 * @example
 * ```typescript
 * // Bitcoin bridge (unchanged - backward compatible)
 * const btcRoute = GetCurrentRoute('deposit');
 *
 * // Ethereum bridge
 * const ethRoute = GetCurrentRoute('deposit', 'ethereum');
 * const usdtRoute = GetCurrentRoute('deposit', 'ethereum', 'USDT');
 * ```
 */
export function GetCurrentRoute(
  direction: Direction,
  bridgeType: BridgeType = "bitcoin",
  token?: string,
): BridgeRoute {
  const bridgeNetworkId = NETWORK[bridgeType].id;
  const viaNetworkId = NETWORK.via.id;

  const tokenSymbol = token ?? (bridgeType === "bitcoin" ? TOKENS.BTC.symbol : TOKENS.USDC.symbol);

  // Find route by properties
  const route = BRIDGE_ROUTES.find(
    (r) =>
      r.direction === direction &&
      r.fromNetwork.id === (direction === "deposit" ? bridgeNetworkId : viaNetworkId) &&
      r.toNetwork.id === (direction === "deposit" ? viaNetworkId : bridgeNetworkId) &&
      r.token.symbol === tokenSymbol &&
      r.enabled,
  );

  if (!route) {
    throw new Error(
      `No enabled route found for ${direction} ${tokenSymbol} on ${bridgeType} bridge`,
    );
  }

  return route;
}
