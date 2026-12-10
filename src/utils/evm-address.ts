import { isAddress } from "viem";
import { SYSTEM_CONTRACTS_ADDRESSES_RANGE } from "@/services/constants";

/** EVM Recipient: address with valid checksum, above system contracts, which hold no person's funds. */
export const isEvmRecipient = (address: string) =>
  isAddress(address) && BigInt(address) > BigInt(SYSTEM_CONTRACTS_ADDRESSES_RANGE);
