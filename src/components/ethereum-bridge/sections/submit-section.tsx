"use client";

import AddressFieldWithWallet from "@/components/address-field-with-wallet";
import type { BridgeMode } from "@/components/bridge/bridge-mode-tabs";

interface SubmitSectionProps {
  mode: BridgeMode;
  manualRecipient: string | null;
  onManualRecipientChange: (value: string | null) => void;
  expectedReceive?: string | null;
  canSubmit: boolean;
  isSubmitting: boolean;
  validationMessage: string;
  error: string | null;
  /** Link shown with error when transfer was sent but its outcome is unknown. */
  errorExplorerUrl?: string;
  onSubmit: () => void;
}

/** Recipient field and submit button of USDC Deposit or Withdrawal. */
export function SubmitSection({ mode, manualRecipient, onManualRecipientChange, expectedReceive, canSubmit, isSubmitting, validationMessage, error, errorExplorerUrl, onSubmit }: SubmitSectionProps) {
  const isDeposit = mode === "deposit";
  const action = isDeposit ? "Deposit" : "Withdraw";
  return (
    <div className="space-y-4">
      <AddressFieldWithWallet
        mode={isDeposit ? "via" : "ethereum"}
        label={isDeposit ? "Recipient Via address" : "Recipient Ethereum Address"}
        placeholder="0x..."
        manual={manualRecipient}
        onManualChange={onManualRecipientChange}
      />
      {expectedReceive && <div className="text-sm text-muted-foreground">Expected to receive: {expectedReceive}</div>}
      <button
        type="button"
        onClick={onSubmit}
        disabled={!canSubmit}
        className={`w-full py-4 rounded-md font-semibold text-base transition-colors ${canSubmit ? "bg-blue-600 hover:bg-blue-700 text-white" : "bg-slate-300 text-slate-500 cursor-not-allowed"}`}
      >
        {isSubmitting ? "Processing..." : validationMessage || action}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
          {errorExplorerUrl && (
            <>
              {" "}
              <a href={errorExplorerUrl} target="_blank" rel="noopener noreferrer" className="underline">
                Open the transaction in the explorer
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
