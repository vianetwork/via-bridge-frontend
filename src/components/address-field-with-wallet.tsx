"use client";

import { AlertTriangle, Wallet, Copy, CheckCircle2 } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { connectXverse, useConnectDialog } from "@/components/wallets/connect-dialog";
import { useRecipientWallet, type Mode } from "@/hooks/use-recipient-wallet";
import { maskAddress } from "@/utils/mask-address";

interface AddressFieldWithWalletProps {
  mode: Mode;
  label?: string;
  placeholder?: string;
  /** Typed Recipient, or `null` while wallet's address is used. Owner derives Recipient from this and wallet. */
  manual: string | null;
  onManualChange: (value: string | null) => void;
  allowManualOverride?: boolean;
  className?: string;
}

export default function AddressFieldWithWallet({
  mode,
  label,
  className,
  allowManualOverride = true,
  manual,
  onManualChange,
  placeholder,
}: AddressFieldWithWalletProps) {
  const isEvm = mode !== "bitcoin";
  const openConnect = useConnectDialog((state) => state.setOpen);
  const wallet = useRecipientWallet(mode);
  const { connected, correctNetwork } = wallet;
  const walletAddress = wallet.address ?? "";
  const [copied, setCopied] = useState(false);

  const showManual = manual !== null;
  const value = manual ?? walletAddress;
  const usingWallet = !showManual && !!walletAddress;
  const usingManual = showManual && manual.trim() !== "";
  const computedPlaceholder = placeholder ?? (isEvm ? "0x..." : "bc1...");
  const networkName = { via: "Via", ethereum: "Ethereum", bitcoin: "Bitcoin" }[mode];
  let recipientSource = "Unknown";
  if (usingManual) recipientSource = "Manual";
  else if (usingWallet) recipientSource = "Wallet";
  const computedLabel = label ?? `Recipient ${networkName} Address`;

  const handleManualChange = (e: ChangeEvent<HTMLInputElement>) => onManualChange(e.target.value);

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(walletAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const handleConnectWallet = () =>
    wallet.connect ? connectXverse(wallet.connect) : openConnect(true);

  return (
    <div className={className ? `mb-8 ${className}` : "mb-4 sm:mb-8"}>
      {/* Header: Field label and source pill */}
      <div className="flex items-center justify-between mb-2 sm:mb-4">
        <label className="text-sm font-semibold text-slate-900 sm:uppercase tracking-wide">
          {computedLabel}
        </label>
        {(usingWallet || usingManual) && (
          <div
            className={`hidden sm:block text-[10px] font-semibold px-3 py-1 rounded-full border shadow-xs ${usingManual ? "border-slate-300 text-slate-700 bg-white" : "border-blue-200 text-blue-700 bg-blue-50"}`}
          >
            {usingManual ? "Source: Manual" : "Source: Wallet"}
          </div>
        )}
      </div>

      {/* Screen-reader only: announce source changes non-visually */}
      <span className="sr-only" aria-live="polite">
        Recipient source: {recipientSource}
      </span>

      {/* Connected but on the wrong network -> nudge to switch */}
      {connected && !correctNetwork && (
        <div className="bg-linear-to-r from-amber-50 to-amber-100 border-2 border-amber-300 rounded-xl px-4 py-3.5 shadow-md mb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-amber-200 rounded-full flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-700" strokeWidth={2.5} />
              </div>
              <div>
                <div className="font-semibold text-sm text-amber-900 mb-0.5">
                  Wrong Network Detected
                </div>
                <div className="text-xs text-amber-700">
                  {`Switch to the ${networkName} network`} to auto-fill address
                </div>
              </div>
            </div>
            <button
              type="button"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-white border-2 border-amber-400 text-amber-900 hover:bg-amber-50 shadow-xs"
              onClick={wallet.switchNetwork}
            >
              Switch Network
            </button>
          </div>
        </div>
      )}

      {/* Connected + correct network + wallet address + not manually overriding -> Show 'using wallet' summary */}
      {connected && correctNetwork && walletAddress && !showManual && (
        <div className="bg-linear-to-br from-blue-50 to-indigo-50 border-2 border-blue-200 rounded-xl p-3 sm:p-5 shadow-sm sm:shadow-lg mb-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <div className="w-10 h-10 bg-blue-500 rounded-xl hidden sm:flex items-center justify-center shrink-0 shadow-md">
                <Wallet className="w-5 h-5 text-white" strokeWidth={2} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <div className="font-semibold text-sm text-blue-900 mb-1">Wallet Connected</div>
                    <div className="text-xs text-blue-700">
                      Funds will be sent to your connected wallet
                    </div>
                  </div>
                  <button
                    type="button"
                    className="px-2 sm:px-4 py-2 text-xs font-semibold rounded-lg border-2 border-blue-300 bg-white text-blue-700 hover:bg-blue-50 shadow-xs whitespace-nowrap flex items-center gap-1.5 ml-3"
                    onClick={handleCopyAddress}
                    aria-label="Copy address to clipboard"
                  >
                    {copied ? (
                      <>
                        <CheckCircle2 className="w-3 h-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <div className="flex-1 bg-white border border-blue-200 rounded-lg px-2 sm:px-3 py-2 font-mono text-xs sm:text-sm text-slate-900 shadow-xs">
                    {maskAddress(walletAddress)}
                  </div>
                  {allowManualOverride && (
                    <button
                      type="button"
                      className="px-2 sm:px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-xs whitespace-nowrap"
                      onClick={() => onManualChange("")}
                    >
                      Use Different
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Not connected -> Prompt to connect wallet */}
      {!connected && (
        <div className="border-2 border-dashed border-blue-400 bg-linear-to-br from-blue-50 to-white rounded-xl p-3 sm:p-6 shadow-sm sm:shadow-md mb-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 bg-blue-500 rounded-xl hidden sm:flex items-center justify-center shrink-0 shadow-lg">
              <Wallet className="w-6 h-6 text-white" strokeWidth={2} />
            </div>
            <div className="flex-1">
              <div className="font-semibold text-base text-slate-900 mb-1">
                {isEvm ? "Connect Your EVM Wallet" : "Connect Your Bitcoin Wallet"}
              </div>
              <div className="text-sm text-slate-600 mb-4">
                Your recipient address will be automatically filled in for maximum safety
              </div>
              <div className="flex flex-wrap gap-2 sm:gap-3">
                <button
                  type="button"
                  className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-3 sm:px-5 py-2.5 text-sm font-semibold shadow-md hover:shadow-lg transition-all"
                  onClick={handleConnectWallet}
                >
                  {isEvm ? "Connect Wallet" : "Connect Xverse"}
                </button>
                {allowManualOverride && (
                  <button
                    type="button"
                    className="text-slate-700 bg-white border-2 border-slate-300 rounded-lg px-3 sm:px-5 py-2.5 text-sm font-medium hover:bg-slate-50 shadow-xs"
                    onClick={() => onManualChange("")}
                  >
                    Enter Manually Instead
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual entry section */}
      {showManual && (
        <div className="space-y-4">
          {/* While connected, allow switching back to the wallet address */}
          {walletAddress && (
            <div className="bg-slate-50 border border-slate-300 rounded-lg p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center">
                    <Wallet className="w-4 h-4 text-blue-600" strokeWidth={2} />
                  </div>
                  <div>
                    <div className="font-medium text-sm text-slate-900">Wallet Available</div>
                    <div className="text-xs text-slate-600">
                      Switch back to use {maskAddress(walletAddress)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-xs"
                  onClick={() => onManualChange(null)}
                >
                  Use Wallet
                </button>
              </div>
            </div>
          )}

          {/* Manual input field */}
          {/* autoFocus: the field mounts when the person asks to type an address. */}
          <input
            type="text"
            autoFocus
            placeholder={computedPlaceholder}
            value={manual ?? ""}
            onChange={handleManualChange}
            className="w-full font-mono border-2 border-dashed border-slate-400 bg-slate-50 focus:border-blue-500 focus:bg-white rounded-lg px-4 py-4 text-base focus:outline-hidden focus:ring-2 focus:ring-blue-200 shadow-inner placeholder:text-slate-400 transition-all"
            aria-label={computedLabel}
          />
          {/* Security Warning - shown when using manual entry */}
          {usingManual && (
            <div className="bg-white border-2 border-amber-400 rounded-xl overflow-hidden shadow-lg">
              <div className="bg-linear-to-r from-amber-100 to-amber-50 px-5 py-3 border-b-2 border-amber-400">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-700" strokeWidth={2.5} />
                  <span className="font-bold text-sm text-amber-900">
                    Critical: Verify Recipient Address
                  </span>
                </div>
              </div>
              <div className="p-5 bg-amber-50/50">
                <div className="space-y-3 text-sm text-amber-900">
                  <div className="flex items-start gap-3">
                    <div className="w-5 h-5 bg-amber-200 rounded-full flex items-center justify-center shrink-0 mt-0.5">
                      <span className="text-amber-900 font-bold text-xs">1</span>
                    </div>
                    <div>
                      <div className="font-semibold mb-0.5">Irreversible Transaction</div>
                      <div className="text-xs text-amber-800">
                        Funds sent to incorrect addresses cannot be recovered under any
                        circumstances
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-5 h-5 bg-amber-200 rounded-full flex items-center justify-center shrink-0 mt-0.5">
                      <span className="text-amber-900 font-bold text-xs">2</span>
                    </div>
                    <div>
                      <div className="font-semibold mb-0.5">Verify Every Character</div>
                      <div className="text-xs text-amber-800">
                        Double-check the complete address before proceeding with transfer
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-5 h-5 bg-amber-200 rounded-full flex items-center justify-center shrink-0 mt-0.5">
                      <span className="text-amber-900 font-bold text-xs">3</span>
                    </div>
                    <div>
                      <div className="font-semibold mb-0.5">Recommended: Use Wallet Connection</div>
                      <div className="text-xs text-amber-800">
                        Connecting your wallet eliminates manual entry errors and provides
                        additional security
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live preview of the recipient and source */}
          {value && (
            <div className="bg-slate-100 border border-slate-300 rounded-lg px-4 py-3 shadow-xs">
              <div className="text-xs text-slate-600 mb-1">Recipient Address Preview:</div>
              <div className="font-mono text-sm text-slate-900 font-medium">
                {maskAddress(value)}
                <span className={`ml-2 ${usingManual ? "text-slate-700" : "text-blue-700"}`}>
                  • {usingManual ? "Manual Entry" : "From Wallet"}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
