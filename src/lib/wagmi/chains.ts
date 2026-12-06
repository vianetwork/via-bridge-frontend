import { sepolia as viemSepolia } from "viem/chains";
import { defineChain } from 'viem';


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
