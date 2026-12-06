import { createConfig, http, type Config } from "wagmi";
import { walletConnect } from "wagmi/connectors";
import { EthereumSepolia, VIA_CHAIN, ViaTestnet } from "@/lib/wagmi/chains";
import { env } from "@/lib/env";

/** Via RPC of this build's network. Regtest shares chain id with testnet4 and must never reach public node. */
export const VIA_RPC_URL = VIA_CHAIN[env().NEXT_PUBLIC_NETWORK].rpcUrls.default.http[0];

/**
 * Browser wallets are found by wagmi through EIP-6963.
 * `ssr` keeps first render equal to exported HTML: browser wallet connections are restored after mount.
 */
export const wagmiConfig: Config = createConfig({
  // Wallet is told about this build's Via chain: on regtest it must not add public node under same chain id.
  chains: [VIA_CHAIN[env().NEXT_PUBLIC_NETWORK], EthereumSepolia],
  ssr: true,
  transports: {
    [ViaTestnet.id]: http(VIA_RPC_URL),
    [EthereumSepolia.id]: http(),
  },
  connectors: [],
});

/**
 * WalletConnect, created when person picks it. Not restored after reload: person picks it again.
 * As configured connector it would open its relay connection on every page load, and during build.
 */
export const walletConnectConnector = () =>
  walletConnect({
    projectId: env().NEXT_PUBLIC_WALLETCONNECT_ID,
    metadata: {
      name: "Via Bridge",
      description: "Bridge assets securely to the VIA network",
      url: window.location.origin,
      icons: [],
    },
    customStoragePrefix: "via",
  });
