"use client";

import { useEffect } from "react";
import { useWalletStore } from "@/store/wallet-store";
import { getPreferredWeb3ProviderAsync } from "@/utils/ethereum-provider";
import { maskAddress, maskAddresses } from "@/utils";

// Listener releases of one effect run. Async setup may finish after cleanup: after dispose, setup registers nothing.
// Providers may call handlers snapshotted before removal: each handler checks active too.
// Throwing release must not keep others attached, nor throw into React's cleanup.
function listenerScope() {
  const releases: Array<() => void> = [];
  const scope = {
    active: true,
    add(release: () => void) {
      releases.push(release);
    },
    dispose() {
      scope.active = false;
      for (const release of releases.splice(0)) {
        try {
          release();
        } catch (error) {
          console.error("Failed to remove wallet listener:", error);
        }
      }
    },
  };
  return scope;
}

export function useWalletState() {
  const walletStore = useWalletStore();

  // Check network and connection status on mount
  useEffect(() => {
    async function checkConnections() {
      await walletStore.checkXverseConnection();
      await walletStore.checkMetamaskNetwork();
      // Ethereum bridge deposit depends on isCorrectL1Network to fetch L1 token balance.
      // Without this, users on eg., Ethereum/Sepolia already would see 0 balance until chainChanged fires.
      await walletStore.checkL1Network();
    }

    checkConnections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Set up Xverse wallet event listeners
  useEffect(() => {
    const scope = listenerScope();

    const setupXverseListeners = async () => {
      try {
        const { addListener } = await import("sats-connect");
        if (!scope.active) return;

        // Listen for network changes
        const handleNetworkChange = () => {
          if (!scope.active) return;
          console.log("Xverse network changed");
          walletStore.checkXverseConnection();
        };

        // Listen for connection status changes
        const handleConnectionChange = (connected: boolean) => {
          if (!scope.active) return;
          console.log("Xverse connection changed:", connected);
          if (connected) {
            walletStore.checkXverseConnection();
          } else {
            walletStore.resetXverse();
          }
        };

        // addListener returns its release callback. It throws when no Bitcoin provider is injected.
        scope.add(addListener({ eventName: "networkChange", cb: () => handleNetworkChange() }));
        scope.add(addListener({ eventName: "disconnect", cb: () => handleConnectionChange(false) }));
      } catch (error) {
        scope.dispose();
        console.error("Failed to set up Xverse event listeners:", error);
      }
    };

    setupXverseListeners();
    return scope.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for metmask account and network changes
  useEffect(() => {
    const scope = listenerScope();

    const setupProviderListener = async () => {
      if (typeof window == "undefined") return;

      const bestProvider = await getPreferredWeb3ProviderAsync();

      if (!scope.active) return;

      if (!bestProvider) {
        console.log('Wallet not available for account change monitoring');
        return;
      }

      const { provider } = bestProvider;
      const on = provider.on?.bind(provider);
      const removeListener = provider.removeListener?.bind(provider);
      // Without removal, listener would outlive this effect.
      if (!on || !removeListener) {
        console.warn("Wallet cannot remove event listeners; not monitoring account changes");
        return;
      }

      const handleAccountsChanged = (accounts: string[]) => {
        if (!scope.active) return;
        console.log('MetaMask accounts changed:', maskAddresses(accounts));

        if (accounts.length === 0) {
          console.log('MetaMask disconnected or locked');
          walletStore.disconnectMetamask();
        } else {
          console.log('Active account:', maskAddress(accounts[0]));

          walletStore.setViaAddress(accounts[0]);
          if (!walletStore.isMetamaskConnected) {
            walletStore.setIsMetamaskConnected(true);
          }

          walletStore.checkMetamaskNetwork();
        }
      };

      const handleChainChanged = async (chainId: string) => {
        if (!scope.active) return;
        console.log('MetaMask chain changed to:', chainId);
        // check if we're on the correct network
        await walletStore.checkMetamaskNetwork();
        await walletStore.checkL1Network();
      };

      // EIP-1193 removeListener matches handlers by identity.
      const subscribe = <A extends unknown[]>(event: string, handler: (...args: A) => void) => {
        on(event, handler);
        scope.add(() => removeListener(event, handler));
      };

      try {
        subscribe('accountsChanged', handleAccountsChanged);
        subscribe('chainChanged', handleChainChanged);
      } catch (error) {
        scope.dispose();
        throw error;
      }
    };

    setupProviderListener().catch(console.error);

    return scope.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    bitcoinAddress: walletStore.bitcoinAddress,
    bitcoinPublicKey: walletStore.bitcoinPublicKey,
    viaAddress: walletStore.viaAddress,
    isXverseConnected: walletStore.isXverseConnected,
    isMetamaskConnected: walletStore.isMetamaskConnected,
    isCorrectBitcoinNetwork: walletStore.isCorrectBitcoinNetwork,
    isCorrectViaNetwork: walletStore.isCorrectViaNetwork,
    isCorrectL1Network: walletStore.isCorrectL1Network,
    connectXverse: walletStore.connectXverse,
    disconnectXverse: walletStore.disconnectXverse,
    disconnectMetamask: walletStore.disconnectMetamask,
    switchNetwork: walletStore.switchNetwork,
  };
}
