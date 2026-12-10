"use client";

import type { PropsWithChildren } from "react";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConnectDialog } from "@/components/wallets/connect-dialog";
import { useBitcoinWalletEvents } from "@/hooks/use-bitcoin-wallet";
import { wagmiConfig } from "@/lib/wagmi/config";

const queryClient = new QueryClient();

function BitcoinWalletEvents() {
  useBitcoinWalletEvents();
  return null;
}

export function AppWagmiProvider({ children }: PropsWithChildren) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <BitcoinWalletEvents />
        {children}
        <ConnectDialog />
      </QueryClientProvider>
    </WagmiProvider>
  );
}
