import { create } from 'zustand';
import {BRIDGE_CONFIG, Layer} from '@/services/config';
import { createEvent } from "@/utils/events";
import { getPreferredWeb3ProviderAsync } from "@/utils/ethereum-provider";
import { WalletNotFoundError } from "@/utils/wallet-errors";
import { fetchUserTransactions, mapApiTransactionsToAppFormat, fetchEthUserTransactions, mapEthApiTransactionsToAppFormat } from "@/services/api";
import { maskAddress } from "@/utils";
import { resolveDisplayName, resolveIcon } from '@/utils/wallet-metadata';
import {injectedForProvider} from "@/lib/wagmi/connector";
import { requestWalletAccountSelection, setupAccountsChangedListener, cleanupAccountsChangedListener } from "@/utils/evm-account-selection";
import { GetCurrentRoute } from '@/services/bridge/routes';

// Create events for wallet state changes
export const walletEvents = {
  metamaskConnected: createEvent<void>('metamask-connected'),
  xverseConnected: createEvent<void>('xverse-connected'),
  networkChanged: createEvent<void>('network-changed'),
};

export type TransactionStatus =
  'Pending' |
  'InProgress' |
  'ExecutedOnL2' |
  'CommittedToL1' |
  'ProvedOnL1' |
  'ExecutedOnL1' |
  'Relayed' |
  'Processed' |
  'Failed'

export interface Transaction {
  id: string;
  type: 'deposit' | 'withdraw';
  amount: string;
  status: TransactionStatus;
  timestamp: number;
  txHash: string;
  l1ExplorerUrl?: string;
  l2ExplorerUrl?: string;
  symbol?: string;
  // Additional fields for pending withdrawals
  withdrawalId?: string; // nonce for claiming
  withdrawalShares?: string; // shares amount for claiming
  withdrawalRecipient?: string; // L1 recipient address for claiming
  withdrawalL1Vault?: string; // L1 vault address for claiming
  withdrawalPayloadHash?: string; // payload hash for checking readiness via MessageManager
}

// LocalStorage utility functions
const LOCALSTORAGE_KEY = 'wallet_local_transactions';

const loadLocalTransactionsFromStorage = (): Transaction[] => {
  if (typeof window === 'undefined') return [];

  try {
    const stored = localStorage.getItem(LOCALSTORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch (error) {
    console.error('Failed to load transactions from localStorage:', error);
    return [];
  }
};

const saveLocalTransactionsToStorage = (transactions: Transaction[]): void => {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(transactions));
  } catch (error) {
    console.error('Failed to save transactions to localStorage:', error);
  }
};

const removeTransactionsFromStorage = (txHashes: string[]): void => {
  if (typeof window === 'undefined') return;

  try {
    const stored = loadLocalTransactionsFromStorage();
    const filtered = stored.filter(tx => !txHashes.includes(tx.txHash));
    saveLocalTransactionsToStorage(filtered);
  } catch (error) {
    console.error('Failed to remove transactions from localStorage:', error);
  }
};

// API now lists these transactions: drop their optimistic local copies from storage and store.
function dropConfirmedLocalTransactions(confirmed: Transaction[]): void {
  const hashes = confirmed.map(tx => tx.txHash);
  if (hashes.length === 0) return;
  removeTransactionsFromStorage(hashes);
  const confirmedHashes = new Set(hashes);
  useWalletStore.setState(state => ({
    localTransactions: state.localTransactions.filter(tx => !confirmedHashes.has(tx.txHash)),
  }));
}

// A transaction without a symbol is BTC: the Bitcoin page predates symbols.
function filterByBridgeType(transactions: Transaction[], type?: 'BTC' | 'ETH'): Transaction[] {
  if (type === 'BTC') return transactions.filter(tx => (tx.symbol || 'BTC') === 'BTC');
  if (type === 'ETH') return transactions.filter(tx => (tx.symbol || 'BTC') !== 'BTC');
  return transactions;
}

