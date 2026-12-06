import { VIA_CHAIN } from '@/lib/wagmi/chains';

/**
 * VIA EVM Network identities
 *
 * Treats VIA as standalone L2 Network (Like zkSync, Base, Arbitrum, etc.) separate from Bitcoin L1 Network
 */
export enum ViaNetwork {
  TESTNET = "via-testnet",
  REGTEST = "via-regtest",
}

/**
 * EIP-3085 standard parameters for wallet_addEthereumChain.
 *
 * This shape is required for EVM wallets (Metamask, Rabby wallet, Rainbow, WalletConnect, etc.) to add a VIA network.
 * when requesting to add or switch to a custom network.
 */
export type AddEthereumChainParameters = {
  chainId: string,
  chainName: string,
  nativeCurrency: {
    name: string,
    symbol: string,
    decimals: number
  },
  rpcUrls: string[],
  blockExplorerUrls: string[],
}

const chainParams = (chain: (typeof VIA_CHAIN)[keyof typeof VIA_CHAIN]): AddEthereumChainParameters => ({
  chainId: `0x${chain.id.toString(16)}`,
  chainName: chain.name,
  nativeCurrency: chain.nativeCurrency,
  rpcUrls: [...chain.rpcUrls.default.http],
  blockExplorerUrls: [chain.blockExplorers.default.url],
});

/**
 * VIA EVM network configurations for adding/switching chains in EVM wallets.
 *
 * Generated from VIA_CHAIN chain definitions to ensure consistency across application.
 * Used by wagmi/EIP-1193 providers (Metamask, Rabby wallet, Rainbow, WalletConnect, etc.) to add/switch to VIA networks.
 * @example
 * ```typescript
 * // Add VIA testnet to wallet
 * const params = VIA_EVM_CHAIN_PARAMS[ViaNetwork.TESTNET];
 * await provider.request({ method: 'wallet_addEthereumChain', params: [params] });
 * ```
 */
export const VIA_EVM_CHAIN_PARAMS: Record<ViaNetwork, AddEthereumChainParameters> = {
  [ViaNetwork.TESTNET]: chainParams(VIA_CHAIN.testnet4),
  [ViaNetwork.REGTEST]: chainParams(VIA_CHAIN.regtest),
};
