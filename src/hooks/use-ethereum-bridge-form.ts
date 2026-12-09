"use client";

import { useMemo, useState } from "react";
import { formatUnits } from "ethers";
import { getAddress, type Address } from "viem";
import { useConfig, useConnection, useReadContract } from "wagmi";
import { useSwitchNetwork } from "@/hooks/use-switch-network";
import { useRecipientWallet } from "@/components/address-field-with-wallet";
import type { BridgeMode } from "@/components/bridge/bridge-mode-tabs";
import type { TransactionResult } from "@/components/bridge/transaction-success-dialog";
import { useAaveData } from "@/hooks/use-aave-data";
import { useTransfer } from "@/hooks/use-transfer";
import { useVaultMetrics } from "@/hooks/use-vault-metrics";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { createSendAttempt, type ReviewedWallet } from "@/lib/wallet/send-attempt";
import { getEvmTxExplorerUrl } from "@/services/bridge/explorer";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { TransferUnconfirmedError, trackSentTransfer } from "@/services/bridge/sent-transfer";
import type { BridgeRoute } from "@/services/bridge/types";
import { ERC20_ABI } from "@/services/ethereum/abis";
import { getAssetAddress, SUPPORTED_ASSETS, type SupportedAsset } from "@/services/ethereum/config";
import { executeEthereumDeposit, executeEthereumWithdrawal } from "@/services/ethereum/execute";
import { BRIDGE_CONFIG } from "@/services/config";
import { useTransactionStore } from "@/store/transaction-store";
import { verifyRecipientAddress } from "@/utils/address";
import { parseAmountDraft } from "@/utils/token-amount";

/** Everything one USDC transfer is sent with, fixed when person submits. */
interface Submitted {
  route: BridgeRoute;
  asset: SupportedAsset;
  isYield: boolean;
  draft: string;
  units: bigint;
  /** Symbol of what is sent: token for Deposit, vault's share token for Withdrawal. */
  unit: string;
  recipient: Address;
  wallet: ReviewedWallet;
}

const vaultOf = (vaults: { standard: string; yieldBearing: string }, isYield: boolean) => getAddress(isYield ? vaults.yieldBearing : vaults.standard);

