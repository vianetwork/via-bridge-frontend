import * as btc from "@scure/btc-signer";
import { BTC_NETWORK_PARAMS } from "@/services/networks/bitcoin";
import type { BitcoinNetwork } from "@/services/bitcoin/types";

/**
 * Bitcoin Recipient must be SegWit or Taproot address of given network.
 * Decoding checks checksum and prefix: typos and other networks' addresses fail.
 */
export function isBitcoinRecipient(address: string, network: BitcoinNetwork): boolean {
  try {
    const decoded = btc.Address(BTC_NETWORK_PARAMS[network]).decode(address);
    return decoded.type === "wpkh" || decoded.type === "wsh" || decoded.type === "tr";
  } catch {
    return false;
  }
}
