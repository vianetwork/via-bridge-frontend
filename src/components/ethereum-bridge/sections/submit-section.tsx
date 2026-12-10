"use client";

import AddressFieldWithWallet from "@/components/address-field-with-wallet";
import type { Direction } from "@/services/bridge/types";
import { BridgeSubmitButton } from "@/components/bridge/bridge-submit-button";

interface SubmitSectionProps {
  mode: Direction;
  manualRecipient: string | null;
  onManualRecipientChange: (value: string | null) => void;
  canSubmit: boolean;
  isSubmitting: boolean;
  validationMessage: string;
  error: string | null;
  /** Link shown with error when transfer was sent but its outcome is unknown. */
  errorExplorerUrl?: string;
}

/** Recipient field and submit button of USDC Deposit or Withdrawal. Button submits enclosing form. */
export function SubmitSection({
  mode,
  manualRecipient,
  onManualRecipientChange,
  canSubmit,
  isSubmitting,
  validationMessage,
  error,
  errorExplorerUrl,
}: SubmitSectionProps) {
  const isDeposit = mode === "deposit";
  return (
    <div className="space-y-4">
      <AddressFieldWithWallet
        mode={isDeposit ? "via" : "ethereum"}
        label={isDeposit ? "Recipient Via address" : "Recipient Ethereum Address"}
        placeholder="0x..."
        manual={manualRecipient}
        onManualChange={onManualRecipientChange}
      />
      <BridgeSubmitButton
        mode={mode}
        canSubmit={canSubmit}
        isSubmitting={isSubmitting}
        validationMessage={validationMessage}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
          {errorExplorerUrl && (
            <>
              {" "}
              <a
                href={errorExplorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Open the transaction in the explorer
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
