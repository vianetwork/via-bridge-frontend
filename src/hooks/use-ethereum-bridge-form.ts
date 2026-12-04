// src/hooks/use-ethereum-bridge-form.ts
"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useChainId, useSwitchChain } from "wagmi";
import { toast } from "sonner";
import { getWalletClient, type Connector } from "@wagmi/core";

import { wagmiConfig } from "@/lib/wagmi/config";
import { getAddChainParams } from "@/lib/wagmi/chains";
import { clientToSigner } from "@/lib/wagmi/client-to-signer";
import { freezeConnection } from "@/lib/wagmi/connection";
import { SUPPORTED_ASSETS } from "@/services/ethereum/config";
import { useWalletState } from "@/hooks/use-wallet-state";
import { useWalletStore } from "@/store/wallet-store";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { useAaveData } from "@/hooks/use-aave-data";
import { useVaultMetrics } from "@/hooks/use-vault-metrics";
import { useEthereumBalance } from "@/hooks/use-ethereum-balance";
import { executeEthereumDeposit } from "@/services/ethereum/deposit";
import { executeEthereumWithdraw } from "@/services/ethereum/withdraw";
import { parseTokenAmount } from "@/utils/token-amount";
import { isAbortError } from "@/utils/promise";

import type { BridgeMode } from "@/components/bridge/bridge-mode-tabs";
import type { SupportedAsset } from "@/services/ethereum/config";
import type { TransactionResult } from "@/hooks/use-bridge-submit";

type EthereumSubmitOperation = "deposit" | "withdraw";

// The one place a failed submit ends: shown inline and as a toast, never rethrown.
// Rethrowing reached a button onClick that ignores the promise, an unhandled rejection.
function handleEthereumBridgeSubmitError(
  error: unknown,
  operation: EthereumSubmitOperation,
  setSubmitError: (message: string) => void
): void {
  if (isAbortError(error)) {
    toast.info("Transfer cancelled");
    return;
  }

  const title = operation === "deposit" ? "Deposit failed" : "Withdraw failed";
  const message = error instanceof Error ? error.message : title;
  setSubmitError(message);
  toast.error(title, { description: message });
}

export interface UseEthereumBridgeFormResult {
  mode: BridgeMode;
  setMode: (mode: BridgeMode) => void;
  toggleMode: () => void;

  selectedAssetSymbol: string;
  setSelectedAssetSymbol: (symbol: string) => void;
  selectedAsset: SupportedAsset;

  isYieldEnabled: boolean;
  setIsYieldEnabled: (enabled: boolean) => void;

  amount: string;
  setAmount: (value: string) => void;
  inputAmount: number;
  maxAmount: number;
  amountUnit: string;
  parsedAmount: ReturnType<typeof parseTokenAmount>;
  isAmountValid: boolean;
  amountError: string | null;
  handleAmountChange: (value: string) => void;
  handleMax: () => void;
  handleSliderChange: (value: number) => void;

  route: ReturnType<typeof GetCurrentRoute>;
  isSwitchingNetwork: boolean;
  ensureOnSourceNetwork: (connector?: Connector) => Promise<void>;

  balance: string | null;
  walletBalance: number;
  isLoadingBalance: boolean;
  refetchBalance: () => void;

  aaveApys: Record<string, string>;
  isLoadingApy: boolean;
  vaultMetrics: ReturnType<typeof useVaultMetrics>["metrics"];
  isLoadingVaultMetrics: boolean;

  submitDeposit: () => Promise<void>;
  submitWithdraw: () => Promise<void>;
  cancelSubmit: () => void;
  isSubmitting: boolean;
  approvalOpen: boolean;
  setApprovalOpen: (open: boolean) => void;
  submitError: string | null;
  successResult: TransactionResult | null;
  resetSuccessResult: () => void;

  recipientAddress: string;
  setRecipientAddress: (value: string) => void;

  isClaimModalOpen: boolean;
  setClaimModalOpen: (open: boolean) => void;
  readyWithdrawalsCount: number;
  setReadyWithdrawalsCount: (count: number) => void;
}

