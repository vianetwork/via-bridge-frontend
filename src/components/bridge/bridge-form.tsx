"use client";

import { useMemo, useState } from "react";
import { formatUnits } from "ethers";
import { useConfig, useConnection } from "wagmi";
import { useSwitchNetwork } from "@/hooks/use-switch-network";
import ApprovalModal from "@/components/approval-modal";
import { useRecipientWallet } from "@/components/address-field-with-wallet";
import { useConnectDialog } from "@/components/wallets/connect-dialog";
import { useBtcBalance } from "@/hooks/use-btc-balance";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";
import { useFeeEstimate } from "@/hooks/use-fee-estimate";
import { useTransfer } from "@/hooks/use-transfer";
import { cn } from "@/lib/utils";
import { ViaTestnet } from "@/lib/wagmi/chains";
import { VIA_RPC_URL } from "@/lib/wagmi/config";
import { createSendAttempt, type ReviewedWallet } from "@/lib/wallet/send-attempt";
import { BroadcastOutcomeUnknownError, getTransactionExplorerUrl } from "@/services/bitcoin/transaction";
import type { BitcoinAccount } from "@/services/bitcoin/xverse";
import { executeBitcoinDeposit } from "@/services/bridge/deposit";
import { getEvmTxExplorerUrl } from "@/services/bridge/explorer";
import { GetCurrentRoute } from "@/services/bridge/routes";
import type { BridgeRoute } from "@/services/bridge/types";
import { TransferUnconfirmedError, trackSentTransfer } from "@/services/bridge/sent-transfer";
import { executeViaWithdrawal } from "@/services/bridge/withdraw";
import { BRIDGE_CONFIG } from "@/services/config";
import { FEE_RESERVE_SATS, L1_BTC_DECIMALS, MIN_DEPOSIT_SATS, MIN_WITHDRAW_SATS } from "@/services/constants";
import { useTransactionStore } from "@/store/transaction-store";
import { verifyRecipientAddress } from "@/utils/address";
import { parseAmountDraft } from "@/utils/token-amount";
import {
  AmountSlider,
  AvailableBalanceDisplay,
  BridgeModeTabs,
  BridgeSubmitButton,
  NetworkLaneSelector,
  RecipientAddressSection,
  SourceWalletBanner,
  TransactionSuccessDialog,
  TransactionSummaryCard,
  TransferAmountInput,
  type BridgeMode,
} from "./index";

interface BridgeFormProps {
  initialMode?: BridgeMode;
  className?: string;
}

/** Everything one transfer is sent with, fixed when person submits. */
interface Submitted {
  route: BridgeRoute;
  draft: string;
  sats: bigint;
  recipient: string;
  fee: number | undefined;
  bitcoinAccount: BitcoinAccount | null;
  evmWallet: ReviewedWallet | undefined;
}

const btc = (sats: bigint) => formatUnits(sats, L1_BTC_DECIMALS);

/** Explorer page of transaction sent from route's source network, or "" when that network has none. */
const sourceExplorerUrl = (route: BridgeRoute, hash: string) =>
  route.fromNetwork.type === "bitcoin" ? getTransactionExplorerUrl(hash, BRIDGE_CONFIG.defaultNetwork) : (getEvmTxExplorerUrl(route.fromNetwork, hash) ?? "");

