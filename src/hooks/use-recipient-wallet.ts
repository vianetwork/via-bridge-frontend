import { useConnection } from "wagmi";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";

/** A cached address can still be present during a failed reconnect. */
export function useConnectedEvm() {
  const connection = useConnection();
  return connection.status === "connected" ? connection : undefined;
}

export type Mode = "via" | "bitcoin" | "ethereum";

/**
 * Wallet that offers Recipient. `address` is set only when it is usable as one:
 * Bitcoin address belongs to one network: wallet on another network offers none.
 */
export function useRecipientWallet(mode: Mode) {
  const evm = useConnectedEvm();
  const bitcoin = useBitcoinWallet();
  if (mode === "bitcoin") {
    return {
      connected: bitcoin.account !== null,
      correctNetwork: bitcoin.isCorrectNetwork,
      address: bitcoin.address,
      connect: () => bitcoin.connect.mutate(),
      switchNetwork: () => bitcoin.switchNetwork.mutate(),
    };
  }
  return {
    connected: !!evm,
    correctNetwork: true,
    address: evm?.address,
    connect: undefined,
    switchNetwork: undefined,
  };
}
