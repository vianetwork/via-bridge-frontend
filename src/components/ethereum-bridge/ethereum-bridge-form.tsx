// src/components/ethereum-bridge/ethereum-bridge-form.tsx
"use client";

import { useMemo, useState } from "react";
import { useConnection } from "wagmi";
import { useConnectDialog } from "@/components/wallets/connect-dialog";
import ApprovalModal from "@/components/approval-modal";
import {
  BridgeModeTabs,
  NetworkLaneSelector,
  TransferAmountInput,
  TransactionSummaryCard,
  AvailableBalanceDisplay,
  AmountSlider,
  SourceWalletBanner,
  TransactionSuccessDialog,
} from "@/components/bridge";
import { TransactionHistory } from "@/components/transaction-history";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp, Clock } from "lucide-react";

import { AssetAndVaultSection } from "@/components/ethereum-bridge/sections/asset-and-vault-section";
import { SubmitSection } from "@/components/ethereum-bridge/sections/submit-section";
import { ClaimSection } from "@/components/ethereum-bridge/sections/claim-section";
import { useEthereumBridgeForm } from "@/hooks/use-ethereum-bridge-form";
import { useClaimStatuses } from "@/hooks/use-claim";
import { useTransactionHistory } from "@/hooks/use-transaction-history";
import { TOKENS } from "@/services/bridge/tokens";
import { calculateVaultConversion, formatVaultRate } from "@/utils/vault-conversion";
import type { TokenInfo } from "@/services/bridge/types";

