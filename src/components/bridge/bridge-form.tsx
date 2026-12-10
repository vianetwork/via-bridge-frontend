"use client";

import { useMemo, useState } from "react";
import { formatUnits } from "viem";
import { useConfig, useConnection } from "wagmi";
import { useSwitchNetwork } from "@/hooks/use-switch-network";
import ApprovalModal from "@/components/approval-modal";
import type { Direction, TransferReview, TransferSummary } from "@/services/bridge/types";
import { useRecipientWallet } from "@/hooks/use-recipient-wallet";
import { useConnectDialog } from "@/components/wallets/connect-dialog";
import { useBtcBalance } from "@/hooks/use-btc-balance";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";
import { useFeeEstimate, type FeeQuote } from "@/hooks/use-fee-estimate";
import { useTransfer } from "@/hooks/use-transfer";
import { abortable } from "@/lib/abortable";
import { cn } from "@/lib/utils";
import { ViaTestnet } from "@/lib/networks";
import { VIA_RPC_URL } from "@/lib/wagmi/config";
import { createSendAttempt, type ReviewedWallet } from "@/lib/wallet/send-attempt";
import type { BitcoinAccount } from "@/services/bitcoin/xverse";
import { executeBitcoinDeposit } from "@/services/bridge/deposit";
import { GetCurrentRoute } from "@/services/bridge/routes";
import type { BridgeRoute } from "@/services/bridge/types";
import { trackSentTransfer, unconfirmedLink } from "@/services/bridge/sent-transfer";
import { currentFee } from "@/services/api/fee-estimation";
import { BRIDGE_CONFIG } from "@/services/config";
import {
  FEE_RESERVE_SATS,
  L1_BTC_DECIMALS,
  MAX_SATS,
  MIN_DEPOSIT_SATS,
  MIN_WITHDRAW_SATS,
} from "@/services/constants";
import { savedRowsOf } from "@/store/transaction-store";
import { isBitcoinRecipient } from "@/utils/bitcoin-address";
import { isEvmRecipient } from "@/utils/evm-address";
import { parseAmountDraft } from "@/utils/token-amount";
import { AmountSlider } from "@/components/bridge/amount-slider";
import { AvailableBalanceDisplay } from "@/components/bridge/available-balance-display";
import { BridgeModeTabs } from "@/components/bridge/bridge-mode-tabs";
import { BridgeSubmitButton } from "@/components/bridge/bridge-submit-button";
import { NetworkLaneSelector } from "@/components/bridge/network-lane-selector";
import { RecipientAddressSection } from "@/components/bridge/recipient-address-section";
import { SourceWalletBanner } from "@/components/bridge/source-wallet-banner";
import { TransactionSuccessDialog } from "@/components/bridge/transaction-success-dialog";
import { TransactionSummaryCard } from "@/components/bridge/transaction-summary-card";
import { TransferAmountInput } from "@/components/bridge/transfer-amount-input";

interface BridgeFormProps {
  initialMode?: Direction;
  className?: string;
}

/** Everything one transfer is sent with, fixed when person submits. */
interface Submitted {
  route: BridgeRoute;
  draft: string;
  sats: bigint;
  recipient: string;
  /** Fee person reviewed. Send stops when fee read at send time differs. */
  fee: bigint;
  review: TransferReview;
  bitcoinAccount: BitcoinAccount | null;
  evmWallet: ReviewedWallet | undefined;
}

const btc = (sats: bigint) => formatUnits(sats, L1_BTC_DECIMALS);

function feeText(fee: FeeQuote): string {
  if (fee.status === "ready") return `${fee.sats.toLocaleString()} sats`;
  if (fee.status !== "error") return "—";
  return fee.stale === undefined
    ? "Could not read the fee"
    : `${fee.stale.toLocaleString()} sats (stale)`;
}

const summaryOf = (
  draft: string,
  unit: string,
  sats: bigint | undefined,
  fee: FeeQuote,
): TransferSummary => ({
  amount: `${draft || "0"} ${unit}`,
  fee: feeText(fee),
  feeKind: "viaVerifier",
  receive:
    sats !== undefined && fee.status === "ready"
      ? `${btc(sats > fee.sats ? sats - fee.sats : 0n)} ${unit}`
      : "—",
  estimated: false,
});

