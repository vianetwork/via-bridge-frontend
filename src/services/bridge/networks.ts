import { NetworkInfo } from '@/services/bridge/types';
import { BitcoinNetwork } from '@/services/bitcoin/types';
import {EthereumSepolia, ViaTestnet} from '@/lib/wagmi/chains';
import { BTC_NETWORK_NAMES } from '@/services/networks/bitcoin';
import { BTC_API } from '@/services/config';

/**
 * All supported bridge networks
 * 
 * Registry of all blockchain networks able to participate in bridging operations.
 * Each network contains metadata including display names, chain IDs, and types.
 * 
 * **Data Sources:**
 * - Bitcoin: Display names from {@link BTC_NETWORK_NAMES}
 * - Via and Ethereum: Chain data from Wagmi chains
 * 
 * @see {@link NetworkInfo} for network type definition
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
