import {
  ExternalLink,
  ChevronDown,
  Clock,
  CheckCircle,
  XCircle,
  RefreshCw,
  HelpCircle,
} from "lucide-react";
import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { isBitcoinTransaction } from "@/store/transaction-store";
import type { Transaction } from "@/services/api/transactions";

const STATUS = {
  Pending: ["Pending", Clock, "text-gray-500"],
  InProgress: ["In progress", Clock, "text-amber-600"],
  ExecutedOnL2: ["Executed on L2", Clock, "text-blue-600"],
  CommittedToL1: ["Committed to L1", Clock, "text-yellow-600"],
  ProvedOnL1: ["Proved on L1", Clock, "text-orange-600"],
  ExecutedOnL1: ["Executed on L1", Clock, "text-purple-600"],
  Relayed: ["Relayed to vault", Clock, "text-purple-600"],
  Processed: ["Processed", CheckCircle, "text-green-600"],
  Failed: ["Failed", XCircle, "text-red-600"],
  Unknown: ["Status not recognised", HelpCircle, "text-gray-500"],
} as const;

function RowStatus({ status }: Pick<Transaction, "status">) {
  const [label, Icon, color] = STATUS[status];
  return (
    <span className="flex items-center gap-1 text-xs">
      <Icon className={`size-4 ${color}`} />
      {label}
    </span>
  );
}

interface TransactionHistoryProps {
  isLoading?: boolean;
  /** Backend left out rows it sent in an unreadable shape. */
  isPartial?: boolean;
  /** Backend could not be read: an empty list would claim there is nothing. */
  isUnavailable?: boolean;
  refresh?: () => void;
  transactions: Transaction[];
}

export function TransactionHistory(props: TransactionHistoryProps) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group/history w-full"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer items-center gap-2 py-3 text-sm font-medium">
        <Clock className="size-4" />
        Transaction History
        {props.transactions.length > 0 && (
          <span className="bg-primary/10 text-primary text-xs rounded-full px-2 py-0.5">
            {props.transactions.length}
          </span>
        )}
        <ChevronDown className="ml-auto size-4 group-open/history:rotate-180" />
      </summary>
      {open && <HistoryBody {...props} />}
    </details>
  );
}

function HistoryBody({
  isLoading = false,
  isPartial = false,
  isUnavailable = false,
  refresh,
  transactions,
}: TransactionHistoryProps) {
  return (
    <>
      <div className="flex justify-between items-center mb-2">
        <h3 className="text-sm font-medium">Recent Transactions</h3>
        <div className="flex items-center space-x-2">
          {refresh && (
            <Button
              variant="ghost"
              size="sm"
              onClick={refresh}
              disabled={isLoading}
              className="h-8 w-8 p-0"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              <span className="sr-only">Refresh</span>
            </Button>
          )}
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
          <div className="max-h-72 overflow-y-auto pr-1">
            <div className="space-y-2 p-2">
              {transactions.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-start justify-between rounded-md border p-3 text-sm"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium max-sm:basis-full wrap-anywhere">
                        <span className="capitalize">{tx.type}</span> {tx.amount}{" "}
                        {tx.symbol || "BTC"}
                        {tx.type !== "deposit" && !isBitcoinTransaction(tx) && " shares"}
                      </span>
                      <RowStatus status={tx.status} />
                      <span className="text-xs text-muted-foreground max-sm:ml-auto">
                        {formatDistanceToNow(tx.timestamp, { addSuffix: true })}
                      </span>
                    </div>
                    {/* L1/L2 Explorer Links */}
                    <div className="flex flex-wrap items-center gap-3 mt-2">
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
    </>
  );
}
