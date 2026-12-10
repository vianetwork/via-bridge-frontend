"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Clock } from "lucide-react";
import { useConnection } from "wagmi";
import { BridgeForm } from "@/components/bridge/bridge-form";
import { TransactionHistory } from "@/components/transaction-history";
import { Button } from "@/components/ui/button";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";
import { useTransactionHistory } from "@/hooks/use-transaction-history";

export default function BridgeInterface() {
  const [showTransactions, setShowTransactions] = useState(false);
  const { address: viaAddress } = useConnection();
  const { account } = useBitcoinWallet();
  const history = useTransactionHistory({
    kind: "bitcoin",
    bitcoinAddress: account?.address,
    viaAddress,
  });

  return (
    <div className="w-full flex flex-col items-center pb-6">
      <BridgeForm />
      {(account || viaAddress) && (
        <div className="w-full max-w-4xl px-4 mt-1">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs">
            <Button
              variant="ghost"
              className="flex items-center justify-between w-full py-4 px-6 text-sm font-medium"
              onClick={() => setShowTransactions(!showTransactions)}
            >
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                <span>Transaction History</span>
                {history.transactions.length > 0 && (
                  <span className="bg-primary/10 text-primary text-xs rounded-full px-2 py-0.5">
                    {history.transactions.length}
                  </span>
                )}
              </div>
              {showTransactions ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </Button>
            {showTransactions && (
              <div className="px-6 pb-6">
                <TransactionHistory
                  isLoading={history.isLoading}
                  isPartial={history.isPartial}
                  isUnavailable={history.isUnavailable}
                  onRefresh={history.refresh}
                  transactions={history.transactions}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
