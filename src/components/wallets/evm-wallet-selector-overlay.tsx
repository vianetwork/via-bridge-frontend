"use client";

import dynamic from "next/dynamic";

// Wallet selector reads injected providers on window: it cannot render on server.
const WalletsSelectorContainer = dynamic(() => import("./selector-container"), { ssr: false });

// Fixed wrapper keeps selector's empty padded block out of page layout.
export function EvmWalletSelectorOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, pointerEvents: "none" }}>
      <div style={{ pointerEvents: "auto" }}>
        <WalletsSelectorContainer initialOpen={true} onClose={onClose} showTrigger={false} />
      </div>
    </div>
  );
}
