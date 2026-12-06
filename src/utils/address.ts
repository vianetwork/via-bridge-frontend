// src/utils/address.ts
import { isAddress, getAddress } from "viem";
import * as btc from "@scure/btc-signer";
import { SYSTEM_CONTRACTS_ADDRESSES_RANGE} from "@/services/constants";
import { BTC_NETWORK_PARAMS } from "@/services/networks/bitcoin";
import type { BitcoinNetwork } from "@/services/bitcoin/types";

/**
 * Mask a wallet address for logging/display.
 * Examples:
 * - maskAddress("0xA1B2C3D4E5F6G7H8I9J0") => "0xA1B2C3...9J0"
 * - maskAddress("bc1qxyz...") => "bc1qxy...xyz"
 */
export function maskAddress(address: string, visibleStart = 6, visibleEnd = 4): string {
  if (!address) return "";
  const len = address.length;
  const minLen = visibleStart + visibleEnd + 3; // +3 for "..."
  if (len <= minLen) return address;
  return `${address.slice(0, visibleStart)}...${address.slice(-visibleEnd)}`;
}

/**
 * Bitcoin Recipient must be SegWit or Taproot address of given network.
 * Decoding checks checksum and prefix: typos and other networks' addresses fail.
 */
function verifyBitcoinAddress(address: string, network: BitcoinNetwork): boolean {
  try {
    const decoded = btc.Address(BTC_NETWORK_PARAMS[network]).decode(address);
    return decoded.type === "wpkh" || decoded.type === "wsh" || decoded.type === "tr";
  } catch {
    return false;
  }
}

/**
 * Verify an EVM address (VIA, Ethereum, etc.).
 *
 * Validate that the address is a valid address format
 * Validate that the address is not a system contract address
 *
 * @params address - The address to validate
 * @returns true if valid, false otherwise
 */
function verifyEvmAddress(address: string): boolean {
  if (!address) return false;

  try {
    // Check if valid EVM address format
    if (!isAddress(address)) return false;

    // Normalize to checksummed address
    const normalizedAddress = getAddress(address);

    // Check if the address is not a system contract address
    // System contracts are below the treshold defined in constants
    const invalidReceiverBn = BigInt(SYSTEM_CONTRACTS_ADDRESSES_RANGE);
    const recipientAddressBn = BigInt(normalizedAddress);

    return recipientAddressBn > invalidReceiverBn;
  } catch {
    return false;
  }
}

/** Checks Recipient for destination: EVM address, or Bitcoin address of `bitcoinNetwork`. */
export function verifyRecipientAddress(address: string, networkType: "bitcoin" | "evm", bitcoinNetwork: BitcoinNetwork): boolean {
  if (!address) return false;
  return networkType === "bitcoin" ? verifyBitcoinAddress(address, bitcoinNetwork) : verifyEvmAddress(address);
}
