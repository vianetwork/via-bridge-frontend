import { createConfig, fallback, http, type Config } from "wagmi";
import { walletConnect } from "wagmi/connectors";
import { chainsFor } from "@/lib/networks";
import { NETWORK } from "@/services/config";
import { env } from "@/lib/env";

/** Via RPC of this build's network. Regtest shares chain id with testnet4 and must never reach public node. */
export const VIA_RPC_URL = NETWORK.via.chain.rpcUrls.default.http[0];

// Adapted from LI.FI widget: startup creates WalletConnect only in browser that used it: reconnect restores its session.
// Differs: wagmi's default storage key named (config not built yet), no lazy option, blocked storage means never used:
// https://github.com/lifinance/widget/blob/f4526cf386c3ea41d41c05eb8928de6c825d12c0/packages/widget-provider-ethereum/src/utils/createDefaultWagmiConfig.ts#L103-L113
const usedWalletConnect = () => {
  try {
    return (
      typeof window !== "undefined" &&
      window.localStorage.getItem("wagmi.recentConnectorId")?.includes("walletConnect") === true
    );
  } catch {
    return false;
  }
};

const chains = chainsFor(NETWORK);

/**
 * Browser wallets are found by wagmi through EIP-6963.
 * `ssr` keeps first render equal to exported HTML: browser wallet connections are restored after mount.
 */
export const wagmiConfig: Config = createConfig({
  // Wallet is told about this build's Via chain: on regtest it must not add public node under same chain id.
  chains,
  ssr: true,
  transports: Object.fromEntries(
    chains.map((chain) => {
      const urls = chain.rpcUrls.default.http;
      return [chain.id, urls.length === 1 ? http(urls[0]) : fallback(urls.map((url) => http(url)))];
    }),
  ),
  connectors: usedWalletConnect() ? [walletConnectConnector()] : [],
});

/**
 * WalletConnect, created when person picks it, or at startup for browser that used it before.
 * Created for everyone, it would load its modal and call WalletConnect hosts on every page load, and during build.
 */
export function walletConnectConnector() {
  return walletConnect({
    projectId: env().NEXT_PUBLIC_WALLETCONNECT_ID,
    metadata: {
      name: "Via Bridge",
      description: "Bridge assets securely to the VIA network",
      url: window.location.origin,
      icons: [],
    },
    customStoragePrefix: "via",
  });
}
