import { NetworkInfo } from '@/services/bridge/types';
import { BitcoinNetwork } from '@/services/bitcoin/types';
import {EthereumSepolia, ViaTestnet} from '@/lib/wagmi/chains';
import { BTC_NETWORK_NAMES } from '@/services/networks/bitcoin';
import { BTC_API } from '@/services/config';

/**
 * All supported bridge networks
 * 
 * Registry of all blockchain networks that can participate in bridging operations.
 * Each network contains metadata including display names, chain IDs, and types.
 * 
 * **Available Networks:**
 * - `BITCOIN_TESTNET4` - Bitcoin Layer 1 testnet (Testnet4)
 * - `VIA_TESTNET` - Via Network testnet/Sepolia (EVM, Chain ID: 25223)
 * - `ETHEREUM_SEPOLIA` - Ethereum Sepolia (EVM)
 * Via mainnet is not supported yet (src/lib/env.ts rejects it).
 * 
 * **Data Sources:**
 * - Bitcoin: Display names from {@link BTC_NETWORK_NAMES}
 * - Via: Chain data from {@link ViaTestnet} Wagmi chain
 * 
 * @example
 * ```typescript
 * // Access a specific network
 * const bitcoin = NETWORKS.BITCOIN_TESTNET4;
 * console.log(bitcoin.displayName); // "Bitcoin Testnet4"
 * console.log(bitcoin.type); // "bitcoin"
 * ```
 * 
 * @example
 * ```typescript
 * // Get network details for UI display
 * const network = NETWORKS.VIA_TESTNET;
 * console.log(`${network.displayName} (Chain ID: ${network.chainId})`);
 * // "Via Network Sepolia (Chain ID: 25223)"
 * ```
 * 
 * @example
 * ```typescript
 * // Check network type for EVM-specific logic
 * if (NETWORKS.VIA_TESTNET.type === 'evm') {
 *   const chainId = NETWORKS.VIA_TESTNET.chainId; // 25223
 *   await switchChain({ chainId });
 * }
 * ```
 * 
 * @see {@link NetworkInfo} for the network type definition
 */
export const NETWORKS: Record<string, NetworkInfo> = {
  BITCOIN_TESTNET4: {
    id: 'bitcoin-testnet4',
    displayName: BTC_NETWORK_NAMES[BitcoinNetwork.TESTNET], // "Bitcoin Testnet4"
    type: 'bitcoin',
    blockExplorerUrl: BTC_API.explorer[BitcoinNetwork.TESTNET],
    //icon: '/bitcoin-testnet.svg', // TODO: Add icon file
  },
  VIA_TESTNET: {
    id: 'via-testnet',
    displayName: ViaTestnet.name,        // "Via Network Sepolia"
    chainId: ViaTestnet.id,              // 25223 (0x6287)
    type: 'evm',
    blockExplorerUrl: ViaTestnet.blockExplorers.default.url
    //icon: '/via-testnet.svg', // TODO: Add icon file
  },
  ETHEREUM_SEPOLIA: {
    id: 'ethereum-sepolia',
    displayName: EthereumSepolia.name,
    chainId: EthereumSepolia.id,
    type: 'evm',
    blockExplorerUrl: EthereumSepolia.blockExplorers.default.url,
    icon: '/logos/tokens/ethereum.png',
  }
};
