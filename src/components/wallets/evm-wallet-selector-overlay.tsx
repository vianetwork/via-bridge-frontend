"use client";

import dynamic from "next/dynamic";

// Browser only: selector reads injected providers and window, which crash during prerender.
const WalletsSelectorContainer = dynamic(() => import("./selector-container"), { ssr: false });

// Full-screen layer lets clicks through. Only selector itself captures them.
export function EvmWalletSelectorOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, pointerEvents: "none" }}>
      <div style={{ pointerEvents: "auto" }}>
        <WalletsSelectorContainer initialOpen={true} onClose={onClose} showTrigger={false} />
      </div>
    </div>
  );
}
