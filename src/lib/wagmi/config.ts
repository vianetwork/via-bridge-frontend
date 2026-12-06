import { createConfig, http, type Config } from 'wagmi';
import { CHAINS, ViaTestnet, EthereumSepolia } from '@/lib/wagmi/chains';

export const wagmiConfig: Config = createConfig({
  chains: CHAINS,
  transports: {
    [ViaTestnet.id]: http(),
    [EthereumSepolia.id]: http(),
  },
  connectors: [], // construct targeted injected connectors at connect time
  multiInjectedProviderDiscovery: false, // we manage providers via EIP-6963 + targeted connectors
});
