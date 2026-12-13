import { ArrowRightLeft } from "lucide-react";
import Image from "next/image";
import type { Network } from "@/lib/networks";
import type { BridgeRoute } from "@/services/bridge/types";

function NetworkChip({ label, network }: { label: "From" | "To"; network: Network }) {
  const { displayName, icon } = network;
  return (
    <div className="min-w-0 rounded-xl sm:rounded-2xl bg-white px-2 sm:px-4 py-2 sm:py-3 text-left shadow-xs">
      <div className="text-[10px] sm:text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 flex items-center gap-1 sm:gap-2">
        <div
          aria-hidden
          className="size-5 sm:size-6 shrink-0 rounded-lg bg-slate-100 hidden min-[360px]:flex items-center justify-center overflow-hidden text-xs text-slate-600"
        >
          {icon ? <Image src={icon} alt="" width={24} height={24} /> : displayName[0]}
        </div>
        <span className="text-[13px] leading-4 sm:text-base font-semibold text-slate-900">
          {displayName}
        </span>
      </div>
    </div>
  );
}

export function NetworkLaneSelector({ route, onSwap }: { route: BridgeRoute; onSwap: () => void }) {
  return (
    <div className="mb-4 sm:mb-8 grid grid-cols-[1fr_auto_1fr] gap-1.5 sm:gap-4 rounded-2xl bg-slate-50 border border-slate-200 p-1.5 sm:p-4">
      <NetworkChip label="From" network={route.fromNetwork} />
      <button
        type="button"
        onClick={onSwap}
        className="self-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 shadow-xs p-2 sm:p-2.5"
        aria-label="Swap networks"
      >
        <ArrowRightLeft className="size-5" />
      </button>
      <NetworkChip label="To" network={route.toNetwork} />
    </div>
  );
}