export function useEthereumBridgeForm() {
  const [mode, setMode] = useState<BridgeMode>("deposit");
  const defaultAsset = SUPPORTED_ASSETS.find((asset) => asset.active) ?? SUPPORTED_ASSETS[0];
  const [selectedAssetSymbol, setSelectedAssetSymbol] = useState(defaultAsset.symbol);
  const [isYieldEnabled, setIsYieldEnabled] = useState(true);
  const [draft, setDraft] = useState("");
  const [manualRecipient, setManualRecipient] = useState<string | null>(null);
  const [isClaimModalOpen, setClaimModalOpen] = useState(false);

  const config = useConfig();
  const evm = useConnection();
  const { mutate: switchChain, isPending: isSwitchingNetwork } = useSwitchNetwork();
  const addLocalTransaction = useTransactionStore((state) => state.addLocalTransaction);
  const removeLocalTransaction = useTransactionStore((state) => state.removeLocalTransaction);

  const isDeposit = mode === "deposit";
  const route = useMemo(() => GetCurrentRoute(mode, "ethereum"), [mode]);
  const sourceChainId = isDeposit ? EthereumSepolia.id : ViaTestnet.id;
  const selectedAsset = SUPPORTED_ASSETS.find((asset) => asset.symbol === selectedAssetSymbol) ?? defaultAsset;
  const { decimals } = selectedAsset;

  const { apys: aaveApys, isLoading: isLoadingApy } = useAaveData();
  const { metrics: vaultMetrics, isLoading: isLoadingVaultMetrics } = useVaultMetrics({ assetSymbol: selectedAssetSymbol, isYieldEnabled });

  // Deposit spends token on Ethereum. Withdrawal spends vault's shares on Via, which Via vault itself holds as token.
  const viaVault = vaultOf(selectedAsset.vaultAddresses.via, isYieldEnabled);
  const balanceRead = useReadContract({
    abi: ERC20_ABI,
    address: isDeposit ? getAddress(getAssetAddress(selectedAsset)) : viaVault,
    functionName: "balanceOf",
    args: evm.address && [evm.address],
    chainId: sourceChainId,
    query: { enabled: evm.address !== undefined },
  });
  const balanceUnits = evm.address ? balanceRead.data : undefined;

  const parsed = parseAmountDraft(draft, decimals);
  const units = parsed.status === "valid" ? parsed.units : undefined;
  const recipientWallet = useRecipientWallet(isDeposit ? "via" : "ethereum");
  const recipient = manualRecipient ?? recipientWallet.address ?? "";

  const amountUnit = isYieldEnabled && !isDeposit ? selectedAsset.l2ValueSymbol || `v${selectedAsset.symbol}` : selectedAsset.symbol;
  const source = {
    isConnected: evm.address !== undefined,
    isCorrectNetwork: evm.chainId === sourceChainId,
  };

  const transfer = useTransfer(async ({ route, asset, isYield, draft, units, unit, recipient, wallet }: Submitted, { signal, report }): Promise<TransactionResult> => {
    const deposit = route.direction === "deposit";
    const chainId = deposit ? EthereumSepolia.id : ViaTestnet.id;
    const explorerUrlOf = (hash: string) => getEvmTxExplorerUrl(route.fromNetwork, hash) ?? "";
    const rows = {
      add: (hash: string) =>
        addLocalTransaction({
          type: route.direction,
          amount: draft,
          status: "Pending",
          txHash: hash,
          symbol: unit,
          ...(deposit ? { l1ExplorerUrl: explorerUrlOf(hash) || undefined } : { l2ExplorerUrl: explorerUrlOf(hash) || undefined }),
        }),
      remove: removeLocalTransaction,
    };
    const { txHash } = await trackSentTransfer(rows, async (onSent) => {
      const attempt = await createSendAttempt({ config, chainId, signal, reviewed: wallet });
      try {
        const context = { config, attempt, chainId, report, onSent };
        const receipt = deposit
          ? await executeEthereumDeposit(context, {
              token: getAddress(getAssetAddress(asset)),
              vault: vaultOf(asset.vaultAddresses.ethereum, isYield),
              amount: units,
              recipient,
            })
          : await executeEthereumWithdrawal(context, { vault: vaultOf(asset.vaultAddresses.via, isYield), shares: units, recipient });
        return { txHash: receipt.transactionHash };
      } finally {
        attempt.release();
      }
    });
    return {
      txHash,
      explorerUrl: explorerUrlOf(txHash) || "#",
      type: route.direction,
      amount: draft,
      tokenSymbol: unit,
      sourceNetworkName: route.fromNetwork.displayName,
      destinationNetworkName: route.toNetwork.displayName,
    };
  });

  const validationMessage = (() => {
    if (!source.isConnected) return "Connect your EVM wallet";
    if (!source.isCorrectNetwork) return `Switch to ${route.fromNetwork.displayName}`;
    if (!recipient.trim()) return "Connect wallet or enter address manually";
    if (!verifyRecipientAddress(recipient, "evm", BRIDGE_CONFIG.defaultNetwork)) return `Enter a valid ${route.toNetwork.displayName} address`;
    if (parsed.status === "empty") return "Enter transfer amount";
    if (parsed.status === "invalid") return parsed.error;
    if (balanceUnits !== undefined && parsed.units > balanceUnits) return "Amount is more than the available balance";
    return "";
  })();
  const canSubmit = validationMessage === "" && units !== undefined && !transfer.isPending;

  const resetForm = () => {
    transfer.reset();
    setDraft("");
    setManualRecipient(null);
  };
  const changeMode = (next: BridgeMode) => {
    setMode(next);
    resetForm();
  };

  return {
    mode,
    setMode: changeMode,
    toggleMode: () => changeMode(isDeposit ? "withdraw" : "deposit"),
    selectedAssetSymbol,
    setSelectedAssetSymbol,
    selectedAsset,
    isYieldEnabled,
    setIsYieldEnabled,
    draft,
    setDraft,
    amountError: parsed.status === "invalid" ? parsed.error : null,
    /** Amount as number, for slider and conversion preview only. What is sent is `units`. */
    inputAmount: units === undefined ? 0 : Number(formatUnits(units, decimals)),
    balance: balanceUnits === undefined ? null : formatUnits(balanceUnits, decimals),
    maxAmount: balanceUnits === undefined ? 0 : Number(formatUnits(balanceUnits, decimals)),
    isLoadingBalance: balanceRead.isLoading,
    handleMax: () => balanceUnits !== undefined && setDraft(formatUnits(balanceUnits, decimals)),
    handleSliderChange: (value: number) => setDraft(value.toFixed(decimals)),
    amountUnit,
    route,
    source,
    isSwitchingNetwork,
    switchToSourceNetwork: () => switchChain({ chainId: sourceChainId }),
    aaveApys,
    isLoadingApy,
    vaultMetrics,
    isLoadingVaultMetrics,
    manualRecipient,
    setManualRecipient,
    validationMessage,
    canSubmit,
    submit: () => {
      if (!canSubmit || !evm.address || !evm.connector) return;
      const wallet = { address: evm.address, connectorUid: evm.connector.uid };
      transfer.submit({ route, asset: selectedAsset, isYield: isYieldEnabled, draft, units, unit: amountUnit, recipient: getAddress(recipient), wallet });
    },
    transfer,
    /** Explorer page of transfer that was sent with unknown outcome. */
    sentExplorerUrl:
      transfer.error instanceof TransferUnconfirmedError && transfer.submitted ? (getEvmTxExplorerUrl(transfer.submitted.route.fromNetwork, transfer.error.txHash) ?? undefined) : undefined,
    resetForm,
    isClaimModalOpen,
    setClaimModalOpen,
  };
}