export function BridgeForm({ initialMode = "deposit", className }: BridgeFormProps) {
  const [mode, setMode] = useState<BridgeMode>(initialMode);
  const [draft, setDraft] = useState("");
  const [manualRecipient, setManualRecipient] = useState<string | null>(null);
  const openConnect = useConnectDialog((state) => state.setOpen);
  const config = useConfig();
  const evm = useConnection();
  const { mutate: switchChain } = useSwitchNetwork();
  const bitcoin = useBitcoinWallet();
  const addLocalTransaction = useTransactionStore((state) => state.addLocalTransaction);
  const removeLocalTransaction = useTransactionStore((state) => state.removeLocalTransaction);

  const route = useMemo(() => GetCurrentRoute(mode), [mode]);
  const unit = route.token.symbol;
  const fromBitcoin = route.fromNetwork.type === "bitcoin";
  const recipientWallet = useRecipientWallet(route.toNetwork.type === "evm" ? "via" : "bitcoin");
  const recipient = manualRecipient ?? recipientWallet.address ?? "";

  const parsed = parseAmountDraft(draft, L1_BTC_DECIMALS);
  const sats = parsed.status === "valid" ? parsed.units : undefined;
  const fee = useFeeEstimate(mode, sats);
  const balance = useBtcBalance(route.fromNetwork.type, fromBitcoin ? bitcoin.account?.address : evm.address);
  const maxSats = balance.sats === undefined ? 0n : balance.sats - (fromBitcoin ? FEE_RESERVE_SATS : 0n);
  const minSats = mode === "deposit" ? MIN_DEPOSIT_SATS : MIN_WITHDRAW_SATS;

  const source = fromBitcoin
    ? { walletType: "bitcoin" as const, isConnected: bitcoin.account !== null, isCorrectNetwork: bitcoin.isCorrectNetwork }
    : { walletType: "evm" as const, isConnected: evm.address !== undefined, isCorrectNetwork: evm.chainId === ViaTestnet.id };

  const transfer = useTransfer(async ({ route, draft, sats, recipient, bitcoinAccount, evmWallet }: Submitted, { signal, report }) => {
    const deposit = route.direction === "deposit";
    const explorerUrlOf = (hash: string) => sourceExplorerUrl(route, hash);
    const rows = {
      add: (hash: string) =>
        addLocalTransaction({
          type: route.direction,
          amount: draft,
          status: "Pending",
          txHash: hash,
          symbol: route.token.symbol,
          ...(deposit ? { l1ExplorerUrl: explorerUrlOf(hash) } : { l2ExplorerUrl: explorerUrlOf(hash) }),
        }),
      remove: removeLocalTransaction,
    };
    const { txHash } = await trackSentTransfer(rows, async (onSent) => {
      if (deposit) {
        if (!bitcoinAccount) throw new Error("Connect Xverse first");
        return executeBitcoinDeposit({ account: bitcoinAccount, recipient, sats, signal, report, onSent });
      }
      if (!evmWallet) throw new Error("Connect a wallet first");
      const attempt = await createSendAttempt({ config, chainId: ViaTestnet.id, signal, reviewed: evmWallet });
      try {
        return await executeViaWithdrawal({ attempt, chainId: ViaTestnet.id, rpcUrl: VIA_RPC_URL, sats, recipient, report, onSent });
      } finally {
        attempt.release();
      }
    });
    const explorerUrl = explorerUrlOf(txHash);
    return {
      txHash,
      explorerUrl,
      type: route.direction,
      amount: draft,
      tokenSymbol: route.token.symbol,
      sourceNetworkName: route.fromNetwork.displayName,
      destinationNetworkName: route.toNetwork.displayName,
    };
  });

  const validationMessage = (() => {
    const walletLabel = fromBitcoin ? "Bitcoin" : "EVM";
    if (!source.isConnected) return `Connect your ${walletLabel} wallet to ${mode}`;
    if (!source.isCorrectNetwork) return `Switch to the correct ${walletLabel} network`;
    if (!recipient.trim()) return "Connect wallet or enter address manually";
    if (!verifyRecipientAddress(recipient, route.toNetwork.type, BRIDGE_CONFIG.defaultNetwork)) return `Enter a valid ${route.toNetwork.displayName} address`;
    if (parsed.status === "empty") return "Enter transfer amount";
    if (parsed.status === "invalid") return parsed.error;
    if (parsed.units < minSats) return `Minimum amount is ${btc(minSats)} BTC (${minSats.toLocaleString()} sats)`;
    // Reserve only shapes Max: typed amount may use it, and deposit is refused later when fee does not fit.
    if (parsed.units > (balance.sats ?? 0n)) return "Amount is more than the available balance";
    return "";
  })();
  const canSubmit = validationMessage === "" && sats !== undefined && !transfer.isPending;

  const changeMode = (next: BridgeMode) => {
    setMode(next);
    setDraft("");
    setManualRecipient(null);
    transfer.reset();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    const evmWallet = evm.address && evm.connector ? { address: evm.address, connectorUid: evm.connector.uid } : undefined;
    transfer.submit({ route, draft, sats, recipient, fee, bitcoinAccount: bitcoin.account, evmWallet });
  };

  const handleReset = () => {
    transfer.reset();
    setDraft("");
    setManualRecipient(null);
  };

  const shown = transfer.submitted;
  const netReceive = (amount: bigint, quote: number | undefined) => (quote === undefined ? "—" : btc(amount > BigInt(quote) ? amount - BigInt(quote) : 0n));
  // Transfer with unknown outcome links to its transaction: Bitcoin id exists before broadcast.
  const cause = transfer.error instanceof TransferUnconfirmedError ? transfer.error.cause : transfer.error;
  const unknownOutcome = cause instanceof BroadcastOutcomeUnknownError ? cause : null;
  const sentHash = transfer.error instanceof TransferUnconfirmedError ? transfer.error.txHash : unknownOutcome?.txId;
  const sentLink = sentHash && transfer.submitted ? sourceExplorerUrl(transfer.submitted.route, sentHash) : "";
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
            <NetworkLaneSelector route={route} onSwap={() => changeMode(mode === "deposit" ? "withdraw" : "deposit")} />
            <SourceWalletBanner
              {...source}
              targetNetworkLabel={route.fromNetwork.displayName}
              onConnect={fromBitcoin ? () => bitcoin.connect.mutate() : () => openConnect(true)}
              onSwitchNetwork={fromBitcoin ? () => bitcoin.switchNetwork.mutate() : () => switchChain({ chainId: ViaTestnet.id })}
            />
            {hasBalance && (
              <div className="space-y-2 mb-8">
                <TransferAmountInput value={draft} onChange={setDraft} onMax={() => setDraft(btc(maxSats > 0n ? maxSats : 0n))} unit={unit} placeHolder="0.0" />
                {parsed.status === "invalid" && <p role="alert" className="text-sm text-red-600">{parsed.error}</p>}
              </div>
            )}
            <div className="mb-6">
              <AvailableBalanceDisplay balance={balance.sats === undefined ? null : btc(balance.sats)} unit={unit} isLoading={balance.isLoading} />
            </div>
            {hasBalance && (
              <div className="mb-6">
                <AmountSlider value={sats === undefined ? 0 : Number(btc(sats))} max={Number(btc(maxSats > 0n ? maxSats : 0n))} onChange={(value) => setDraft(value.toFixed(L1_BTC_DECIMALS))} unit={unit} />
              </div>
            )}
            <div className="mb-8">
              <TransactionSummaryCard amount={draft} fee={fee === undefined ? "—" : `${fee} sats`} feeKind="viaVerifier" netReceive={sats === undefined ? "—" : netReceive(sats, fee)} unit={unit} />
            </div>
            <RecipientAddressSection route={route} manual={manualRecipient} onManualChange={setManualRecipient} />
            {transfer.errorMessage && (
              <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {transfer.errorMessage}
                {sentLink && (
                  <>
                    {" "}
                    <a href={sentLink} target="_blank" rel="noopener noreferrer" className="underline">
                      Open the transaction in the explorer
                    </a>
                  </>
                )}
              </div>
            )}
            <BridgeSubmitButton mode={mode} canSubmit={canSubmit} isSubmitting={transfer.isPending} validationMessage={validationMessage} />
          </form>

          {shown && (
            <ApprovalModal
              open={transfer.isPending}
              step={transfer.step}
              onCancel={transfer.canCancel ? transfer.cancel : undefined}
              transactionData={{
                fromAmount: shown.draft,
                toAmount: netReceive(shown.sats, shown.fee),
                fromToken: shown.route.token,
                toToken: shown.route.token,
                fromNetwork: shown.route.fromNetwork,
                toNetwork: shown.route.toNetwork,
                recipientAddress: shown.recipient,
                networkFee: shown.fee === undefined ? undefined : `${shown.fee.toLocaleString()} sats`,
                networkFeeKind: "viaVerifier",
              }}
            />
          )}
          <TransactionSuccessDialog open={transfer.result !== undefined} onOpenChange={(open) => !open && handleReset()} result={transfer.result ?? null} onReset={handleReset} />
        </div>
      </div>
    </div>
  );
}
