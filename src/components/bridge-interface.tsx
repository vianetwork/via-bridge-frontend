"use client";

import { useConnectedEvm } from "@/hooks/use-recipient-wallet";
import { BridgeForm } from "@/components/bridge/bridge-form";
import { TransactionHistory } from "@/components/transaction-history";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";
import { useTransactionHistory } from "@/hooks/use-transaction-history";

export default function BridgeInterface() {
  const viaAddress = useConnectedEvm()?.address;
  const { address: bitcoinAddress } = useBitcoinWallet();
  const history = useTransactionHistory({
    kind: "bitcoin",
    bitcoinAddress,
    viaAddress,
  });

  return (
    <div className="w-full flex flex-col items-center pb-6">
      <BridgeForm />
      {(bitcoinAddress || viaAddress) && (
        <div className="w-full max-w-4xl sm:px-4 mt-1">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs px-4 sm:px-6 py-2">
            <TransactionHistory {...history} />
          </div>
        </div>
      )}
    </div>
  );
}
