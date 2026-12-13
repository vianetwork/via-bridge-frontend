import { BridgePage } from "@/components/bridge/bridge-page";
import BridgeInterface from "@/components/bridge-interface";

export default function BitcoinBridgePage() {
  return (
    <BridgePage bridge="bitcoin">
      <BridgeInterface />
    </BridgePage>
  );
}