export function useEthereumBridgeForm(): UseEthereumBridgeFormResult {
  const [mode, setMode] = useState<BridgeMode>("deposit");

  const defaultAsset = SUPPORTED_ASSETS.find((a) => a.active) || SUPPORTED_ASSETS[0];
  const [selectedAssetSymbol, setSelectedAssetSymbol] = useState(defaultAsset.symbol);
  const [isYieldEnabled, setIsYieldEnabled] = useState(true);
  const [amount, setAmount] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<TransactionResult | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [isClaimModalOpen, setClaimModalOpen] = useState(false);
  const [readyWithdrawalsCount, setReadyWithdrawalsCount] = useState(0);

  const { isMetamaskConnected, isCorrectL1Network, isCorrectViaNetwork, viaAddress } = useWalletState();
  const { addLocalTransaction } = useWalletStore();

  const route = useMemo(() => GetCurrentRoute(mode, "ethereum"), [mode]);
  const targetChainId = route.fromNetwork.chainId!;

  const selectedAsset = useMemo(() => SUPPORTED_ASSETS.find((a) => a.symbol === selectedAssetSymbol) || defaultAsset, [defaultAsset, selectedAssetSymbol]);

  const currentChainId = useChainId();
  const { mutateAsync: switchChainAsync, isPending } = useSwitchChain();

  const addEthereumChainParameter = useMemo(() => getAddChainParams(targetChainId), [targetChainId]);

  // Without `connector`, wagmi switches whichever connector is current.
  const ensureOnSourceNetwork = useCallback(async (connector?: Connector) => {
    if (!targetChainId) throw new Error("Route is missing fromNetwork.chainId");
    // No-op if already on the correct chain/network
    if (currentChainId === targetChainId) return;

    const args = addEthereumChainParameter
      ? { chainId: targetChainId, addEthereumChainParameter, connector }
      : { chainId: targetChainId, connector };
    await switchChainAsync(args);
  }, [targetChainId, currentChainId, addEthereumChainParameter, switchChainAsync]);

  const { apys: aaveApys, isLoading: isLoadingApy } = useAaveData();
  const { metrics: vaultMetrics, isLoading: isLoadingVaultMetrics } = useVaultMetrics({ assetSymbol: selectedAssetSymbol, isYieldEnabled});

  const inputAmount = parseFloat(amount) || 0;
  const isCorrectNetworkForBalance = mode === "deposit" ? isCorrectL1Network : isCorrectViaNetwork;

  const viaVaultAddress = isYieldEnabled
    ? selectedAsset.vaultAddresses.via.yieldBearing
    : selectedAsset.vaultAddresses.via.standard;
  const balanceTokenAddress = mode === "deposit" ? selectedAsset.addresses.sepolia : viaVaultAddress;

  const { balance, isLoading: isLoadingBalance, refetch: refetchBalance } = useEthereumBalance({
    tokenAddress: balanceTokenAddress,
    walletAddress: viaAddress,
    decimals: selectedAsset.decimals,
    isOnCorrectNetwork: isCorrectNetworkForBalance,
    isConnected: isMetamaskConnected,
  });

  const walletBalance = balance ? parseFloat(balance) : 0;
  const maxAmount = walletBalance || 0;

  const amountUnit = (isYieldEnabled && mode === "withdraw")
    ? (selectedAsset.l2ValueSymbol || `v${selectedAsset.symbol}`)
    : selectedAsset.symbol;

  const parsedAmount = useMemo(() => parseTokenAmount(amount, selectedAsset.decimals), [amount, selectedAsset.decimals]);

  const amountError = parsedAmount.error || null;
  const isAmountValid = parsedAmount.baseUnits !== undefined && !parsedAmount.error;

  // Keep what the user typed so validation can flag it. Repairing input changed amounts: "0,5" became "05".
  // A comma is accepted as the decimal separator; anything else invalid stays visible as an error.
  const handleAmountChange = (value: string) => {
    setAmount(value.replace(",", "."));
  };

  // balance is formatUnits output: exact, unlike a float round-trip.
  const handleMax = () => {
    if (balance) setAmount(balance);
  };

  // AmountSlider emits the raw token amount (0..max), not a percentage.
  const handleSliderChange = (value: number) => {
    setAmount(value.toFixed(selectedAsset.decimals));
  };

  const prepareSubmissionSigner = useCallback(async () => {
    if (!isAmountValid) {
      const message = amountError || "Invalid amount";
      setSubmitError(message);
      toast.error("Invalid amount", { description: message });
      return null;
    }

    // Signer, chain switch and every write stay on connector and account seen here.
    const { address, connector, assertUnchanged } = freezeConnection(wagmiConfig);
    await ensureOnSourceNetwork(connector);

    const walletClient = await getWalletClient(wagmiConfig, { chainId: targetChainId, connector, account: address });
    if (!walletClient) throw new Error("Wallet not ready");
    return { signer: clientToSigner(walletClient), assertConnection: assertUnchanged };
  }, [isAmountValid, amountError, ensureOnSourceNetwork, targetChainId]);

  // Deposit and withdraw share one submit lifecycle: abort handle, approval dialog, history entry, success view.
  const submit = useCallback(async (type: BridgeMode) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const prepared = await prepareSubmissionSigner();
      if (!prepared) return;

      setApprovalOpen(true);

      const params = { asset: selectedAsset, amount, isYield: isYieldEnabled, ...prepared, signal: controller.signal };
      const result = type === "deposit"
        ? await executeEthereumDeposit({ ...params, recipientViaAddress: recipientAddress })
        : await executeEthereumWithdraw({ ...params, recipientEthereumAddress: recipientAddress });

      const explorerUrl = result.l1ExplorerUrl
        ?? (route.fromNetwork.blockExplorerUrl
          ? `${route.fromNetwork.blockExplorerUrl.replace(/\/+$/, "")}/tx/${result.txHash}`
          : "#");
      const sourceExplorerUrl = explorerUrl === "#" ? undefined : explorerUrl;

      addLocalTransaction({
        type,
        amount,
        status: "Pending",
        txHash: result.txHash,
        // Source chain is L1 for deposits, L2 for withdrawals.
        ...(type === "deposit" ? { l1ExplorerUrl: sourceExplorerUrl } : { l2ExplorerUrl: sourceExplorerUrl }),
        symbol: selectedAsset.symbol,
      });

      setSuccessResult({
        txHash: result.txHash,
        explorerUrl,
        type,
        amount,
        tokenSymbol: selectedAsset.symbol,
        sourceNetworkName: route.fromNetwork.displayName,
        destinationNetworkName: route.toNetwork.displayName,
      });

      toast.success(type === "deposit" ? "Deposit submitted" : "Withdrawal submitted!", { description: `Transaction: ${result.txHash}` });
    } catch (error: unknown) {
      handleEthereumBridgeSubmitError(error, type, setSubmitError);
    } finally {
      setIsSubmitting(false);
      setApprovalOpen(false);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }, [prepareSubmissionSigner, selectedAsset, amount, recipientAddress, isYieldEnabled, route, addLocalTransaction]);

  const submitDeposit = useCallback(() => submit("deposit"), [submit]);
  const submitWithdraw = useCallback(() => submit("withdraw"), [submit]);

  const cancelSubmit = useCallback(() => {
    abortControllerRef.current?.abort();
    setApprovalOpen(false);
  }, []);

  const resetSuccessResult = useCallback(() => {
    setSuccessResult(null);
    setAmount("");
    setRecipientAddress("");
    setSubmitError(null);
  }, []);

  const toggleMode = () => {
    setMode(mode === "deposit" ? "withdraw" : "deposit");
    setAmount("");
  };

  return {
    mode,
    setMode,
    toggleMode,
    selectedAssetSymbol,
    setSelectedAssetSymbol,
    selectedAsset,
    isYieldEnabled,
    setIsYieldEnabled,
    amount,
    setAmount,
    inputAmount,
    maxAmount,
    amountUnit,
    parsedAmount,
    isAmountValid,
    amountError,
    handleAmountChange,
    handleMax,
    handleSliderChange,
    route,
    isSwitchingNetwork: isPending,
    ensureOnSourceNetwork,
    balance,
    walletBalance,
    isLoadingBalance,
    refetchBalance,
    aaveApys,
    isLoadingApy,
    vaultMetrics,
    isLoadingVaultMetrics,
    submitDeposit,
    submitWithdraw,
    cancelSubmit,
    isSubmitting,
    approvalOpen,
    setApprovalOpen,
    submitError,
    successResult,
    resetSuccessResult,
    recipientAddress,
    setRecipientAddress,
    isClaimModalOpen,
    setClaimModalOpen,
    readyWithdrawalsCount,
    setReadyWithdrawalsCount,
  };
}
