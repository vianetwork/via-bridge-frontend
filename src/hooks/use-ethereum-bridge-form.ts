"use client";

import { useState } from "react";
import { erc20Abi, formatUnits, getAddress, type Address } from "viem";
import { useConfig, useReadContract } from "wagmi";
import { useSwitchNetwork } from "@/hooks/use-switch-network";
import { useConnectedEvm } from "@/hooks/use-recipient-wallet";
import type { Direction, TransferReview, TransferSummary } from "@/services/bridge/types";
import { useTransfer } from "@/hooks/use-transfer";
import { depositRefusal, formatDown, useVaultQuote, type Read } from "@/hooks/use-vault-quote";
import { EthereumSepolia, ViaTestnet } from "@/lib/networks";
import { createSendAttempt, type ReviewedWallet } from "@/lib/wallet/send-attempt";
import { routeFor } from "@/services/bridge/routes";
import {
  trackSentTransfer,
  unconfirmedLink,
  type SentTransfer,
} from "@/services/bridge/sent-transfer";
import type { BridgeRoute } from "@/services/bridge/types";
import { getAssetAddress, SUPPORTED_ASSETS, type SupportedAsset } from "@/services/ethereum/config";
import { executeEthereumDeposit, executeEthereumWithdrawal } from "@/services/ethereum/execute";
import { savedRowsOf } from "@/store/transaction-store";
import { isEvmRecipient } from "@/utils/evm-address";
import { parseAmountDraft } from "@/utils/token-amount";

/** Everything one USDC transfer is sent with, fixed when person submits. */
interface Submitted {
  route: BridgeRoute;
  asset: SupportedAsset;
  isYield: boolean;
  draft: string;
  units: bigint;
  /** Decimals of what is sent, read from its contract. */
  decimals: number;
  /** Symbol of what is sent: token for Deposit, vault's share token for Withdrawal. */
  unit: string;
  recipient: Address;
  wallet: ReviewedWallet;
  review: TransferReview;
}

const vaultOf = (vaults: { standard: string; yieldBearing: string }, isYield: boolean) =>
  getAddress(isYield ? vaults.yieldBearing : vaults.standard);

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

/** Read as text: "…" until known, `failed` when it could not be read. */
function textOf<T>(
  read: Read<T>,
  format: (value: T) => string | undefined,
  failed: string,
): string {
  if (read.status === "error") return failed;
  return (read.status === "ready" && format(read.value)) || "…";
}

const NOTE = {
  deposit: "Shares are minted at the vault's rate when the deposit reaches Ethereum.",
  withdraw: "The payout is set on Ethereum when the withdrawal batch finalizes.",
};

