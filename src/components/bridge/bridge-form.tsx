// src/components/bridge/bridge-form.tsx
"use client";
import {useState, useMemo, useEffect} from "react";
import { EvmWalletSelectorOverlay } from "@/components/wallets/evm-wallet-selector-overlay";
import { cn } from "@/lib/utils";
import { useBridgeSubmit } from "@/hooks/use-bridge-submit";
import { useBalance} from "@/hooks/use-balance";
import { verifyRecipientAddress} from "@/utils/address";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { useWalletStore } from "@/store/wallet-store";
import { Layer } from "@/services/config";

import {
  BridgeModeTabs,
  type BridgeMode,
  NetworkLaneSelector,
  TransferAmountInput,
  AvailableBalanceDisplay,
  AmountSlider,
  TransactionSummaryCard,
  RecipientAddressSection,
  BridgeSubmitButton,
  TransactionSuccessDialog,
  SourceWalletBanner,
} from "./index";
import ApprovalModal from "@/components/approval-modal";
import {useDebounce} from "@/hooks/use-debounce";
import { toL1Amount } from "@/helpers";
import { formatUnits } from "ethers";
import { btcToSats, parseTokenAmount } from "@/utils/token-amount";
import {
  FEE_RESERVE_BTC,
  FEE_RESERVE_SATS,
  MIN_DEPOSIT_BTC,
  MIN_DEPOSIT_SATS,
  MIN_WITHDRAW_BTC,
  MIN_WITHDRAW_SATS,
} from "@/services/constants";


interface BridgeFormProps {
  /** Initial mode */
  initialMode?: BridgeMode;
  /** Additional CSS classes */
  className?: string;
}

/**
 * Bridge Form
 *
 * Main form component for the bridge page that combines deposit and withdrawal functionality
 *
 * @example
 * ```tsx
 * <BridgeForm initialMode="deposit" />
 * ```
 *
 * Flow:
 * 1. User selects a mode (deposit/withdraw)
 * 2. User enters the transfer amount
 * 3. User provides recipient address (wallet or manual)
 * 4. User confirms transfer details and initiates transfer
 */
