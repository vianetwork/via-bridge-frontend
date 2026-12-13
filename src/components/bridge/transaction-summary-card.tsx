"use client";

import { cn } from "@/lib/utils";
import type { TransactionFeeKind, TransferSummary } from "@/services/bridge/types";

const FEE_DESCRIPTION: Record<TransactionFeeKind, string> = {
  networkGas: "Estimated gas fee for the network transaction",
  viaVerifier: "Required for processing on the Via Verifier Network",
};

function Row({
  label,
  detail,
  value,
  strong,
}: {
  label: string;
  detail: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "px-3 py-2 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-1 sm:gap-4",
        strong && "bg-green-50",
      )}
    >
      <div>
        <div
          className={cn(
            "text-sm",
            strong ? "font-semibold text-green-900" : "font-medium text-slate-900",
          )}
        >
          {label}
        </div>
        <div
          className={cn(
            "max-sm:sr-only text-xs mt-0.5",
            strong ? "text-green-700" : "text-slate-500",
          )}
        >
          {detail}
        </div>
      </div>
      <div
        className={cn(
          "tabular-nums text-right ml-auto wrap-anywhere max-sm:text-sm",
          strong ? "text-lg font-bold text-green-900" : "text-base font-semibold text-slate-900",
        )}
      >
        {value}
      </div>
    </div>
  );
}

/** Transfer amount, fee and what arrives. */
export function TransactionSummaryCard({
  summary,
  className,
}: {
  summary: TransferSummary;
  className?: string;
}) {
  return (
    <div className={cn("border border-slate-200 rounded-md", className)}>
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 sm:px-5 sm:py-3">
        <h3 className="text-sm font-semibold text-slate-900">Transaction Summary</h3>
      </div>
      <div className="divide-y divide-slate-200">
        <Row
          label="Transfer Amount"
          detail="Total amount being transferred"
          value={summary.amount}
        />
        <Row
          label={summary.feeKind === "viaVerifier" ? "Via verifier fee" : "Estimated network gas"}
          detail={FEE_DESCRIPTION[summary.feeKind]}
          value={summary.fee}
        />
        <Row
          label={summary.estimated ? "Estimated to receive" : "You Will Receive"}
          detail="Amount credited to destination address"
          value={summary.receive}
          strong
        />
        {summary.note && (
          <p className="px-3 py-2 sm:px-5 sm:py-3 text-xs text-slate-600">{summary.note}</p>
        )}
      </div>
    </div>
  );
}
