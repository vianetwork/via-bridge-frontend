import {BridgeRoute} from './types';
import {NETWORKS} from "@/services/bridge/networks";
import {TOKENS} from "@/services/bridge/tokens";

/**
 * All supported bridge routes
 * 
 * Defines the available paths for bridging tokens between networks.
 * Each route specifies the source network, destination network, token, and direction.
 * 
 * **Route Types:**
 * - **Deposit**: Bitcoin → Via Network (locks BTC, mints on Via)
 * - **Withdraw**: Via Network → Bitcoin (burns on Via, unlocks BTC)
 * 
 * **Available Routes:**
 * - `bitcoin-testnet4-to-via-testnet` - Deposit BTC from Bitcoin Testnet4 to Via Testnet (enabled)
 * - `via-testnet-to-bitcoin-testnet4` - Withdraw BTC from Via Testnet to Bitcoin Testnet4 (enabled)
 * 
 * **Data Sources: **
 * - Networks: {@link NETWORKS}
 * - Tokens: {@link TOKENS}
 * 
 * @example
 * ```typescript
 * // Find available deposit routes
 * const depositRoutes = BRIDGE_ROUTES.filter(r => r.direction === 'deposit' && r.enabled);
 * ```
 * 
 * @example
 * ```typescript
 * // Get route by ID
 * const route = BRIDGE_ROUTES.find(r => r.id === 'bitcoin-testnet4-to-via-testnet');
 * console.log(route?.fromNetwork.displayName); // "Testnet4"
 * console.log(route?.toNetwork.displayName); // "Via Network Sepolia"
 * ```
 * 
 * @example
 * ```typescript
 * // Check if a specific route is enabled
 * const isMainnetLive = BRIDGE_ROUTES
 *   .find(r => r.id === 'bitcoin-testnet4-to-via-testnet')?.enabled;
 * ```
 * 
 * @see {@link BridgeRoute} for the route type definition
 * @see {@link NETWORKS} for network definitions
 * @see {@link TOKENS} for token definitions
 */
const BRIDGE_ROUTES: BridgeRoute[] = [
  {
    id: 'bitcoin-testnet4-to-via-testnet',
    fromNetwork: NETWORKS.BITCOIN_TESTNET4,
    toNetwork: NETWORKS.VIA_TESTNET,
    token: TOKENS.BTC,
    direction: "deposit",
    enabled: true
    // TODO add estimated time and or min/max amount
  },
  {
    id: 'via-testnet-to-bitcoin-testnet4',
    fromNetwork: NETWORKS.VIA_TESTNET,
    toNetwork: NETWORKS.BITCOIN_TESTNET4,
    token: TOKENS.BTC,
    direction: "withdraw",
    enabled: true,
  },
  {
    id: 'usdc-ethereum-sepolia-to-via-testnet',
    fromNetwork: NETWORKS.ETHEREUM_SEPOLIA,
    toNetwork: NETWORKS.VIA_TESTNET,
    token: TOKENS.USDC,
    direction: 'deposit',
    enabled: true,
  },
  {
    id: 'usdc-via-testnet-to-ethereum-sepolia',
    fromNetwork: NETWORKS.VIA_TESTNET,
    toNetwork: NETWORKS.ETHEREUM_SEPOLIA,
    token: TOKENS.USDC,
    direction: 'withdraw',
    enabled: true,
  },
];

type BridgeType = 'bitcoin' | 'ethereum';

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
export function GetCurrentRoute(direction: 'deposit' | 'withdraw', bridgeType: BridgeType = 'bitcoin', token?: string): BridgeRoute {

  const bridgeNetworkId = bridgeType === 'bitcoin' ? NETWORKS.BITCOIN_TESTNET4.id : NETWORKS.ETHEREUM_SEPOLIA.id;
  const viaNetworkId = NETWORKS.VIA_TESTNET.id;

  const tokenSymbol = token ?? (bridgeType === 'bitcoin' ? TOKENS.BTC.symbol : TOKENS.USDC.symbol);

  // Find route by properties
  const route = BRIDGE_ROUTES.find(r =>
    r.direction === direction &&
    r.fromNetwork.id === (direction === 'deposit' ?
    bridgeNetworkId : viaNetworkId) &&
    r.toNetwork.id === (direction === 'deposit' ? viaNetworkId : bridgeNetworkId) &&
    r.token.symbol === tokenSymbol && r.enabled);

  if (!route) {
    throw new Error(`No enabled route found for ${direction} ${tokenSymbol} on ${bridgeType} bridge`);
  }

  return route;
}
