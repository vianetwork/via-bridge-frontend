import { sepolia as viemSepolia } from "viem/chains";
import { defineChain, isHash, type Chain } from "viem";
import { z } from "zod";

export const ViaTestnet = defineChain({
  id: 25223, // 0x6287
  name: "Via Network Sepolia",
  nativeCurrency: { name: "BTC", symbol: "BTC", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.testnet.vianetwork.xyz"] },
    public: { http: ["https://rpc.testnet.vianetwork.xyz"] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://explorer.testnet.vianetwork.xyz" },
  },
  testnet: true,
});

export const EthereumSepolia = defineChain({
  ...viemSepolia,
  rpcUrls: {
    default: {
      // Tenderly's public gateway answers Vault claim-event search over whole deployment range.
      // viem's default node refuses ranges over 1,000 blocks: it stays second, for reads when Tenderly fails.
      http: process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL
        ? [process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL]
        : ["https://sepolia.gateway.tenderly.co", ...viemSepolia.rpcUrls.default.http],
    },
  },
});

// Local Via node of regtest setup. Shares ViaTestnet's chain id: wagmi cannot hold both.
const ViaRegtest = defineChain({
  id: ViaTestnet.id,
  name: "Via Network",
  nativeCurrency: ViaTestnet.nativeCurrency,
  rpcUrls: { default: { http: ["http://0.0.0.0:3050"] } },
  blockExplorers: { default: { name: "Blockscout", url: "http://0.0.0.0:4000" } },
});

/** Network Route starts or ends on. `id` names it within build: testnet4 and regtest Via share one chain id. */
export type Network =
  | { id: string; type: "evm"; displayName: string; chain: Chain; icon?: string }
  | { id: string; type: "bitcoin"; displayName: string; explorer?: string; icon?: string };

const sepolia = {
  id: "ethereum:sepolia",
  type: "evm",
  displayName: EthereumSepolia.name,
  chain: EthereumSepolia,
  icon: "/logos/tokens/ethereum.png",
} as const;

/**
 * Networks of each build target: names, chains and explorers come only from here.
 * scripts/csp.mjs imports this file under plain Node: keep it free of "@/" imports and enums.
 */
export const NETWORKS = {
  testnet4: {
    via: { id: "via:testnet4", type: "evm", displayName: ViaTestnet.name, chain: ViaTestnet },
    ethereum: sepolia,
    bitcoin: {
      bridgeAddress: "tb1ppsy8j80jtns42rkpdsfcv25qfschqejxmk6datkvu236eekr4fms06wnz0",
      id: "bitcoin:testnet4",
      type: "bitcoin",
      displayName: "Bitcoin Testnet4",
      explorer: "https://mempool.space/testnet4/",
    },
  },
  regtest: {
    via: { id: "via:regtest", type: "evm", displayName: ViaRegtest.name, chain: ViaRegtest },
    ethereum: undefined,
    bitcoin: {
      bridgeAddress: undefined,
      id: "bitcoin:regtest",
      type: "bitcoin",
      displayName: "Bitcoin Regtest",
      explorer: "http://localhost:1880/",
    },
  },
} as const satisfies Record<
  "testnet4" | "regtest",
  { via: Network; ethereum: Network | undefined; bitcoin: Network & { bridgeAddress?: string } }
>;

export function chainsFor(
  network: (typeof NETWORKS)[keyof typeof NETWORKS],
): readonly [Chain, ...Chain[]] {
  return network.ethereum ? [network.via.chain, network.ethereum.chain] : [network.via.chain];
}

export const evmHash = z.string().refine((value) => isHash(value));
/** Bitcoin txid as 64 hex characters, either letter case. Byte order is explorer's. */
export const bitcoinTxid = z.hash("sha256");

/** `undefined` for network without explorer, or hash of another network: never link that leads nowhere. */
export function transactionExplorerUrl(
  network: Network | undefined,
  hash: string,
): string | undefined {
  if (!network) return undefined;
  const base =
    network.type === "evm" ? network.chain.blockExplorers?.default.url : network.explorer;
  const valid = network.type === "evm" ? isHash(hash) : bitcoinTxid.safeParse(hash).success;
  if (!base || !valid) return undefined;
  return new URL(`tx/${hash}`, base.endsWith("/") ? base : `${base}/`).href;
}
