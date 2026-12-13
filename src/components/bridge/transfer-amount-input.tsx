"use client";

import { useId } from "react";

interface TransferAmountInputProps {
  value: string;
  onChange: (value: string) => void;
  onMax: () => void;
  unit: string;
}

export function TransferAmountInput({ value, onChange, onMax, unit }: TransferAmountInputProps) {
  const id = useId();
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:flex">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        Transfer Amount
      </label>
      <div className="relative col-span-2 row-start-2 min-w-0 flex-1">
        <input
          id={id}
          aria-describedby={`${id}-unit`}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0.0"
          className="w-full rounded-md border border-slate-300 py-3 pl-4 pr-20 text-xl font-semibold text-slate-900 tabular-nums focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
        <span
          id={`${id}-unit`}
          className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500"
        >
          {unit}
        </span>
      </div>
      <button
        type="button"
        onClick={onMax}
        className="rounded-md border border-slate-300 p-2 sm:px-6 sm:py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
      >
        Use maximum
      </button>
    </div>
  );
}
