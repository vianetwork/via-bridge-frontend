// src/components/bridge/transfer-amount-input.tsx
"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";

interface TransferAmountInputProps {
  value: string;
  onChange: (value: string) => void;
  onMax: () => void;
  unit: string;
  placeHolder?: string;
  maxDisabled?: boolean;
  disabled?: boolean;
  className?: string;
  /** Validation message for the current value, shown once the field has lost focus. */
  error?: string | null;
}

/**
 * Transfer Amount Input
 *
 * A styled input for entering transfer amounts with:
 * - Large, readable font for the amount
 * - Unit display (BTC/VIA) on the right
 * - MAX button to fill maximum available amount
 * - Tabular numbers for aligned digits
 *
 * @example
 * ```tsx
 * <TransferAmountInput
 *   value={amount}
 *   onChange={setAmount}
 *   onMax={handleMax}
 *   unit="BTC"
 *   maxDisabled={!balance}
 * />
 * ```
 */
export function TransferAmountInput({ value, onChange, onMax, unit, placeHolder, maxDisabled, disabled = false, className, error } : TransferAmountInputProps) {
  const id = useId();
  // Errors wait for blur: a half-typed amount like "0." is not a mistake yet.
  const [blurred, setBlurred] = useState(false);
  const shownError = blurred && error ? error : null;
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {/*Label*/}
      <label htmlFor={`${id}-amount`} className="text-sm font-medium text-slate-700 block">
        Transfer Amount
      </label>

      {/*Input row*/}
      <div className="flex-1 relative">
        <input id={`${id}-amount`} type="text" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => setBlurred(true)} placeholder={placeHolder} disabled={disabled}
               aria-invalid={shownError ? true : undefined} aria-describedby={shownError ? `${id}-error` : undefined}
               className={cn("w-full px-4 py-3 pr-16", "text-xl font-semibold text-slate-900 rounded-md", shownError ? "border border-red-500" : "border border-slate-300", "focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-blue-500", "tabular-nums", "disabled:bg-slate-50 disabled:text-slate-400")} />
        {/*Unit display*/}
        <div className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500"> {unit}</div>
      </div>

      {/*Max button*/}
      <button type="button" onClick={onMax} disabled={maxDisabled || disabled} className={cn("px-6 py-3", "border border-slate-300 rounded-md", "text-sm font-medium text-slate-700", "hover:bg-slate-50 transition-colors", "disabled:opacity-50 disabled:cursor-not-allowed")}>Use maximum</button>
      {shownError && <p id={`${id}-error`} className="basis-full text-sm text-red-600">{shownError}</p>}
    </div>
  );
}
