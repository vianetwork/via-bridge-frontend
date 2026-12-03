
import { Fragment } from "react";
import { ExternalLink, Clock, CheckCircle, XCircle, RefreshCw, HelpCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Transaction } from "@/store/wallet-store"; // Import Transaction type

const PENDING = { status: "Pending", description: "Transaction in mempool", Icon: Clock, iconClass: "text-gray-400", labelClass: "text-gray-400" };
const PROCESSED = { status: "Processed", description: "Transaction completed successfully", Icon: CheckCircle, iconClass: "text-green-500", labelClass: "text-green-400" };
// Relay event cannot show whether receiver has claimed since.
const RELAYED = { status: "Relayed", description: "Relayed, claim not verified", Icon: Clock, iconClass: "text-purple-500", labelClass: "text-purple-400" };

const STATUS_LEGEND = [
  {
    title: "Deposit",
    rows: [
      PENDING,
      { status: "InProgress", description: "Transaction in progress", Icon: Clock, iconClass: "text-yellow-500", labelClass: "text-yellow-400" },
      PROCESSED,
    ],
  },
  {
    title: "Withdraw",
    rows: [
      PENDING,
      { status: "ExecutedOnL2", description: "Transaction executed on L2", Icon: Clock, iconClass: "text-blue-500", labelClass: "text-blue-400" },
      { status: "CommittedToL1", description: "Committed to L1 blockchain", Icon: Clock, iconClass: "text-yellow-500", labelClass: "text-yellow-400" },
      { status: "ProvedOnL1", description: "Proof verified on L1", Icon: Clock, iconClass: "text-orange-500", labelClass: "text-orange-400" },
      { status: "ExecutedOnL1", description: "Executed on L1 blockchain", Icon: Clock, iconClass: "text-purple-500", labelClass: "text-purple-400" },
      RELAYED,
      PROCESSED,
    ],
  },
];

interface TransactionHistoryProps {
  isLoading?: boolean;
  onRefresh?: () => void;
  transactions: Transaction[]; // Pass directly
  excludeSymbol?: string; // Optional: exclude transactions with this symbol (e.g., 'BTC' to exclude Bitcoin transactions)
}

export function TransactionHistory({ isLoading = false, onRefresh, transactions, excludeSymbol }: TransactionHistoryProps) {
  // Filter out transactions by symbol if specified (e.g., exclude BTC from ETH bridge)
  const filteredTransactions = excludeSymbol
    ? transactions.filter(tx => (tx.symbol || 'BTC') !== excludeSymbol)
    : transactions;


  return (
    <div className="w-full">
      <div className="flex justify-between items-center mb-2">
        <h3 className="text-sm font-medium">Recent Transactions</h3>
        <div className="flex items-center space-x-2">
          {onRefresh && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRefresh}
              disabled={isLoading}
              className="h-8 w-8 p-0"
              aria-label="Refresh transactions"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </Button>
          )}
          <div className="relative group">
            <HelpCircle className="h-5 w-5 text-gray-400 hover:text-gray-600 cursor-help" />
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 transform sm:left-auto sm:right-0 sm:translate-x-0 mb-2 px-3 py-2 text-xs text-white bg-gray-900 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 max-w-xs shadow-lg border border-gray-700 pointer-events-none">
              <div className="text-left space-y-1">
                {STATUS_LEGEND.map(({ title, rows }) => (
                  <Fragment key={title}>
                    <div><span className="text-gray-300 font-bold">{title}</span></div>
                    {rows.map(({ status, description, Icon, iconClass, labelClass }) => (
                      <div key={status} className="flex items-center space-x-2">
                        <Icon className={`h-4 w-4 ${iconClass}`} />
                        <span className={labelClass}>{status}:</span> {description}
                      </div>
                    ))}
                  </Fragment>
                ))}
              </div>
            </div>
          </div>

        </div>
      </div>

      {filteredTransactions.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted-foreground">
          {isLoading ? "Loading transactions..." : "No transactions yet"}
        </div>
      ) : (
        <div className="border rounded-md">
          <div className="h-[150px] overflow-y-auto pr-1">
            <div className="space-y-2 p-2">
              {filteredTransactions.map((tx) => (
                <div key={tx.id} className="flex items-start justify-between rounded-md border p-3 text-sm">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {tx.status === 'ExecutedOnL2' && <Clock className="h-4 w-4 text-blue-500" />}
                      {tx.status === 'CommittedToL1' && <Clock className="h-4 w-4 text-yellow-500" />}
                      {tx.status === 'ProvedOnL1' && <Clock className="h-4 w-4 text-orange-500" />}
                      {tx.status === 'ExecutedOnL1' && <Clock className="h-4 w-4 text-purple-500" />}
                      {tx.status === 'Relayed' && <RELAYED.Icon aria-hidden="true" className={`h-4 w-4 ${RELAYED.iconClass}`} />}
                      {tx.status === 'InProgress' && <Clock className="h-4 w-4 text-amber-500" />}
                      {tx.status === 'Pending' && <Clock className="h-4 w-4 text-gray-400" />}
                      {tx.status === 'Processed' && <CheckCircle className="h-4 w-4 text-green-500" />}
                      {tx.status === 'Failed' && <XCircle className="h-4 w-4 text-red-500" />}

                      <span className="font-medium capitalize">{tx.type} {tx.amount} {tx.symbol || 'BTC'}</span>
                      <span className="text-xs text-muted-foreground">
                        {formatDistanceToNow(tx.timestamp, { addSuffix: true })}
                      </span>
                    </div>
                    {tx.status === 'Relayed' && <p className={`text-xs ${RELAYED.labelClass}`}>{RELAYED.description}</p>}
                    {/* L1/L2 Explorer Links */}
                    <div className="flex items-center gap-3 mt-2">
                      {tx.l1ExplorerUrl && (
                        <a
                          href={tx.l1ExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 transition-colors"
                        >
                          <ExternalLink className="h-3 w-3" />
                          L1 Explorer
                        </a>
                      )}
                      {tx.l2ExplorerUrl && (
                        <a
                          href={tx.l2ExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-800 transition-colors"
                        >
                          <ExternalLink className="h-3 w-3" />
                          L2 Explorer
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
