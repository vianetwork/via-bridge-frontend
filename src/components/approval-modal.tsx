"use client";

import { useId } from "react";
import Image from "next/image";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2 } from "lucide-react";
import type { TokenInfo, TransferReview, TransferStep } from "@/services/bridge/types";
import { TransactionSummaryCard } from "@/components/bridge/transaction-summary-card";

type Props = {
  open: boolean;
  /** Where transfer is. "Signing" step means wallet's prompt is open. */
  step: TransferStep;
  /** Present only while Cancel stops transfer: before first wallet prompt. */
  onCancel?: () => void;
  review: TransferReview;
};

const STEP_TEXT: Record<TransferStep, { title: string; detail: string }> = {
  Preparing: {
    title: "Preparing the transfer",
    detail: "Checking the wallet and the network. You can still cancel.",
  },
  SigningApprove: {
    title: "Waiting for approval",
    detail: "Open your wallet and approve the token allowance.",
  },
  ConfirmingApprove: {
    title: "Confirming the allowance",
    detail: "Waiting for the network. Your wallet will ask once more for the transfer itself.",
  },
  SigningTransfer: {
    title: "Waiting for approval",
    detail: "Open your wallet and approve this transfer.",
  },
  ConfirmingOrigin: {
    title: "Confirming the transfer",
    detail: "The transaction is sent. Waiting for the network to confirm it.",
  },
  Broadcasting: {
    title: "Sending the transfer",
    detail: "Your signature is in. Sending the transaction to the network.",
  },
};

function TokenIcon({ token, textClass }: { token: TokenInfo; textClass: string }) {
  if (token.symbol === "BTC")
    return <span className={`${textClass} font-bold text-slate-900`}>₿</span>;
  if (token.icon?.startsWith("/"))
    return (
      <Image
        src={token.icon}
        alt={token.symbol}
        width={48}
        height={48}
        className="w-full h-full object-contain"
      />
    );
  return <span className={`${textClass} font-bold text-slate-900`}>{token.symbol.charAt(0)}</span>;
}

export default function ApprovalModal({ open, step, onCancel, review }: Props) {
  const { title, detail } = STEP_TEXT[step];
  const titleId = useId();
  const descId = useId();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && onCancel?.()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/80" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 p-4 flex items-center justify-center outline-hidden pointer-events-none"
          aria-labelledby={titleId}
          aria-describedby={descId}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-lg relative w-full max-w-2xl max-h-[92vh] overflow-hidden flex flex-col pointer-events-auto">
            {/*Header*/}
            <div className="px-6 pt-6 pb-3 border-b border-slate-200 bg-white">
              <h2 id={titleId} className="text-[20px] leading-tight font-bold text-slate-900">
                {title}
              </h2>
              <p id={descId} className="mt-1 text-sm text-slate-600">
                {detail}
              </p>
            </div>

            {/* Scrollable body */}
            <div className="px-6 pt-0 pb-0 flex-1 min-h-0 overflow-y-auto">
              {/* Route */}
              <div className="bg-slate-50 rounded-xl p-4 mb-6 border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="text-base font-semibold text-slate-900">
                    {review.fromNetwork.displayName}
                  </div>
                  <svg
                    className="w-5 h-5 text-slate-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M17 8l4 4m0 0l-4 4m4-4H3"
                    />
                  </svg>
                  <div className="text-base font-semibold text-slate-900">
                    {review.toNetwork.displayName}
                  </div>
                </div>
              </div>

              {/*Amount*/}
              <div className="space-y-4 mb-6">
                <div className="grid grid-cols-3 gap-4">
                  {/* From */}
                  <div className="text-center">
                    <div
                      className="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center mb-2 shadow-xs overflow-hidden"
                      aria-hidden
                    >
                      <TokenIcon token={review.fromToken} textClass="text-lg" />
                    </div>
                    <div className="text-base font-bold text-slate-900">{review.amount}</div>
                  </div>

                  {/* Arrow */}
                  <div className="flex items-center justify-center">
                    <div className="w-9 h-9 bg-white border border-slate-200 shadow-xs rounded-full flex items-center justify-center">
                      <svg
                        className="w-5 h-5 text-slate-500"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2.5}
                          d="M13 7l5 5m0 0l-5 5m5-5H6"
                        />
                      </svg>
                    </div>
                  </div>

                  {/*To*/}
                  <div className="text-center">
                    <div
                      className="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center mb-2 shadow-xs overflow-hidden"
                      aria-hidden
                    >
                      <TokenIcon token={review.toToken} textClass="text-base" />
                    </div>
                    <div className="text-base font-bold text-slate-900">{review.receive}</div>
                  </div>
                </div>

                {/*Summary*/}
                <TransactionSummaryCard summary={review} />
              </div>

              {/* Details */}
              <div className="grid gap-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-medium text-slate-700">Route</span>
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-green-700 bg-green-50 rounded-full px-3 py-1 border border-green-200 shadow-xs">
                    Optimal
                  </span>
                </div>
                <div className="flex justify-between items-center gap-3">
                  <span className="text-sm font-medium text-slate-700">Recipient</span>
                  <span className="text-sm font-semibold text-slate-900 font-mono">
                    {review.recipient}
                  </span>
                </div>
              </div>
            </div>

            {/* Sticky actions */}
            <div className="sticky bottom-0 bg-white pt-4 pb-2 border-t border-slate-200">
              <div className="px-6 flex items-center gap-3">
                <Loader2 className="w-5 h-5 animate-spin text-slate-500" aria-hidden />
                <div
                  className="text-sm text-slate-900 font-medium flex-1 truncate"
                  aria-live="polite"
                >
                  {title}
                </div>
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={!onCancel}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors font-semibold shadow-xs focus:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
              </div>
            </div>

            {/*Footer*/}
            <div className="px-6 pb-3">
              <p className="mt-3 text-xs text-slate-500 text-center border-t border-slate-100 pt-3">
                By approving, you authorize a cross-chain bridge transaction. Confirm the official
                domain, verify recipient address, and review amounts. Transactions cannot be
                reversed after confirmation.
              </p>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
