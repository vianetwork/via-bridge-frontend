import { BridgePage } from "@/components/bridge/bridge-page";
import { EthereumBridgeForm } from "@/components/ethereum-bridge/ethereum-bridge-form";

export default function EthereumBridgePage() {
  return (
    <BridgePage bridge="ethereum">
      <EthereumBridgeForm />
    </BridgePage>
  );
}