interface WalletState {
  bitcoinAddress: string | null;
  bitcoinPublicKey: string | null;
  viaAddress: string | null;
  isXverseConnected: boolean;
  isMetamaskConnected: boolean;
  isCorrectBitcoinNetwork: boolean;
  isCorrectViaNetwork: boolean;
  isCorrectL1Network: boolean;
  btcTransactions: Transaction[];
  ethTransactions: Transaction[];
  isLoadingTransactions: boolean;
  localTransactions: Transaction[];

  // Multi wallet support
  availableWallets: Array<{ name: string, rdns: string, icon?: string }>;
  selectedWallet: string | null; // rdns of selected wallet

  // Actions
  setViaAddress: (address: string | null) => void;
  setIsMetamaskConnected: (connected: boolean) => void;
  setIsCorrectViaNetwork: (correct: boolean) => void;
  fetchTransactions: () => Promise<void>; // Deprecated or wrapper
  fetchBtcTransactions: () => Promise<void>;
  fetchEthTransactions: () => Promise<void>;

  addLocalTransaction: (tx: Omit<Transaction, 'id' | 'timestamp'>) => void;
  mergeTransactions: (apiTransactions: Transaction[], type?: 'BTC' | 'ETH') => Transaction[];
  loadLocalTransactions: () => void;

  setSelectedWallet: (rdns: string) => void;

  // Wallet operations
  connectXverse: () => Promise<boolean>;
  disconnectXverse: () => void;
  resetXverse: () => void;
  disconnectMetamask: () => void;
  switchNetwork: (layer: Layer) => Promise<boolean | void>;
  connectWallet: (rdns: string) => Promise<boolean>;
  refreshAvailableWallets: () => void;

  // Helper methods
  checkXverseConnection: () => Promise<void>;
  checkMetamaskNetwork: () => Promise<boolean | void>;
  checkL1Network: () => Promise<void>;
}

// Connect and disconnect start new wallet session.
// Checks await wallet RPCs. Check that awaited across session change commits nothing: its answer is about old wallet.
let xverseSession = 0;
let evmSession = 0;

function sessionCommit(set: (state: Partial<WalletState>) => void, current: () => number) {
  const session = current();
  return (state: Partial<WalletState>) => {
    if (session === current()) set(state);
  };
}