export function EthereumBridgeForm() {
  const form = useEthereumBridgeForm();
  const { address } = useConnection();
  const history = useTransactionHistory({ kind: "ethereum", address });
  const claims = useClaimStatuses(history.transactions);
  // Badge counts every withdrawal not yet claimed: its dialog is only way to see ones that are waiting or unknown.
  const openWithdrawalCount = claims.withdrawals.filter((withdrawal) => claims.statusOf(withdrawal) !== "claimed").length;
  const openConnect = useConnectDialog((state) => state.setOpen);
  const [showTransactions, setShowTransactions] = useState(false);
  const sourceReady = form.source.isConnected && form.source.isCorrectNetwork;
  const hasBalance = sourceReady && form.maxAmount > 0;
  const { transfer } = form;
  const exchangeRateDisplay = useMemo(() => {
    if (!form.isYieldEnabled || !form.vaultMetrics.exchangeRate) return null;
    return formatVaultRate(form.vaultMetrics.exchangeRate, form.selectedAsset.symbol, form.selectedAsset.l2ValueSymbol || `v${form.selectedAsset.symbol}`, form.mode);
  }, [form.isYieldEnabled, form.vaultMetrics.exchangeRate, form.selectedAsset, form.mode]);

  // APY display: "0%" when yield disabled, "..." while loading, otherwise Aave APY.
  // e.g. "4.52%" | "0%" | "..."
  let apyDisplay = form.aaveApys[form.selectedAsset.symbol] || "...";
  if (!form.isYieldEnabled) apyDisplay = "0%";
  if (form.isYieldEnabled && (form.isLoadingApy || form.isLoadingVaultMetrics)) apyDisplay = "...";

  // TVL display: prefer live vault metrics over static token config, placeholder while loading.
  // e.g. "$1.25M" | "$500.00K" | "..."
  let tvlDisplay = form.vaultMetrics.tvl || form.selectedAsset.tvl;
  if (form.isLoadingVaultMetrics) tvlDisplay = "...";

  // Withdraw + yield: estimated receive amount by converting vault shares back to underlying.
  // e.g. "950.1234 USDC" | null
  const expectedReceiveDisplay = useMemo(() => {
    const isWithdraw = form.mode === "withdraw";
    const exchangeRate = form.vaultMetrics.exchangeRate;
    const inputAmount = form.inputAmount;
    if (!isWithdraw || !form.isYieldEnabled || !inputAmount || !exchangeRate) return null;

    // Conversion can fail if inputs are invalid (empty/NaN) - treat as "no estimate" rather than throwing.
    const expected = calculateVaultConversion(inputAmount, exchangeRate, "withdraw", form.selectedAsset.decimals);

    if (!expected) return null;

    return `${expected.outputAmount} ${form.selectedAsset.symbol}`;
  }, [form.mode, form.isYieldEnabled, form.inputAmount, form.vaultMetrics.exchangeRate, form.selectedAsset]);

  // Transaction summary: always returns an object so the card renders unconditionally.
  const summaryState = useMemo(() => {
    const decimals = form.selectedAsset.decimals;
    const underlyingSymbol = form.selectedAsset.symbol;
    const vaultSymbol = form.selectedAsset.l2ValueSymbol || `v${underlyingSymbol}`;
    const input = form.inputAmount;
    const hasAmount = input > 0;
    const emptyAmountDisplay = (0).toFixed(decimals);
    const amountDisplay = hasAmount ? input.toFixed(decimals) : emptyAmountDisplay;

    // Standard (no yield): send and receive are the same token and amount.
    if (!form.isYieldEnabled) {
      return { amountDisplay, receiveAmount: amountDisplay, receiveUnit: underlyingSymbol, showConversion: false };
    }

    const receiveUnit = form.mode === "deposit" ? vaultSymbol : underlyingSymbol;

    // No amount entered yet - show zeroes.
    if (!hasAmount) {
      return { amountDisplay, receiveAmount: emptyAmountDisplay, receiveUnit, showConversion: false };
    }

    // Yield enabled but exchange rate not loaded yet.
    const exchangeRate = form.vaultMetrics.exchangeRate;
    if (!exchangeRate) {
      return { amountDisplay, receiveAmount: "...", receiveUnit, showConversion: false };
    }

    const conversion = calculateVaultConversion(input, exchangeRate, form.mode, decimals);
    if (!conversion) {
      return { amountDisplay, receiveAmount: "...", receiveUnit, showConversion: false };
    }

    return { amountDisplay, receiveAmount: conversion.outputAmount, receiveUnit, showConversion: true };
  }, [form.inputAmount, form.isYieldEnabled, form.vaultMetrics.exchangeRate, form.selectedAsset, form.mode]);

  const approvalTransactionData = useMemo(() => {
    const fallbackUnderlyingToken: TokenInfo = {
      symbol: form.selectedAsset.symbol,
      name: form.selectedAsset.symbol,
      decimals: form.selectedAsset.decimals,
      icon: form.selectedAsset.icon,
    };

    const underlyingToken = TOKENS[form.selectedAsset.symbol] ?? fallbackUnderlyingToken;
    const vaultSymbol = form.selectedAsset.l2ValueSymbol || `v${form.selectedAsset.symbol}`;
    const vaultToken: TokenInfo = {
      symbol: vaultSymbol,
      name: vaultSymbol,
      decimals: form.selectedAsset.decimals,
      icon: underlyingToken.icon,
    };

    const fromToken = form.isYieldEnabled && form.mode === "withdraw" ? vaultToken : underlyingToken;
    const toToken = form.isYieldEnabled && form.mode === "deposit" ? vaultToken : underlyingToken;

    return {
      fromAmount: transfer.submitted?.draft ?? summaryState.amountDisplay,
      toAmount: summaryState.receiveAmount,
      fromToken,
      toToken,
      fromNetwork: form.route.fromNetwork,
      toNetwork: form.route.toNetwork,
      recipientAddress: transfer.submitted?.recipient,
      networkFee: "Estimated in wallet",
      networkFeeKind: "networkGas" as const,
    };
  }, [form.selectedAsset, form.isYieldEnabled, form.mode, form.route, transfer.submitted, summaryState]);


  return (
    <div className="w-full flex justify-center py-8 px-4">
      <div className="w-full max-w-4xl">
        <BridgeModeTabs mode={form.mode} onModeChange={form.setMode} withdrawBadgeCount={openWithdrawalCount} onWithdrawBadgeClick={() => form.setClaimModalOpen(true)} />

        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-center mb-4 pt-8 px-8">
            <h1 className="text-2xl font-bold text-slate-900 mb-2">Via Ethereum Network Bridge</h1>
            <p className="text-sm text-slate-600">Bridge assets securely</p>
          </div>

          <AssetAndVaultSection selectedAssetSymbol={form.selectedAssetSymbol} onSelectAsset={form.setSelectedAssetSymbol} isYieldEnabled={form.isYieldEnabled} onToggleYield={form.setIsYieldEnabled} apy={apyDisplay} tvl={tvlDisplay} exchangeRateDisplay={exchangeRateDisplay} />

          <ClaimSection isOpen={form.isClaimModalOpen} onOpenChange={form.setClaimModalOpen} claims={claims} />

          <form className="px-8 pb-8">
            <NetworkLaneSelector route={form.route} onSwap={form.toggleMode} />

            <SourceWalletBanner walletType="evm" {...form.source} targetNetworkLabel={form.route.fromNetwork.displayName} onConnect={() => openConnect(true)} onSwitchNetwork={form.switchToSourceNetwork} />

            {/* Gate amount inputs on wallet readiness to avoid confusing partial states (no wallet / wrong chain / zero balance). */}
            {hasBalance && (
              <div className="space-y-2 mb-8">
                <TransferAmountInput value={form.draft} onChange={form.setDraft} onMax={form.handleMax} unit={form.amountUnit} placeHolder="0.0" />
                {form.amountError && <p role="alert" className="text-sm text-red-600">{form.amountError}</p>}
              </div>
            )}

            <div className="mb-6">
              <AvailableBalanceDisplay balance={form.balance} unit={form.amountUnit} isLoading={form.isLoadingBalance} />
            </div>

            {hasBalance && (
              <div className="mb-6">
                <AmountSlider value={form.inputAmount} max={form.maxAmount} onChange={form.handleSliderChange} unit={form.amountUnit} decimals={form.selectedAsset.decimals} />
              </div>
            )}

            <div className="mb-6">
              <TransactionSummaryCard amount={summaryState.amountDisplay} fee="Estimated in wallet" feeKind="networkGas" netReceive={summaryState.receiveAmount} unit={form.amountUnit} netReceiveUnit={summaryState.receiveUnit} showConversion={summaryState.showConversion} />
            </div>

            <SubmitSection
              mode={form.mode}
              manualRecipient={form.manualRecipient}
              onManualRecipientChange={form.setManualRecipient}
              expectedReceive={expectedReceiveDisplay}
              canSubmit={form.canSubmit}
              isSubmitting={transfer.isPending}
              validationMessage={form.validationMessage}
              error={transfer.errorMessage}
              errorExplorerUrl={form.sentExplorerUrl}
              onSubmit={form.submit}
            />
            <div className="mt-8">
              {/* Badge on Withdraw tab shows only while something is unclaimed: this entry stays for claimed rows. */}
              {claims.withdrawals.length > 0 && (
                <Button variant="ghost" className="flex items-center justify-between w-full py-2 text-sm font-medium" onClick={() => form.setClaimModalOpen(true)}>
                  <span>Withdrawals and claims</span>
                  <span className="bg-primary/10 text-primary text-xs rounded-full px-2 py-0.5">{claims.withdrawals.length}</span>
                </Button>
              )}
              <Button variant="ghost" className="flex items-center justify-between w-full py-2 text-sm font-medium" onClick={() => setShowTransactions(!showTransactions)}>
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4" />
                  <span>Transaction History</span>
                  {history.transactions.length > 0 && (
                    <span className="bg-primary/10 text-primary text-xs rounded-full px-2 py-0.5">{history.transactions.length}</span>
                  )}
                </div>
                {showTransactions ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>

              {showTransactions && (
                <div className="w-full mt-2">
                  <TransactionHistory isLoading={history.isLoading} isPartial={history.isPartial} isUnavailable={history.isUnavailable} onRefresh={history.refresh} transactions={history.transactions} />
                </div>
              )}
            </div>
          </form>

          <TransactionSuccessDialog open={transfer.result !== undefined} onOpenChange={(open) => !open && form.resetForm()} result={transfer.result ?? null} onReset={form.resetForm} />
          <ApprovalModal open={transfer.isPending} step={transfer.step} onCancel={transfer.canCancel ? transfer.cancel : undefined} transactionData={approvalTransactionData} />
        </div>
      </div>
    </div>
  );
}
