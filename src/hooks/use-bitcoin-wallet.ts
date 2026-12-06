"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { addListener, AddressPurpose, BitcoinNetworkType, isProviderInstalled } from "sats-connect";
import { BitcoinNetwork } from "@/services/bitcoin/types";
import { askXverse, readBitcoinAccount, XVERSE } from "@/services/bitcoin/xverse";
import { BRIDGE_CONFIG } from "@/services/config";
import { isCancelled } from "@/utils/errors";

const ACCOUNT_KEY = ["bitcoin-wallet", XVERSE] as const;
const EVENTS = ["accountChange", "networkChange", "disconnect"] as const;

const EXPECTED_NETWORK: Record<BitcoinNetwork, BitcoinNetworkType> = {
  [BitcoinNetwork.MAINNET]: BitcoinNetworkType.Mainnet,
  [BitcoinNetwork.TESTNET]: BitcoinNetworkType.Testnet4,
  [BitcoinNetwork.REGTEST]: BitcoinNetworkType.Regtest,
};

/** Drops what is known about wallet and reads it again. Answer already on its way is discarded. */
const reread = (queryClient: QueryClient) => queryClient.resetQueries({ queryKey: ACCOUNT_KEY });

/**
 * Re-reads wallet whenever it reports change. Event's payload is not used.
 * Mount once, near root.
 */
export function useBitcoinWalletEvents(): void {
  const queryClient = useQueryClient();
  // Xverse may be installed after page loaded. Connecting then changes this value and binds listeners.
  // Previous answer is kept while wallet is read again: each event would otherwise release and bind listeners twice.
  const account = useQuery({
    queryKey: ACCOUNT_KEY,
    queryFn: readBitcoinAccount,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    placeholderData: (previous) => previous,
  });
  const connected = account.data != null;
  useEffect(() => {
    if (!isProviderInstalled(XVERSE)) return;
    const releases: (() => void)[] = [];
    try {
      for (const eventName of EVENTS) releases.push(addListener({ eventName, cb: () => void reread(queryClient) }, XVERSE));
    } catch (error) {
      console.warn("Xverse events are unavailable", error);
    }
    return () => releases.forEach((release) => release());
  }, [queryClient, connected]);
}

export function useBitcoinWallet() {
  const queryClient = useQueryClient();
  const settled = {
    onSettled: () => reread(queryClient),
    onError: (error: Error) => {
      if (!isCancelled(error)) toast.error("Xverse", { description: error.message });
    },
  };
  const account = useQuery({ queryKey: ACCOUNT_KEY, queryFn: readBitcoinAccount, staleTime: Number.POSITIVE_INFINITY, retry: false });
  const connect = useMutation({
    mutationFn: () => askXverse("wallet_connect", { addresses: [AddressPurpose.Payment], message: "Connect to Via Bridge" }),
    ...settled,
  });
  const disconnect = useMutation({ mutationFn: () => askXverse("wallet_disconnect", null), ...settled });
  const switchNetwork = useMutation({
    mutationFn: () => askXverse("wallet_changeNetwork", { name: EXPECTED_NETWORK[BRIDGE_CONFIG.defaultNetwork] }),
    ...settled,
  });

  // Failed re-read leaves account unknown: older answer is not shown as current.
  const current = account.isError ? null : (account.data ?? null);
  const network = current?.network;
  return {
    account: current,
    isLoading: account.isPending,
    // Xverse has reported Testnet4 as Signet. Kept until check with current Xverse build shows it no longer does.
    isCorrectNetwork: network === EXPECTED_NETWORK[BRIDGE_CONFIG.defaultNetwork] || (network === BitcoinNetworkType.Signet && BRIDGE_CONFIG.defaultNetwork === BitcoinNetwork.TESTNET),
    connect,
    disconnect,
    switchNetwork,
  };
}
