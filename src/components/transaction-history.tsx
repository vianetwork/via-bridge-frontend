import { ExternalLink, Clock, CheckCircle, XCircle, RefreshCw, HelpCircle } from "lucide-react";
import { Fragment } from "react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import type { Transaction } from "@/services/api/transactions";

const PENDING = {
  Icon: Clock,
  iconClass: "text-gray-400",
  labelClass: "text-gray-400",
  label: "Pending:",
  text: "Transaction in mempool",
};
const PROCESSED = {
  Icon: CheckCircle,
  iconClass: "text-green-500",
  labelClass: "text-green-400",
  label: "Processed:",
  text: "Transaction completed successfully",
};

const LEGEND = [
  {
    title: "Deposit",
    rows: [
      PENDING,
      {
        Icon: Clock,
        iconClass: "text-yellow-500",
        labelClass: "text-yellow-400",
        label: "InProgress:",
        text: "Transaction in progress",
      },
      PROCESSED,
    ],
  },
  {
    title: "Withdraw",
    rows: [
      PENDING,
      {
        Icon: Clock,
        iconClass: "text-blue-500",
        labelClass: "text-blue-400",
        label: "ExecutedOnL2:",
        text: "Transaction executed on L2",
      },
      {
        Icon: Clock,
        iconClass: "text-yellow-500",
        labelClass: "text-yellow-400",
        label: "CommittedToL1:",
        text: "Committed to L1 blockchain",
      },
      {
        Icon: Clock,
        iconClass: "text-orange-500",
        labelClass: "text-orange-400",
        label: "ProvedOnL1:",
        text: "Proof verified on L1",
      },
      {
        Icon: Clock,
        iconClass: "text-purple-500",
        labelClass: "text-purple-400",
        label: "ExecutedOnL1:",
        text: "Executed on L1 blockchain",
      },
      {
        Icon: Clock,
        iconClass: "text-purple-500",
        labelClass: "text-purple-400",
        label: "Relayed:",
        text: "Delivered to the vault on Ethereum. Claim it to receive the funds",
      },
      PROCESSED,
    ],
  },
];

interface TransactionHistoryProps {
  isLoading?: boolean;
  /** Backend left out rows it sent in an unreadable shape. */
  isPartial?: boolean;
  /** Backend could not be read: an empty list would claim there is nothing. */
  isUnavailable?: boolean;
  onRefresh?: () => void;
  transactions: Transaction[];
}

export function TransactionHistory({
  isLoading = false,
  isPartial = false,
  isUnavailable = false,
  onRefresh,
  transactions,
}: TransactionHistoryProps) {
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
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              <span className="sr-only">Refresh</span>
            </Button>
          )}
          <div className="relative group">
            <HelpCircle className="h-5 w-5 text-gray-400 hover:text-gray-600 cursor-help" />
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 transform sm:left-auto sm:right-0 sm:translate-x-0 mb-2 px-3 py-2 text-xs text-white bg-gray-900 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 max-w-xs shadow-lg border border-gray-700 pointer-events-none">
              <div className="text-left space-y-1">
                {LEGEND.map(({ title, rows }) => (
                  <Fragment key={title}>
                    <div>
                      <span className="text-gray-300 font-bold">{title}</span>
                    </div>
                    {rows.map(({ Icon, iconClass, labelClass, label, text }) => (
                      <div key={label} className="flex items-center space-x-2">
                        <Icon className={`h-4 w-4 ${iconClass}`} />
                        <span className={labelClass}>{label}</span> {text}
                      </div>
                    ))}
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {(isPartial || isUnavailable) && transactions.length > 0 && (
        <p role="status" className="mb-2 text-xs text-amber-700">
          {isUnavailable
            ? "History could not be loaded. Only transfers sent from this browser are shown. Trying again."
            : "Some transactions could not be read and are not shown."}
        </p>
      )}
      {transactions.length === 0 ? (
        <div role="status" className="py-8 text-center text-sm text-muted-foreground">
          {(isUnavailable && "History could not be loaded. Trying again.") ||
            (isLoading && "Loading transactions...") ||
            (isPartial && "Transactions could not be read.") ||
            "No transactions yet"}
        </div>
      ) : (
        <div className="border rounded-md">
          <div className="h-[150px] overflow-y-auto pr-1">
            <div className="space-y-2 p-2">
              {transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-start justify-between rounded-md border p-3 text-sm"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {tx.status === "ExecutedOnL2" && <Clock className="h-4 w-4 text-blue-500" />}
                      {tx.status === "CommittedToL1" && (
                        <Clock className="h-4 w-4 text-yellow-500" />
                      )}
                      {tx.status === "ProvedOnL1" && <Clock className="h-4 w-4 text-orange-500" />}
                      {(tx.status === "ExecutedOnL1" || tx.status === "Relayed") && (
                        <Clock className="h-4 w-4 text-purple-500" />
                      )}
                      {tx.status === "InProgress" && <Clock className="h-4 w-4 text-amber-500" />}
                      {tx.status === "Pending" && <Clock className="h-4 w-4 text-gray-400" />}
                      {tx.status === "Processed" && (
                        <CheckCircle className="h-4 w-4 text-green-500" />
                      )}
                      {tx.status === "Failed" && <XCircle className="h-4 w-4 text-red-500" />}
                      {tx.status === "Unknown" && (
                        <HelpCircle
                          className="h-4 w-4 text-gray-400"
                          aria-label="Status not recognised"
                        />
                      )}

                      <span className="font-medium capitalize">
                        {tx.type} {tx.amount} {tx.symbol || "BTC"}
                      </span>
                      {tx.status === "Relayed" && (
                        <span className="text-xs text-purple-700">Relayed to vault</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {formatDistanceToNow(tx.timestamp, { addSuffix: true })}
                      </span>
                    </div>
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
