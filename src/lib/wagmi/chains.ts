import { sepolia as viemSepolia } from "viem/chains";
import { defineChain, type Chain } from 'viem';
import type { AddEthereumChainParameter } from 'viem';


export const ViaTestnet = defineChain({
  id: 25223, // 0x6287
  name: 'Via Network Sepolia',
  nativeCurrency: { name: 'BTC', symbol: 'BTC', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://rpc.testnet.vianetwork.xyz'] },
    public: { http: ['https://rpc.testnet.vianetwork.xyz'] },
  },
  blockExplorers: {
    default: { name: 'Blockscout', url: 'https://explorer.testnet.vianetwork.xyz' },
  },
  testnet: true,
});

// Ethereum Sepolia - extend viem's build-in with custom RPC if needed
export const EthereumSepolia = defineChain({
  ...viemSepolia,
  rpcUrls: {
    default: {
      http: process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ? [process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL] : viemSepolia.rpcUrls.default.http,
    }
  },
});

// Local Via node of regtest setup. Shares ViaTestnet's chain id, so wagmi's CHAINS cannot hold both.
const ViaRegtest = defineChain({
  id: ViaTestnet.id,
  name: 'Via Network',
  nativeCurrency: ViaTestnet.nativeCurrency,
  rpcUrls: { default: { http: ['http://0.0.0.0:3050'] } },
  blockExplorers: { default: { name: 'Blockscout', url: 'http://0.0.0.0:4000' } },
});

// Via chain per NEXT_PUBLIC_NETWORK value: wallet chain parameters, Via RPC calls and CSP all read it.
export const VIA_CHAIN = { testnet4: ViaTestnet, regtest: ViaRegtest } as const;

// Chains wagmi talks to on every network: wagmi config and CSP both read this list.
export const CHAINS = [ViaTestnet, EthereumSepolia] as const;

/** Lookup helper used by UI/services that only have numeric chainId. */
const CHAIN_MAP = new Map<number, Chain>(CHAINS.map((chain) => [chain.id, chain]));

function getViemChainById(chainId: number): Chain | undefined {
  return CHAIN_MAP.get(chainId);
}

/**
 * Converts a viem Chain definition into EIP-3085 addEthereumChain parameters.
 * These params can be passed to wagmi's switchChain({ addEthereumChainParameter }).
 */
function chainToAddEthereumChainParameters(
  chain: Chain
): AddEthereumChainParameter {
  return {
    chainId: `0x${chain.id.toString(16)}`,
    chainName: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: chain.rpcUrls.default.http,
    blockExplorerUrls: chain.blockExplorers?.default
      ? [chain.blockExplorers.default.url]
      : [],
  };
}

/**
 * Convenience function to get EIP-3085 parameters directly from a chain ID.
 * Combines getViemChainById and chainToAddEthereumChainParameters.
 *
 * @param chainId - Numeric chain ID (e.g., 11155111 for Sepolia)
 * @returns EIP-3085 parameters for wallet_addEthereumChain, or undefined if chain not found
 *
 * @example
 * const params = getAddChainParams(11155111);
 * if (params) {
 *   await provider.request({ method: 'wallet_addEthereumChain', params: [params] });
 * }
 */
export function getAddChainParams(
  chainId: number
): AddEthereumChainParameter | undefined {
  if (!Number.isInteger(chainId) || chainId <= 0) return undefined;
  const chain = getViemChainById(chainId);
  return chain && chainToAddEthereumChainParameters(chain);
}
