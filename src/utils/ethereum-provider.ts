import { eip6963Store } from './eip6963-provider';
import { resolveDisplayName } from './wallet-metadata';


/**
 * Get the preferred Web3 wallet provider based on priority
 * Prioritizes MetaMask, then Rabby, then any other EIP-6963 wallet
 * Chain-agnostic provider selection for Web3 wallets
 */
const getPreferredWeb3Provider = (): { provider: EIP1193Provider; name: string; rdns: string } | null => {
  // Try MetaMask first
  const metamask = eip6963Store.getMetaMaskProvider();
  if (metamask) {
    const displayName = resolveDisplayName(metamask);
    return { provider: metamask.provider, name: displayName, rdns: metamask.info.rdns };
  }
  
  // Try Rabby second
  const rabby = eip6963Store.getRabbyProvider();
  if (rabby) {
    const displayName = resolveDisplayName(rabby);
    return { provider: rabby.provider, name: displayName, rdns: rabby.info.rdns };
  }

  const coinbase = eip6963Store.getCoinbaseProvider();
  if (coinbase) {
    const displayName = resolveDisplayName(coinbase);
    return { provider: coinbase.provider, name: displayName, rdns: coinbase.info.rdns };
  }
  
  // Try any other EIP-6963 wallet
  const allProviders = eip6963Store.getAllWalletProviders();
  if (allProviders.length > 0) {
    const firstProvider = allProviders[0];
    return { provider: firstProvider.provider, name: firstProvider.info.name, rdns: firstProvider.info.rdns };
  }
  
  return null;
};

/**
 * Async version of getPreferredWeb3Provider that waits for providers to be ready
 * @param timeout - Maximum time to wait for providers (default: 5000ms)
 * @returns The preferred provider or null if none found
 */
export const getPreferredWeb3ProviderAsync = async (
  timeout: number = 5000
): Promise<{ provider: EIP1193Provider; name: string; rdns: string } | null> => {
  await eip6963Store.waitForProviders(timeout);
  return getPreferredWeb3Provider();
};