export function BridgeForm({ initialMode = "deposit", className }: BridgeFormProps) {
  const [mode, setMode] = useState<Direction>(initialMode);
  const [draft, setDraft] = useState("");
  const [manualRecipient, setManualRecipient] = useState<string | null>(null);
  const openConnect = useConnectDialog((state) => state.setOpen);
  const config = useConfig();
  const evm = useConnection();
  const { mutate: switchChain } = useSwitchNetwork();
  const bitcoin = useBitcoinWallet();

  const route = useMemo(() => GetCurrentRoute(mode), [mode]);
  const unit = route.token.symbol;
  const fromBitcoin = route.fromNetwork.type === "bitcoin";
  const recipientWallet = useRecipientWallet(route.toNetwork.type === "evm" ? "via" : "bitcoin");
  const recipient = manualRecipient ?? recipientWallet.address ?? "";

  const parsed = parseAmountDraft(draft, L1_BTC_DECIMALS, MAX_SATS);
  const sats = parsed.status === "valid" ? parsed.units : undefined;
  const fee = useFeeEstimate(mode, sats);
  const balance = useBtcBalance(
    route.fromNetwork.type,
    fromBitcoin ? bitcoin.account?.address : evm.address,
  );
  const maxSats =
    balance.sats === undefined ? 0n : balance.sats - (fromBitcoin ? FEE_RESERVE_SATS : 0n);
  const minSats = mode === "deposit" ? MIN_DEPOSIT_SATS : MIN_WITHDRAW_SATS;

  const source = fromBitcoin
    ? {
        walletType: "bitcoin" as const,
        isConnected: bitcoin.account !== null,
        isCorrectNetwork: bitcoin.isCorrectNetwork,
      }
    : {
        walletType: "evm" as const,
        isConnected: evm.address !== undefined,
        isCorrectNetwork: evm.chainId === ViaTestnet.id,
      };

  const transfer = useTransfer(
    async (
      { route, draft, sats, recipient, fee: reviewed, bitcoinAccount, evmWallet }: Submitted,
      { signal, report },
    ) => {
      const deposit = route.direction === "deposit";
      const now = await currentFee(config, deposit, sats, signal);
      if (now !== reviewed) {
        fee.retry();
        throw new Error(`The fee is now ${now.toLocaleString()} sats. Review and submit again.`);
      }
      const common = { amount: btc(sats), symbol: route.token.symbol };
      const sendDeposit = (account: BitcoinAccount) =>
        trackSentTransfer(
          route.fromNetwork,
          savedRowsOf(undefined, (hash) => ({
            ...common,
            type: "deposit",
            hash,
            from: account.address,
          })),
          (onSent) => executeBitcoinDeposit({ account, recipient, sats, signal, report, onSent }),
        );
      const sendWithdrawal = (wallet: ReviewedWallet) =>
        trackSentTransfer(
          route.fromNetwork,
          savedRowsOf(ViaTestnet.id, (hash) => ({
            ...common,
            type: "withdraw",
            chainId: ViaTestnet.id,
            hash,
            from: wallet.address,
          })),
          async (onSent) => {
            const attempt = await createSendAttempt({
              config,
              chainId: ViaTestnet.id,
              signal,
              reviewed: wallet,
            });
            try {
              // Loaded after attempt starts: its wallet watch covers download.
              const writer = import("@/services/bridge/withdraw").catch((cause: unknown) => {
                throw new Error(
                  "Could not load the withdrawal module. Check your connection or refresh the page, then try again.",
                  { cause },
                );
              });
              const { executeViaWithdrawal } = await abortable(writer, signal);
              return await executeViaWithdrawal({
                attempt,
                chainId: ViaTestnet.id,
                rpcUrl: VIA_RPC_URL,
                sats,
                recipient,
                report,
                onSent,
              });
            } finally {
              attempt.release();
            }
          },
        );
      const sent = deposit
        ? bitcoinAccount && sendDeposit(bitcoinAccount)
        : evmWallet && sendWithdrawal(evmWallet);
      if (!sent) throw new Error(deposit ? "Connect Xverse first" : "Connect a wallet first");
      const { txHash, savedOnDevice } = await sent;
      return { route, amount: draft, symbol: route.token.symbol, hash: txHash, savedOnDevice };
    },
  );

  const validationMessage = (() => {
    const walletLabel = fromBitcoin ? "Bitcoin" : "EVM";
    if (!source.isConnected) return `Connect your ${walletLabel} wallet to ${mode}`;
    if (!source.isCorrectNetwork) return `Switch to the correct ${walletLabel} network`;
    if (!recipient.trim()) return "Connect wallet or enter address manually";
    if (
      !(route.toNetwork.type === "bitcoin"
        ? isBitcoinRecipient(recipient, BRIDGE_CONFIG.defaultNetwork)
        : isEvmRecipient(recipient))
    )
      return `Enter a valid ${route.toNetwork.displayName} address`;
    if (parsed.status === "empty") return "Enter transfer amount";
    if (parsed.status === "invalid") return parsed.error;
    if (parsed.units < minSats)
      return `Minimum amount is ${btc(minSats)} BTC (${minSats.toLocaleString()} sats)`;
    // Reserve only shapes Max: typed amount may use it, and deposit is refused later when fee does not fit.
    if (parsed.units > (balance.sats ?? 0n)) return "Amount is more than the available balance";
    if (fee.status === "error") return "Could not read the fee";
    if (fee.status !== "ready") return "Reading the fee…";
    if (parsed.units <= fee.sats) return "Amount does not cover the fee";
    return "";
  })();
  const canSubmit =
    validationMessage === "" &&
    sats !== undefined &&
    fee.status === "ready" &&
    !transfer.isPending &&
    !transfer.blocked;
  const summary = summaryOf(draft, unit, sats, fee);

  const changeMode = (next: Direction) => {
    if (transfer.isPending) return;
    setMode(next);
    setDraft("");
    setManualRecipient(null);
    transfer.reset();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || fee.status !== "ready") return;
    const evmWallet =
      evm.address && evm.connector
        ? { address: evm.address, connectorUid: evm.connector.uid }
        : undefined;
    const review = {
      ...summary,
      fromNetwork: route.fromNetwork,
      toNetwork: route.toNetwork,
      fromToken: route.token,
      toToken: route.token,
      recipient,
    };
    transfer.submit({
      route,
      draft,
      sats,
      recipient,
      fee: fee.sats,
      review,
      bitcoinAccount: bitcoin.account,
      evmWallet,
    });
  };

  const handleReset = () => {
    if (transfer.isPending) return;
    transfer.reset();
    setDraft("");
    setManualRecipient(null);
  };

  const shown = transfer.submitted;
  const sentLink = unconfirmedLink(transfer.error, transfer.submitted?.route);
  const hasBalance = balance.sats !== undefined && balance.sats > 0n;

  return (
    <div className={cn("w-full flex justify-center py-8 px-4", className)}>
      <div className="w-full max-w-4xl">
        <BridgeModeTabs mode={mode} onModeChange={changeMode} />
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs">
          <div className="text-center mb-4 pt-8 px-8">
            <h1 className="text-2xl font-bold text-slate-900 mb-2">Via Network Bridge</h1>
            <p className="text-sm text-slate-600">Bridge assets securely</p>
          </div>
          <form onSubmit={handleSubmit} className="px-8 pb-8">
            <NetworkLaneSelector
              route={route}
              onSwap={() => changeMode(mode === "deposit" ? "withdraw" : "deposit")}
            />
            <SourceWalletBanner
              {...source}
              targetNetworkLabel={route.fromNetwork.displayName}
              onConnect={fromBitcoin ? () => bitcoin.connect.mutate() : () => openConnect(true)}
              onSwitchNetwork={
                fromBitcoin
                  ? () => bitcoin.switchNetwork.mutate()
                  : () => switchChain({ chainId: ViaTestnet.id })
              }
            />
            {hasBalance && (
              <div className="space-y-2 mb-8">
                <TransferAmountInput
                  value={draft}
                  onChange={setDraft}
                  onMax={() => setDraft(btc(maxSats > 0n ? maxSats : 0n))}
                  unit={unit}
                  placeHolder="0.0"
                />
                {parsed.status === "invalid" && (
                  <p role="alert" className="text-sm text-red-600">
                    {parsed.error}
                  </p>
                )}
              </div>
            )}
            <div className="mb-6">
              <AvailableBalanceDisplay
                balance={balance.sats === undefined ? null : btc(balance.sats)}
                unit={unit}
                isLoading={balance.isLoading}
              />
            </div>
            {hasBalance && (
              <div className="mb-6">
                <AmountSlider
                  value={sats === undefined ? 0 : Number(btc(sats))}
                  max={Number(btc(maxSats > 0n ? maxSats : 0n))}
                  onChange={(value) => setDraft(value.toFixed(L1_BTC_DECIMALS))}
                  unit={unit}
                />
              </div>
            )}
            <div className="mb-8">
              <TransactionSummaryCard summary={summary} />
              {fee.status === "error" && (
                <button
                  type="button"
                  onClick={fee.retry}
                  className="mt-2 text-sm font-medium text-blue-700 underline"
                >
                  Retry reading the fee
                </button>
              )}
            </div>
            <RecipientAddressSection
              route={route}
              manual={manualRecipient}
              onManualChange={setManualRecipient}
            />
            {transfer.errorMessage && (
              <div
                role="alert"
                className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {transfer.errorMessage}
                {sentLink && (
                  <>
                    {" "}
                    <a
                      href={sentLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Open the transaction in the explorer
                    </a>
                  </>
                )}
              </div>
            )}
            <BridgeSubmitButton
              mode={mode}
              canSubmit={canSubmit}
              isSubmitting={transfer.isPending}
              validationMessage={validationMessage}
            />
          </form>

          {shown && (
            <ApprovalModal
              open={transfer.isPending}
              step={transfer.step}
              onCancel={transfer.canCancel ? transfer.cancel : undefined}
              review={shown.review}
            />
          )}
          <TransactionSuccessDialog
            open={transfer.result !== undefined}
            onOpenChange={(open) => !open && handleReset()}
            result={transfer.result ?? null}
            onReset={handleReset}
          />
        </div>
      </div>
    </div>
  );
}