export function BridgeForm({ initialMode = "deposit", className}:  BridgeFormProps) {
  const [mode, setMode] = useState<BridgeMode>(initialMode);
  const [amount, setAmount] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [showEvmWalletSelector, setShowEvmWalletSelector] = useState(false);

  // Use custom hook for submission logic
  const { isSubmitting, successResult, submit, reset: resetSubmit, cancel } = useBridgeSubmit();

  // Get wallet data and connection states from store
  const { bitcoinAddress, bitcoinPublicKey, viaAddress, isXverseConnected, isMetamaskConnected, isCorrectBitcoinNetwork, isCorrectViaNetwork, connectXverse, switchNetwork } = useWalletStore();

  const {
    //isLoadingFeeEstimation,
    feeEstimation: storeFeeEstimation,
    fetchFeeEstimation,
    fetchDepositFeeEstimation,
  } = useWalletStore();
  
  // Debounce amount to avoid excessive API calls
  const debouncedAmount = useDebounce(amount, 600);

  // Fetch fee estimation when debounced amount changes
  useEffect(() => {
    const amountStr = String(debouncedAmount ?? "").trim();
    if (!amountStr) return;

    const sats = toL1Amount(amountStr);
    if (!Number.isFinite(sats) || sats <= 0) return;

    if (mode === "deposit") {
      fetchDepositFeeEstimation(sats);
    } else {
      fetchFeeEstimation(sats);
    }
  }, [debouncedAmount, mode, fetchFeeEstimation, fetchDepositFeeEstimation]);

  const route = useMemo(() => GetCurrentRoute(mode), [mode]);
  const unit = route.token.symbol;


  // Fetch balance using the hook
  const { balance, isLoading: isLoadingBalance } = useBalance({
    networkType: route.fromNetwork.type,
    address: route.fromNetwork.type === "bitcoin" ? bitcoinAddress : viaAddress,
    token: route.token,
  });

  // One strict parse drives validation, the summary and the signed PSBT. parseFloat accepted "0.001000009"
  // while signing truncated it to 0.001 BTC: what was shown was not what was signed.
  const parsedAmount = useMemo(() => parseTokenAmount(amount, 8), [amount]);
  const amountSats = parsedAmount.baseUnits ?? 0n;
  const amountNumber = Number(amountSats) / 100_000_000;

  // calculate max amount (balance - fee reserve for deposits)
  const maxAmount = useMemo(() => {
    if (!balance) return 0;
    const bal = parseFloat(balance);
    if (!Number.isFinite(bal)) return 0;

    // Fee reserve only needed for Bitcoin as source (to cover tx fees)
    const feeReserve = route.fromNetwork.type === "bitcoin" ? FEE_RESERVE_BTC : 0;
    return Math.max(0, bal - feeReserve);
  }, [balance, route.fromNetwork.type]);

  // Get minimum amount based on a direction
  const minAmount = mode === "deposit" ? MIN_DEPOSIT_BTC : MIN_WITHDRAW_BTC;
  const minAmountSats = mode === "deposit" ? MIN_DEPOSIT_SATS : MIN_WITHDRAW_SATS;

  // calculate net receive in sats
  const amountInSats = Number(amountSats);
  const netReceive = Math.max(0, amountInSats - (storeFeeEstimation?.fee ?? 0));

  // Source wallet validation based on route direction
  // Deposit BTC to VIA: need Bitcoin wallet (e.g., Xverse) to send from
  // Withdraw VIA to BTC: need EVM wallet to send from
  const sourceWalletStatus = useMemo(() => {
    const sourceType = route.fromNetwork.type;

    if (sourceType === "bitcoin") {
      // Bitcoin -> VIA deposit requires a Bitcoin wallet (e.g., Xverse) as source
      const isConnected = isXverseConnected && !!bitcoinAddress && !!bitcoinPublicKey;
      const isCorrectNetwork = isCorrectBitcoinNetwork;
      return {
        isConnected,
        isCorrectNetwork,
        isReady: isConnected && isCorrectNetwork,
        walletType: "bitcoin" as const,
      };
    } else {
      // VIA -> external withdrawal requires EVM wallet as source
      const isConnected = isMetamaskConnected && !!viaAddress;
      const isCorrectNetwork = isCorrectViaNetwork;
      return {
        isConnected,
        isCorrectNetwork,
        isReady: isConnected && isCorrectNetwork,
        walletType: "evm" as const,
      };
    }
  }, [route.fromNetwork.type, isXverseConnected, isMetamaskConnected, bitcoinAddress, bitcoinPublicKey, viaAddress, isCorrectBitcoinNetwork, isCorrectViaNetwork]);

  // validation
  const hasAmount = amountSats > 0n;
  const isAmountValid = !parsedAmount.error && amountSats >= BigInt(minAmountSats);
  const isAmountBelowMin = hasAmount && amountSats < BigInt(minAmountSats);
  
  const hasRecipientAddress = recipientAddress.trim().length > 0;

  // validate the recipient address based on destination network
  const isRecipientValid = useMemo(() => {
    if (!hasRecipientAddress) return false;
    return verifyRecipientAddress(recipientAddress, route.toNetwork.type);
  }, [recipientAddress, route.toNetwork.type, hasRecipientAddress]);

  const canSubmit = isAmountValid && isRecipientValid && sourceWalletStatus.isReady && !isSubmitting;

  // validation message for the button
  const validationMessage = (() => {
    const walletLabel = sourceWalletStatus.walletType === "bitcoin" ? "Bitcoin" : "EVM";
    if (!sourceWalletStatus.isConnected) {
      return `Connect your ${walletLabel} wallet to ${mode}`;
    }
    if (!sourceWalletStatus.isCorrectNetwork) {
      return `Switch to the correct ${walletLabel} network`;
    }
    if (!hasRecipientAddress) {
      return "Connect wallet or enter address manually";
    }
    if (!isRecipientValid) {
      return `Enter a valid ${route.toNetwork.displayName} address`;
    }
    if (parsedAmount.error) {
      return parsedAmount.error;
    }
    if (!hasAmount) {
      return "Enter transfer amount";
    }
    if (isAmountBelowMin) {
      return `Minimum amount is ${minAmount} BTC (${minAmountSats.toLocaleString()} sats)`;
    }
    return "";
  })();

  const handleChangeMode = (newMode: BridgeMode) => {
    setMode(newMode);
    setAmount("");
    setRecipientAddress("");
  };

  // Integer sats: maxAmount.toFixed(8) could round up past the spendable balance.
  const handleMaxAmount = () => {
    if (!balance) return;
    const reserve = route.fromNetwork.type === "bitcoin" ? BigInt(FEE_RESERVE_SATS) : 0n;
    const maxSats = btcToSats(balance) - reserve;
    setAmount(maxSats > 0n ? formatUnits(maxSats, 8) : "0");
  };

  const handleSliderChange = (value: number) => {
    setAmount(value.toFixed(8));
  };

  const handleSwap = () => {
    setMode(mode === "deposit" ? "withdraw" : "deposit");
    setAmount("");
    setRecipientAddress("");
  };

  // Handler for connecting source wallet
  const handleConnectSourceWallet = () => {
    if (sourceWalletStatus.walletType === "bitcoin") {
      connectXverse();
    } else {
      setShowEvmWalletSelector(true);
    }
  };

  // Handler for switching source wallet network
  const handleSwitchSourceNetwork = () => {
    // Bitcoin wallet -> switch to Bitcoin network (L1)
    // EVM wallet -> switch to VIA network (L2)
    const targetLayer = sourceWalletStatus.walletType === "bitcoin" ? Layer.L1 : Layer.L2;
    switchNetwork(targetLayer);
  };

// Handle reset after a successful transaction
  const handleReset = () => {
    resetSubmit();
    setAmount("");
    setRecipientAddress("");
  };

  const handleSubmit = async  (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setApprovalOpen(true);

    await submit({
      route,
      amount,
      recipientAddress,
      bitcoinAddress,
      bitcoinPublicKey,
    });

    setApprovalOpen(false);
  };

  const handleCancelTransfer = () => {
    cancel();
    setApprovalOpen(false);
  };

  return (
    <div className={cn("w-full flex justify-center py-8 px-4", className)}>
      <div className="w-full max-w-4xl">
      {/*Mode tabs*/}
      <BridgeModeTabs mode={mode} onModeChange={handleChangeMode} />

      {/*Card container*/}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs">
        {/*Title*/}
        <div className="text-center mb-4 pt-8 px-8">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">Via Network Bridge</h1>
          <p className="text-sm text-slate-600">Bridge assets securely</p>
        </div>
        <form onSubmit={handleSubmit} className="px-8 pb-8">
          {/*Network Lane*/}
          <NetworkLaneSelector route={route} onSwap={handleSwap} />

          {/*Source Wallet Banner - prompt user to connect the wallet they are sending FROM*/}
          <SourceWalletBanner walletType={sourceWalletStatus.walletType} isConnected={sourceWalletStatus.isConnected} isCorrectNetwork={sourceWalletStatus.isCorrectNetwork} targetNetworkLabel={route.fromNetwork.displayName} onConnect={handleConnectSourceWallet} onSwitchNetwork={handleSwitchSourceNetwork}/>

          {/*Amount section conditionally shown if a balance is available*/}
          { balance && parseFloat(balance) > 0 && (
            <div className="space-y-6 mb-8">
              <TransferAmountInput value={amount} onChange={setAmount} onMax={handleMaxAmount} unit={unit} placeHolder="0.0" maxDisabled={!balance || parseFloat(balance) <= 0} error={parsedAmount.error}/>
            </div>
          )}

          <div className="mb-6">
            <AvailableBalanceDisplay balance={balance} unit={unit} isLoading={isLoadingBalance} />
          </div>

          {/*Amount slider conditionally shown if balance is available*/}
          {balance && parseFloat(balance) > 0 &&(
            <div className="mb-6">
              <AmountSlider value={amountNumber} max={maxAmount} onChange={handleSliderChange} unit={unit}/>
            </div>
          )}

          {/*Transaction Summary*/}
          <div className="mb-8">
            <TransactionSummaryCard amount={amount} fee={`${storeFeeEstimation?.fee ?? 0} sats`} feeKind="viaVerifier" netReceive={(netReceive / 100_000_000).toFixed(8)} unit={unit}/>
          </div>

          {/*Recipient Address*/}
          <RecipientAddressSection route={route} value={recipientAddress} onChange={setRecipientAddress} />

          {/*Submit button*/}
          <BridgeSubmitButton mode={mode} canSubmit={canSubmit} isSubmitting={isSubmitting} validationMessage={validationMessage}/>

        </form>

        <ApprovalModal open={approvalOpen} onOpenChange={setApprovalOpen} onCancel={handleCancelTransfer} direction={mode} title="Waiting for Approval"
        transactionData={{
          fromAmount: amount,
          toAmount: storeFeeEstimation ? ((amountInSats - storeFeeEstimation.fee) / 100_000_000).toFixed(8) : undefined,
          fromToken: route.token,
          toToken: route.token,
          fromNetwork: route.fromNetwork,
          toNetwork: route.toNetwork,
          recipientAddress,
          networkFee: storeFeeEstimation ? `${storeFeeEstimation.fee.toLocaleString()} sats` : undefined,
          networkFeeKind: "viaVerifier",
        }}
        />

        {/* Success Dialog */}
        <TransactionSuccessDialog
          open={successResult !== null}
          onOpenChange={(open) => !open && handleReset()}
          result={successResult}
          onReset={handleReset}
        />
      </div>

      {/* EVM Wallet Selector Modal */}
      {showEvmWalletSelector && (
        <EvmWalletSelectorOverlay onClose={() => setShowEvmWalletSelector(false)} />
      )}
      </div>
    </div>
  );
}
