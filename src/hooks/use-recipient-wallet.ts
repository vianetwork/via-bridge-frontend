import { useConnection } from "wagmi";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";

export type Mode = "via" | "bitcoin" | "ethereum";

/**
 * Wallet that offers Recipient. `address` is set only when it is usable as one:
 * Bitcoin address belongs to one network: wallet on another network offers none.
 */
export function useRecipientWallet(mode: Mode) {
  const evm = useConnection();
  const bitcoin = useBitcoinWallet();
  if (mode === "bitcoin") {
    return {
      connected: bitcoin.account !== null,
      correctNetwork: bitcoin.isCorrectNetwork,
      address: bitcoin.isCorrectNetwork ? bitcoin.account?.address : undefined,
      connect: () => bitcoin.connect.mutate(),
      switchNetwork: () => bitcoin.switchNetwork.mutate(),
    };
  }
  return {
    connected: evm.address !== undefined,
    correctNetwork: true,
    address: evm.address,
    connect: undefined,
    switchNetwork: undefined,
  };
}
