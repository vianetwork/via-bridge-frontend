interface AvailableBalanceDisplayProps {
  balance: string | null;
  unit: string;
  isLoading: boolean;
}

export function AvailableBalanceDisplay({
  balance,
  unit,
  isLoading,
}: AvailableBalanceDisplayProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 border border-blue-100 rounded-lg px-4 py-3 shadow-xs">
      <span className="text-sm font-medium text-slate-600">Available Balance</span>
      {isLoading ? (
        <div className="w-32 h-6 rounded bg-blue-100 animate-pulse" />
      ) : (
        <span className="text-base font-bold text-slate-900 tabular-nums">
          {balance === null ? "—" : `${balance} ${unit}`}
        </span>
      )}
    </div>
  );
}