export function useEthereumBridgeForm() {
  const [mode, setMode] = useState<Direction>("deposit");
  const selectedAsset = SUPPORTED_ASSETS.find((asset) => asset.active) ?? SUPPORTED_ASSETS[0];
  const [isYieldEnabled, setIsYieldEnabled] = useState(true);
  const [draft, setDraft] = useState("");
  const [manualRecipient, setManualRecipient] = useState<string | null>(null);
  const [isClaimModalOpen, setClaimModalOpen] = useState(false);

  const config = useConfig();
  const evm = useConnectedEvm();
  const { mutate: switchChain, isPending: isSwitchingNetwork } = useSwitchNetwork();

  const isDeposit = mode === "deposit";
  const route = routeFor("ethereum", mode);
  const sourceChainId = isDeposit ? EthereumSepolia.id : ViaTestnet.id;
  const shareSymbol = selectedAsset.l2ValueSymbol || `v${selectedAsset.symbol}`;

  // Deposit spends token on Ethereum. Withdrawal spends Via vault's shares, which Via vault itself holds as token.
  // Decimals come from what is spent, so a failed Ethereum read never blocks a Withdrawal.
  const spent = {
    chainId: sourceChainId,
    abi: erc20Abi,
    address: isDeposit
      ? getAddress(getAssetAddress(selectedAsset))
      : vaultOf(selectedAsset.vaultAddresses.via, isYieldEnabled),
  } as const;
  const decimalsRead = useReadContract({
    ...spent,
    functionName: "decimals",
    query: { staleTime: 300_000 },
  });
  const balanceRead = useReadContract({
    ...spent,
    functionName: "balanceOf",
    args: evm && [evm.address],
    query: { enabled: !!evm },
  });
  const decimals = decimalsRead.data;
  const balanceUnits = evm ? balanceRead.data : undefined;

  const parsed = parseAmountDraft(draft, decimals ?? selectedAsset.decimals);
  const units = parsed.status === "valid" && decimals !== undefined ? parsed.units : undefined;
  const recipient = manualRecipient ?? evm?.address ?? "";
  const amountUnit = isYieldEnabled && !isDeposit ? shareSymbol : selectedAsset.symbol;
  const receiveUnit = isYieldEnabled && isDeposit ? shareSymbol : selectedAsset.symbol;

  const quote = useVaultQuote({
    deposit: isDeposit,
    vault: vaultOf(selectedAsset.vaultAddresses.ethereum, isYieldEnabled),
    assetDecimals: selectedAsset.decimals,
    units: isYieldEnabled ? units : undefined,
  });
  const { estimate, receiveDecimals } = quote;

  const source = {
    isConnected: !!evm,
    isCorrectNetwork: evm?.chainId === sourceChainId,
  };

  const transfer = useTransfer(
    async (
      { route, asset, isYield, draft, units, decimals, unit, recipient, wallet }: Submitted,
      { signal, report },
    ): Promise<SentTransfer> => {
      const deposit = route.direction === "deposit";
      const chainId = deposit ? EthereumSepolia.id : ViaTestnet.id;
      const rows = savedRowsOf(chainId, (hash) => ({
        type: route.direction,
        chainId,
        hash,
        from: wallet.address,
        amount: formatUnits(units, decimals),
        symbol: unit,
      }));
      const { txHash, savedOnDevice } = await trackSentTransfer(
        route.fromNetwork,
        rows,
        async (onSent, onDispatch) => {
          const attempt = await createSendAttempt({ config, chainId, signal, reviewed: wallet });
          try {
            const context = {
              config,
              attempt,
              chainId,
              report,
              onSent,
              onDispatch,
              onTransaction: rows.learn,
            };
            const receipt = deposit
              ? await executeEthereumDeposit(context, {
                  token: getAddress(getAssetAddress(asset)),
                  vault: vaultOf(asset.vaultAddresses.ethereum, isYield),
                  amount: units,
                  recipient,
                })
              : await executeEthereumWithdrawal(context, {
                  vault: vaultOf(asset.vaultAddresses.via, isYield),
                  shares: units,
                  recipient,
                });
            return { txHash: receipt.transactionHash };
          } finally {
            attempt.release();
          }
        },
      );
      return { route, amount: draft, symbol: unit, hash: txHash, savedOnDevice };
    },
  );

  const receive = ((): string => {
    if (!isYieldEnabled) return `${draft.trim() || "0"} ${receiveUnit}`;
    if (estimate.status === "error") return "Estimate unavailable";
    if (estimate.status !== "ready" || receiveDecimals === undefined)
      return units === undefined ? "—" : "…";
    return `${formatUnits(estimate.value, receiveDecimals)} ${receiveUnit}`;
  })();
  const summary: TransferSummary = {
    amount: `${draft.trim() || "0"} ${amountUnit}`,
    fee: "Estimated in wallet",
    feeKind: "networkGas",
    receive,
    estimated: isYieldEnabled,
    note: isYieldEnabled ? NOTE[mode] : undefined,
  };

  const validationMessage = (() => {
    if (!selectedAsset.active) return "This asset is closed to new transfers";
    if (!source.isConnected) return "Connect your EVM wallet";
    if (!source.isCorrectNetwork) return `Switch to ${route.fromNetwork.displayName}`;
    if (!recipient.trim()) return "Connect wallet or enter address manually";
    if (!isEvmRecipient(recipient)) return `Enter a valid ${route.toNetwork.displayName} address`;
    if (parsed.status === "empty") return "Enter transfer amount";
    if (parsed.status === "invalid") return parsed.error;
    if (decimalsRead.isError || balanceRead.isError) return "Could not read your balance";
    if (decimals === undefined || balanceUnits === undefined || balanceRead.isFetching)
      return "Reading your balance…";
    if (parsed.units > balanceUnits) return "Amount is more than the available balance";
    // A Withdrawal is sent without estimate: its payout is set later on Ethereum.
    return isYieldEnabled && isDeposit ? depositRefusal(estimate) : "";
  })();
  const canSubmit =
    validationMessage === "" &&
    units !== undefined &&
    decimals !== undefined &&
    !transfer.isPending &&
    !transfer.blocked;

  const resetForm = () => {
    if (transfer.isPending) return;
    transfer.reset();
    setDraft("");
    setManualRecipient(null);
  };
  const changeMode = (next: Direction) => {
    if (transfer.isPending) return;
    setMode(next);
    resetForm();
  };
  const whenIdle =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      if (!transfer.isPending) set(value);
    };

  return {
    mode,
    setMode: changeMode,
    toggleMode: () => changeMode(isDeposit ? "withdraw" : "deposit"),
    selectedAsset,
    address: evm?.address,
    isYieldEnabled,
    setIsYieldEnabled: whenIdle(setIsYieldEnabled),
    draft,
    setDraft,
    amountError: parsed.status === "invalid" ? parsed.error : null,
    /** Amount as number, for slider only. What is sent is `units`. */
    inputAmount:
      units === undefined || decimals === undefined ? 0 : Number(formatUnits(units, decimals)),
    balance:
      balanceUnits === undefined || decimals === undefined
        ? null
        : formatUnits(balanceUnits, decimals),
    maxAmount:
      balanceUnits === undefined || decimals === undefined
        ? 0
        : Number(formatUnits(balanceUnits, decimals)),
    decimals: decimals ?? selectedAsset.decimals,
    isLoadingBalance: balanceRead.isLoading || decimalsRead.isLoading,
    retryBalance:
      decimalsRead.isError || balanceRead.isError
        ? () => void Promise.all([decimalsRead.refetch(), balanceRead.refetch()])
        : undefined,
    handleMax: () =>
      balanceUnits !== undefined &&
      decimals !== undefined &&
      setDraft(formatUnits(balanceUnits, decimals)),
    handleSliderChange: (value: number) =>
      setDraft(value.toFixed(decimals ?? selectedAsset.decimals)),
    amountUnit,
    route,
    source,
    isSwitchingNetwork,
    switchToSourceNetwork: () => switchChain({ chainId: sourceChainId }),
    /** Vault card figures. Yield is not measured yet, so none is shown as the vault's. */
    vault: {
      apy: isYieldEnabled ? "Unavailable" : "None",
      tvl: textOf(
        quote.tvl,
        (assets) => usd.format(Number(formatUnits(assets, selectedAsset.decimals))),
        "Could not be read",
      ),
      rate: isYieldEnabled
        ? `1 ${amountUnit} ≈ ${textOf(quote.rate, (one) => (receiveDecimals === undefined ? undefined : formatDown(one, receiveDecimals, 4)), "unavailable")} ${receiveUnit}`
        : null,
    },
    summary,
    manualRecipient,
    setManualRecipient: whenIdle(setManualRecipient),
    validationMessage,
    canSubmit,
    submit: () => {
      if (!canSubmit || units === undefined || decimals === undefined || !evm) return;
      const wallet = { address: evm.address, connectorUid: evm.connector.uid };
      const review = {
        ...summary,
        fromNetwork: route.fromNetwork,
        toNetwork: route.toNetwork,
        recipient,
      };
      transfer.submit({
        route,
        asset: selectedAsset,
        isYield: isYieldEnabled,
        draft,
        units,
        decimals,
        unit: amountUnit,
        recipient: getAddress(recipient),
        wallet,
        review,
      });
    },
    transfer,
    /** Explorer page of transfer that was sent with unknown outcome. */
    sentExplorerUrl: unconfirmedLink(transfer.error, transfer.submitted?.route),
    resetForm,
    isClaimModalOpen,
    setClaimModalOpen,
  };
}
