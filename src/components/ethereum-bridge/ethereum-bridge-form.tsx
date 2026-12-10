// src/components/ethereum-bridge/ethereum-bridge-form.tsx
"use client";

import { useState } from "react";
import { useConnection } from "wagmi";
import { useConnectDialog } from "@/components/wallets/connect-dialog";
import ApprovalModal from "@/components/approval-modal";
import { BridgeModeTabs } from "@/components/bridge/bridge-mode-tabs";
import { NetworkLaneSelector } from "@/components/bridge/network-lane-selector";
import { TransferAmountInput } from "@/components/bridge/transfer-amount-input";
import { TransactionSummaryCard } from "@/components/bridge/transaction-summary-card";
import { AvailableBalanceDisplay } from "@/components/bridge/available-balance-display";
import { AmountSlider } from "@/components/bridge/amount-slider";
import { SourceWalletBanner } from "@/components/bridge/source-wallet-banner";
import { TransactionSuccessDialog } from "@/components/bridge/transaction-success-dialog";
import { TransactionHistory } from "@/components/transaction-history";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp, Clock } from "lucide-react";

import { AssetAndVaultSection } from "@/components/ethereum-bridge/sections/asset-and-vault-section";
import { SubmitSection } from "@/components/ethereum-bridge/sections/submit-section";
import { ClaimSection, UNAVAILABLE } from "@/components/ethereum-bridge/sections/claim-section";
import { useEthereumBridgeForm } from "@/hooks/use-ethereum-bridge-form";
import { useClaimStatuses } from "@/hooks/use-claim";
import { useTransactionHistory } from "@/hooks/use-transaction-history";

export function EthereumBridgeForm() {
  const form = useEthereumBridgeForm();
  const { address } = useConnection();
  const history = useTransactionHistory({ kind: "ethereum", address });
  const claims = useClaimStatuses(history.transactions);
  // Badge counts every withdrawal not yet claimed: its dialog is only way to see ones that are waiting or unknown.
  const openWithdrawalCount = claims.withdrawals.filter(
    (withdrawal) => claims.statusOf(withdrawal) !== "claimed",
  ).length;
  const openConnect = useConnectDialog((state) => state.setOpen);
  const [showTransactions, setShowTransactions] = useState(false);
  const sourceReady = form.source.isConnected && form.source.isCorrectNetwork;
  const hasBalance = sourceReady && form.maxAmount > 0;
  const { transfer } = form;
  return (
    <div className="w-full flex justify-center py-8 px-4">
      <div className="w-full max-w-4xl">
        <BridgeModeTabs
          mode={form.mode}
          onModeChange={form.setMode}
          withdrawBadgeCount={openWithdrawalCount}
          onWithdrawBadgeClick={() => form.setClaimModalOpen(true)}
        />

        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-center mb-4 pt-8 px-8">
            <h1 className="text-2xl font-bold text-slate-900 mb-2">Via Ethereum Network Bridge</h1>
            <p className="text-sm text-slate-600">Bridge assets securely</p>
          </div>

          <AssetAndVaultSection
            selectedAssetSymbol={form.selectedAssetSymbol}
            onSelectAsset={form.setSelectedAssetSymbol}
            isYieldEnabled={form.isYieldEnabled}
            onToggleYield={form.setIsYieldEnabled}
            vault={form.vault}
          />

          <ClaimSection
            isOpen={form.isClaimModalOpen}
            onOpenChange={form.setClaimModalOpen}
            claims={claims}
            isUnavailable={history.isUnavailable}
          />

          <form
            className="px-8 pb-8"
            onSubmit={(event) => {
              event.preventDefault();
              form.submit();
            }}
          >
            <NetworkLaneSelector route={form.route} onSwap={form.toggleMode} />

            <SourceWalletBanner
              walletType="evm"
              {...form.source}
              targetNetworkLabel={form.route.fromNetwork.displayName}
              onConnect={() => openConnect(true)}
              onSwitchNetwork={form.switchToSourceNetwork}
            />

            {/* Gate amount inputs on wallet readiness to avoid confusing partial states (no wallet / wrong chain / zero balance). */}
            {hasBalance && (
              <div className="space-y-2 mb-8">
                <TransferAmountInput
                  value={form.draft}
                  onChange={form.setDraft}
                  onMax={form.handleMax}
                  unit={form.amountUnit}
                  placeHolder="0.0"
                />
                {form.amountError && (
                  <p role="alert" className="text-sm text-red-600">
                    {form.amountError}
                  </p>
                )}
              </div>
            )}

            <div className="mb-6">
              {form.retryBalance ? (
                <p role="alert" className="text-sm text-red-600">
                  Could not read your balance.{" "}
                  <button
                    type="button"
                    onClick={form.retryBalance}
                    className="font-medium underline"
                  >
                    Retry
                  </button>
                </p>
              ) : (
                <AvailableBalanceDisplay
                  balance={form.balance}
                  unit={form.amountUnit}
                  isLoading={form.isLoadingBalance}
                />
              )}
            </div>

            {hasBalance && (
              <div className="mb-6">
                <AmountSlider
                  value={form.inputAmount}
                  max={form.maxAmount}
                  onChange={form.handleSliderChange}
                  unit={form.amountUnit}
                  decimals={form.decimals}
                />
              </div>
            )}

            <div className="mb-6">
              <TransactionSummaryCard summary={form.summary} />
            </div>

            <SubmitSection
              mode={form.mode}
              manualRecipient={form.manualRecipient}
              onManualRecipientChange={form.setManualRecipient}
              canSubmit={form.canSubmit}
              isSubmitting={transfer.isPending}
              validationMessage={form.validationMessage}
              error={transfer.errorMessage}
              errorExplorerUrl={form.sentExplorerUrl}
            />
            <div className="mt-8">
              {/* Saved rows cannot offer Claim: they lack vault nonce that only backend reports. */}
              {history.isUnavailable && (
                <p role="status" className="mb-2 text-xs text-amber-700">
                  {UNAVAILABLE}
                </p>
              )}
              {/* Badge on Withdraw tab shows only while something is unclaimed: this entry stays for claimed rows. */}
              {claims.withdrawals.length > 0 && (
                <Button
                  variant="ghost"
                  className="flex items-center justify-between w-full py-2 text-sm font-medium"
                  onClick={() => form.setClaimModalOpen(true)}
                >
                  <span>Withdrawals and claims</span>
                  <span className="bg-primary/10 text-primary text-xs rounded-full px-2 py-0.5">
                    {claims.withdrawals.length}
                  </span>
                </Button>
              )}
              <Button
                variant="ghost"
                className="flex items-center justify-between w-full py-2 text-sm font-medium"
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
                <div className="w-full mt-2">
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
          </form>

          <TransactionSuccessDialog
            open={transfer.result !== undefined}
            onOpenChange={(open) => !open && form.resetForm()}
            result={transfer.result ?? null}
            onReset={form.resetForm}
          />
          {transfer.submitted && (
            <ApprovalModal
              open={transfer.isPending}
              step={transfer.step}
              onCancel={transfer.canCancel ? transfer.cancel : undefined}
              review={transfer.submitted.review}
            />
          )}
        </div>
      </div>
    </div>
  );
}