export const useWalletStore = create<WalletState>((set, get) => ({
  // State
  bitcoinAddress: null,
  bitcoinPublicKey: null,
  viaAddress: null,
  isXverseConnected: false,
  isMetamaskConnected: false,
  isCorrectBitcoinNetwork: false,
  isCorrectViaNetwork: false,
  isCorrectL1Network: false,
  btcTransactions: [],
  ethTransactions: [],
  isLoadingTransactions: false,
  localTransactions: [],

  availableWallets: [],
  selectedWallet: null,

  // Setters
  setViaAddress: (address) => set({ viaAddress: address }),
  setIsMetamaskConnected: (connected) => set({ isMetamaskConnected: connected }),
  setIsCorrectViaNetwork: (correct) => set({ isCorrectViaNetwork: correct }),

  setSelectedWallet: (rdns) => {
    if (get().selectedWallet !== rdns) set({ selectedWallet: rdns });
  },
  // Enhanced local transaction methods with localStorage
  addLocalTransaction: (tx) => {
    const newTransaction: Transaction = {
      ...tx,
      id: tx.txHash,
      timestamp: Date.now(),
    };

    set(state => {
      const updatedLocalTransactions = [newTransaction, ...state.localTransactions];

      // Save to localStorage
      saveLocalTransactionsToStorage(updatedLocalTransactions);

      const isBTC = tx.symbol === 'BTC';

      return {
        localTransactions: updatedLocalTransactions,
        // Optimistically update the relevant list too
        btcTransactions: isBTC ? [newTransaction, ...state.btcTransactions] : state.btcTransactions,
        ethTransactions: !isBTC ? [newTransaction, ...state.ethTransactions] : state.ethTransactions
      };
    });
  },

  loadLocalTransactions: () => {
    const localTransactions = loadLocalTransactionsFromStorage();
    set({ localTransactions });
  },

  mergeTransactions: (apiTransactions, type) => {
    const { localTransactions } = get();

    // Strictly filter local transactions based on type
    // For BTC: only include transactions with symbol === 'BTC'
    // For ETH: only include transactions with symbol !== 'BTC' (ETH, USDC, USDT, etc.)
    const relevantLocalTxs = filterByBridgeType(localTransactions, type);

    // Filter out local transactions that are now in the API response
    const apiTxHashes = apiTransactions.map(tx => tx.txHash);
    const remainingLocalTxs = relevantLocalTxs.filter(tx => !apiTxHashes.includes(tx.txHash));

    // Merge and sort all transactions, ensuring type consistency
    const merged = [...apiTransactions, ...remainingLocalTxs];
    
    // Final filter to ensure type consistency (double-check)
    const filtered = filterByBridgeType(merged, type);
    
    return filtered.sort((a, b) => b.timestamp - a.timestamp);
  },

  // Deprecated parent fetcher
  fetchTransactions: async () => {
    await Promise.all([
      get().fetchBtcTransactions(),
      get().fetchEthTransactions()
    ]);
  },

  fetchBtcTransactions: async () => {
    const { bitcoinAddress, viaAddress } = get();
    if (!bitcoinAddress || !viaAddress) {
      set({ btcTransactions: [] });
      return;
    }

    try {
      set({ isLoadingTransactions: true });
      const apiTransactions = await fetchUserTransactions(bitcoinAddress, viaAddress);
      const formattedTransactions = mapApiTransactionsToAppFormat(apiTransactions)
        .map(tx => ({ ...tx, symbol: 'BTC' }));

      const merged = get().mergeTransactions(formattedTransactions, 'BTC');
      // Ensure only BTC transactions are stored
      const btcOnly = merged.filter(tx => (tx.symbol || 'BTC') === 'BTC');
      set({ btcTransactions: btcOnly });

      dropConfirmedLocalTransactions(formattedTransactions);

    } catch (e) {
      console.error("Error fetching BTC transactions", e);
    } finally {
      set({ isLoadingTransactions: false });
    }
  },

  fetchEthTransactions: async () => {
    // One EVM account serves both networks: L2 address is also L1 address.
    const { viaAddress } = get();
    if (!viaAddress) {
      set({ ethTransactions: [] });
      return;
    }

    try {
      set({ isLoadingTransactions: true });
      const apiTransactions = await fetchEthUserTransactions(viaAddress, viaAddress);
      const formattedTransactions = mapEthApiTransactionsToAppFormat(apiTransactions);

      const merged = get().mergeTransactions(formattedTransactions, 'ETH');
      // Ensure only non-BTC transactions are stored (ETH, USDC, USDT, etc.)
      const ethOnly = merged.filter(tx => (tx.symbol || 'BTC') !== 'BTC');
      set({ ethTransactions: ethOnly });

      dropConfirmedLocalTransactions(formattedTransactions);
    } catch (e) {
      console.error("Error fetching ETH transactions", e);
    } finally {
      set({ isLoadingTransactions: false });
    }
  },

  // Wallet operations
  connectXverse: async () => {
    try {
      console.log("🔹 Connecting to Xverse wallet...");

      const { request, RpcErrorCode, AddressPurpose } = await import("sats-connect");

      const response = await request("wallet_connect", {
        addresses: [AddressPurpose.Payment, AddressPurpose.Ordinals],
        message: "Connect to Via Bridge app",
      });

      if (response.status !== "success") {
        if (response.error.code === RpcErrorCode.USER_REJECTION) {
          console.log("Connection rejected by user");
          return false;
        }
        throw new Error(`Connection failed: ${response.error.message || "Unknown error"}`);
      }

      const addresses = response.result.addresses;
      if (addresses.length === 0) {
        throw new Error("No addresses returned from wallet");
      }

      xverseSession++;
      set({
        bitcoinAddress: addresses[0].address,
        bitcoinPublicKey: addresses[0].publicKey,
        isXverseConnected: true
      });

      // Check network after connection
      await get().checkXverseConnection();

      // Load local transactions after connecting
      get().loadLocalTransactions();

      console.log("✅ Xverse wallet connected, addresses:", addresses);
      walletEvents.xverseConnected.emit();
      return true;
    } catch (error) {
      console.error("Xverse connection error:", error);
      throw error;
    }
  },

  disconnectXverse: async () => {
    try {
      const { request } = await import("sats-connect");
      await request("wallet_disconnect", null);
    } catch (error) {
      console.error("Xverse disconnect error:", error);
    } finally {
      get().resetXverse();
    }
  },

  resetXverse: () => {
    xverseSession++;
    set({
      bitcoinAddress: null,
      bitcoinPublicKey: null,
      isXverseConnected: false,
      isCorrectBitcoinNetwork: false
    });
  },

  disconnectMetamask: () => {
    // Clean up the accountsChanged listener
    cleanupAccountsChangedListener();

    evmSession++;
    set({
      viaAddress: null,
      isMetamaskConnected: false,
      isCorrectViaNetwork: false
    });
  },

  switchNetwork: async (layer: Layer) => {
    try {
      const { isXverseConnected, isMetamaskConnected } = get();

      switch (layer) {
        case Layer.L1:
          if (!isXverseConnected) {
            console.warn("Cannot switch L1 network: Xverse wallet not connected");
            return false;
          }
          try {
            const { request } = await import('sats-connect');
            const targetName = BRIDGE_CONFIG.defaultNetwork === 'testnet4' ? 'Testnet4' : 'Regtest';

            const res = (await request('wallet_changeNetwork', {
              name: targetName,
            } as any)) as any;

            if (res?.status !== 'success') return false;

            await get().checkXverseConnection();
            walletEvents.networkChanged.emit();
            return true;
          } catch (e) {
            console.error('Failed to switch Bitcoin network', e);
            return false;
          }

        case Layer.L2:
          if (isMetamaskConnected) {
            const { wagmiConfig } = await import('@/lib/wagmi/config');
            const { getConnections, getConnection, switchChain, getChainId  } = await import('@wagmi/core');
            const { VIA_NETWORK_CONFIG, BRIDGE_CONFIG } = await import("@/services/config");

            const targetChainId = wagmiConfig.chains[0]?.id;
            if (!targetChainId) throw new Error('No chains configured in wagmiConfig');

            const connections = getConnections(wagmiConfig);
            const accountConn = getConnection(wagmiConfig);
            const activeConnector = accountConn?.connector ?? connections[0]?.connector;

            let switchOk = true;
            try {
              if (activeConnector) {
                await switchChain(wagmiConfig, {
                  chainId: targetChainId,
                  connector: activeConnector,
                  addEthereumChainParameter: {
                    chainName: wagmiConfig.chains[0]?.name ?? VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork].chainName,
                    nativeCurrency: VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork].nativeCurrency,
                    rpcUrls: VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork].rpcUrls,
                    blockExplorerUrls: VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork].blockExplorerUrls,
                  },
                });
                switchOk = true;
              }
            } catch (err) {
              console.error('SwitchChain failed, trying fallback:', err);
              // Fallback: use direct EIP-1193 provider methods
              const { addAndSwitchToViaChain } = await import("@/lib/wagmi/add-and-switch-to-via-chain");
              switchOk = await addAndSwitchToViaChain(activeConnector);
            }

               //  Verify connected chain matches target (avoid false positives)
            try {
              const currentId = getChainId(wagmiConfig);
              switchOk = switchOk && currentId === targetChainId;
            } catch {
              // ignore
            }

            set({ isCorrectViaNetwork: switchOk });
            walletEvents.networkChanged.emit();
            return switchOk;
           }
          break;
      }
    } catch (error) {
      console.error("Network switch error:", error);
      walletEvents.networkChanged.emit();
      return false;
    }
  },

  connectWallet: async (rdns: string) => {
    try {
    console.log(`Connecting to wallet with rdns: ${rdns}`);
    const {eip6963Store} = await import("@/utils/eip6963-provider");
    const providerDetail = eip6963Store.getProviderByRdns(rdns);
    if (!providerDetail) throw new WalletNotFoundError(rdns);

    // Request account selection to let a user pick their account
    // This fixes Metamask always connecting to the first account
    console.log("Requesting account selection...");
    const selectedAccount = await requestWalletAccountSelection(providerDetail.provider);
    if (selectedAccount === null) {
      console.log('User cancelled account selection');
      return false;
    }

    // If the selected account is undefined, the wallet doesn't support it and we continue normally
    if (selectedAccount) {
      console.log('User selected account', maskAddress(selectedAccount));
    }

    // Build a targeted wagmi injected connector for this provider (uses top-level import)
     const connector = injectedForProvider(providerDetail);
 
    // connect via wagmi core using local config
     const {connect, switchChain, getConnection, getConnections} = await import('@wagmi/core');
     const {wagmiConfig} = await import('@/lib/wagmi/config');
     const {VIA_NETWORK_CONFIG} = await import("@/services/config");
 
     // Derive the configured chain dynamically (ViaTestnet)
     const targetChainId = wagmiConfig.chains[0]?.id;
     if (!targetChainId) throw new Error('No chains configured in wagmiConfig');
 
      await connect(wagmiConfig, {connector});
      // if the chain is not present, pass the EIP-3085 params so the waallet can add it
      let switchOk = true;
      try {
        const addParams = VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork];
        await switchChain(wagmiConfig, {
          chainId: targetChainId,
          addEthereumChainParameter: {
            // prefer wagmi chain label. Fallback to config
            chainName: wagmiConfig.chains[0]?.name || addParams.chainName,
            nativeCurrency: addParams.nativeCurrency,
            rpcUrls: addParams.rpcUrls,
            blockExplorerUrls: addParams.blockExplorerUrls,
          },
        });
      } catch (err) {
        console.error('SwitchChain failed for injected provider (add/switch Via), trying fallback:', err);
        const { addAndSwitchToViaChain } = await import('@/lib/wagmi/add-and-switch-to-via-chain');
        const connections = getConnections(wagmiConfig);
        const accountConn = getConnection(wagmiConfig);
        const activeConnector = accountConn?.connector ?? connections[0]?.connector;
        switchOk = await addAndSwitchToViaChain(activeConnector);
      }

    // Read the account and sync store
    const account = getConnection(wagmiConfig);
    const address = account?.address as string | undefined;

    evmSession++;
    set({
      viaAddress: address ?? null,
      isMetamaskConnected: !!address,
    });
    get().setSelectedWallet(rdns);

    // Already switched chain via wagmi, mark as correct
    set({isCorrectViaNetwork: switchOk});

    // Set up accountsChanged listener to keep the app in sync when a user switches accounts
    setupAccountsChangedListener(providerDetail.provider, providerDetail.info.name, (newAddress) => {
      const state = useWalletStore.getState();
      state.setViaAddress(newAddress);
      state.setIsMetamaskConnected(!!newAddress);
    });

    console.log(`Wallet ${providerDetail.info.name} connected address`, maskAddress(address || ''));
    walletEvents.metamaskConnected.emit();
    return !!address;
  } catch (error: any) {
    const USER_REJECTION_ERROR_CODE = 4001;
    if (error.code ==USER_REJECTION_ERROR_CODE) {
      console.log("Connection rejected by user");
      return false;
    }
    console.error(`Wallet connection error for ${rdns}:`, error);
    throw error;
  }
},

  refreshAvailableWallets: () => {
  try {
    console.log("🔄 Refreshing available wallets...");
    import("@/utils/eip6963-provider")
      .then(({ eip6963Store }) => {
        const providers = eip6963Store.getAllWalletProviders();
        // Normalize and sort by rdns
        const wallets = providers.map((provider: EIP6963ProviderDetail) => ({
          name: resolveDisplayName(provider),
          rdns: provider.info.rdns,
          icon: resolveIcon(provider),
        })).sort((a, b) => a.rdns.localeCompare(b.rdns));

        // skip update if nothing changed
        const prev = get().availableWallets;
        const same = prev.length === wallets.length && prev.every((w, i) =>
          w.rdns === wallets[i].rdns && w.name === wallets[i].name && w.icon === wallets[i].icon
        );
        if (same) return;

          set({ availableWallets: wallets });
          console.log(`✅ Found ${wallets.length} available wallets:`, wallets);
        })
        .catch((error: any) => {
          console.error("Error refreshing available wallets:", error);
          // Don't throw, just log the error and continue with empty array
          set({ availableWallets: [] });
        });
    } catch (error: any) {
      console.error("Error refreshing available wallets:", error);
      // Don't throw, just log the error and continue with empty array
      set({ availableWallets: [] });
    }
  },

  // Helper methods
  checkXverseConnection: async () => {
    const commit = sessionCommit(set, () => xverseSession);
    try {
      const { request, AddressPurpose } = await import("sats-connect");

      const res = await request('wallet_getNetwork', null) as any;
      if (res?.status !== "success") {
        commit({ isXverseConnected: false });
        return;
      }

      // Check if connected to the correct network
      const { BRIDGE_CONFIG } = await import("@/services/config");
      const expectedNetwork = BRIDGE_CONFIG.defaultNetwork;
      // Xverse may report the test network as "Signet" while our config uses Testnet 4
      // Normalize both wallet responses and config
      const normalize = (name?: string): string => {
        const n = (name || "").toLowerCase();
        return n === "signet" ? "testnet4" : n;
      };
      const connectedNetwork = normalize(res.result?.bitcoin?.name);
      const isCorrect = normalize(expectedNetwork) === connectedNetwork;

      commit({ isCorrectBitcoinNetwork: isCorrect });

      const response = await request("getAddresses", {
        purposes: [AddressPurpose.Payment],
      });

      if (response.status === "success") {
        const connectedPaymentAddress = response.result.addresses.find(
          (address) => address.purpose === AddressPurpose.Payment
        );

        if (connectedPaymentAddress) {
          commit({
            bitcoinAddress: connectedPaymentAddress.address,
            bitcoinPublicKey: connectedPaymentAddress.publicKey,
            isXverseConnected: true
          });

          // Load local transactions when the wallet is already connected
          get().loadLocalTransactions();
        }
      }
    } catch (error) {
      console.log(`Error to check Xverse connection ${error}`);
      // Silently handle error - wallet is not connected
      commit({ isXverseConnected: false });
    }
  },

  checkMetamaskNetwork: async () => {
    const commit = sessionCommit(set, () => evmSession);
    try {
      const bestProvider = await getPreferredWeb3ProviderAsync();
      if (!bestProvider) {
        console.warn("Wallet provider not found");
        return;
      }

      const { VIA_NETWORK_CONFIG, BRIDGE_CONFIG } = await import("@/services/config");
      const expectedChainId = VIA_NETWORK_CONFIG[BRIDGE_CONFIG.defaultNetwork].chainId;
      const chainId = await bestProvider.provider.request({ method: 'eth_chainId' }) as string;
      const isCorrect = chainId === expectedChainId;

      commit({ isCorrectViaNetwork: isCorrect });

      // AUTO-SWITCH REMOVED: Do not force switch here. Let the UI handle "Wrong Network" state.
    } catch (error) {
      console.error("Error checking wallet network:", error);
    }
  },

  checkL1Network: async () => {
    const commit = sessionCommit(set, () => evmSession);
    try {
      const bestProvider = await getPreferredWeb3ProviderAsync();
      if (!bestProvider) return;

      const route = GetCurrentRoute('deposit', 'ethereum');
      const expectedChainIdNum = route.fromNetwork.chainId;
      if (!expectedChainIdNum) {
        commit({ isCorrectL1Network: false });
        return;
      }
      const expectedChainId = `0x${expectedChainIdNum.toString(16)}`;
      const chainId = await bestProvider.provider.request({ method: 'eth_chainId' }) as string;
      const isCorrect = chainId.toLowerCase() === expectedChainId.toLowerCase();

      commit({ isCorrectL1Network: isCorrect });
    } catch (error) {
      console.error("Error checking L1 network:", error);
    }
  },
}));
