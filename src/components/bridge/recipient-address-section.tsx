"use client";

import AddressFieldWithWallet from "@/components/address-field-with-wallet";
import { cn } from "@/lib/utils";
import type { BridgeRoute } from "@/services/bridge/types";

interface RecipientAddressSectionProps {
  route: BridgeRoute;
  manual: string | null;
  onManualChange: (value: string | null) => void;
  className?: string;
}

/** Recipient field for route's destination network. */
export function RecipientAddressSection({
  route,
  manual,
  onManualChange,
  className,
}: RecipientAddressSectionProps) {
  const { toNetwork } = route;
  return (
    <div className={cn("mb-4 sm:mb-8", className)}>
      <AddressFieldWithWallet
        mode={toNetwork.type === "evm" ? "via" : "bitcoin"}
        label={`Recipient ${toNetwork.displayName} Address`}
        placeholder={toNetwork.type === "evm" ? "0x..." : "bc1..."}
        manual={manual}
        onManualChange={onManualChange}
      />
    </div>
  );
}
