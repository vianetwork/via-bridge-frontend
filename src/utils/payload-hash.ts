import { encodeAbiParameters, isAddress, keccak256, parseAbiParameters, type Hex } from "viem";

const PAYLOAD = parseAbiParameters("uint256, uint8, address, address, uint256");

/**
 * Withdrawal's payload hash, computed as vault does.
 * Mixed-case address with wrong checksum is refused.
 * Vault: `keccak256(abi.encode(vaultNonce, uint8(2), l1Vault, receiver, shares))`.
 */
export function computeWithdrawalPayloadHash(
  vaultNonce: string | bigint,
  l1Vault: string,
  receiver: string,
  shares: string | bigint,
): Hex {
  if (!isAddress(l1Vault) || !isAddress(receiver))
    throw new Error("A withdrawal address is not valid");
  return keccak256(
    encodeAbiParameters(PAYLOAD, [BigInt(vaultNonce), 2, l1Vault, receiver, BigInt(shares)]),
  );
}
