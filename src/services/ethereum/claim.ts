// src/services/ethereum/claim.ts
import { ethers } from "ethers";
import { isAddressEqual, parseAbi, parseEventLogs, type Address, type Hex, type Log } from "viem";
import { BRIDGE_ABI} from "@/services/ethereum/abis";
import type { ReadinessFact } from "@/services/ethereum/claim-status";
import type { NetworkInfo } from "@/services/bridge/types";
import { prepareWrite } from "@/services/ethereum/preflight";

export interface ExecuteEthereumClaims {
  // Destination network vault lives on.
  network: NetworkInfo;
  l1VaultAddress: string;
  nonce: string;
  shares: string;
  l1Receiver: string;
  payloadHash: string;
  signer: ethers.JsonRpcSigner;
  /** Throws unless wallet connection claim started with remains active. */
  assertConnection: () => void;
}

export interface ExecuteEthereumClaimResult {
  txHash: string;
  // True only when receipt holds vault's WithdrawalClaimed event for this withdrawal.
  claimed: boolean;
}

/**
 * Claims pending withdrawal on Ethereum L1 after it has been finalized.
 *
 * @throws {Error} If vault address, receiver address, nonce or shares are invalid
 * @throws {Error} If wallet is not on `network` with signer's account, or vault has no code
 */
export async function executeEthereumClaim(params: ExecuteEthereumClaims): Promise<ExecuteEthereumClaimResult> {
  const { network, l1VaultAddress, nonce, shares, l1Receiver, payloadHash, signer, assertConnection } = params;

  if (!ethers.isAddress(l1VaultAddress)) throw new Error("Invalid L1 vault address");
  if(!ethers.isAddress(l1Receiver)) throw new Error("Invalid receiver address");

  const nonceBn = BigInt(nonce);
  const sharesBn = BigInt(shares);

  if (nonceBn < 0n || sharesBn <= 0n) throw new Error("Invalid nonce or shares");

  const vault = new ethers.Contract(l1VaultAddress, BRIDGE_ABI, signer);
  const send = await prepareWrite(signer, () => vault.claimWithdrawal.populateTransaction(nonceBn, sharesBn, l1Receiver), {
    network,
    contracts: [l1VaultAddress],
    recipient: l1Receiver,
    assertConnection,
  });
  const tx = await send();
  const receipt: ethers.TransactionReceipt | null = await tx.wait();

  const claimed = receipt !== null && hasClaimEvent(receipt.logs, {
    vault: l1VaultAddress,
    payloadHash,
    receiver: l1Receiver,
    shares: sharesBn,
  });
  return { txHash: tx.hash, claimed };
}

// Fragment matches deployed L1 vault logs. No compiler artifact exists for these proxies.
const CLAIM_EVENT = parseAbi([
  "event WithdrawalClaimed(address indexed receiver, uint256 shares, uint256 assets, uint256 exchangeRate, bytes32 indexed messageHash)",
]);

interface ClaimEvidence {
  vault: string;
  payloadHash: string;
  receiver: string;
  shares: bigint;
}

type ReceiptLog = Pick<ethers.Log, "address" | "topics" | "data">;

/**
 * True when one log is WithdrawalClaimed from `vault` with matching message hash, receiver and shares.
 * Successful status alone is no proof: any call that does not revert gives one.
 */
// parseEventLogs ignores emitter: copy of event from another contract would pass without vault check.
export function hasClaimEvent(logs: readonly ReceiptLog[], expected: ClaimEvidence): boolean {
  const viemLogs = logs.map((log) => ({
    address: log.address as Address,
    topics: log.topics as [Hex, ...Hex[]],
    data: log.data as Hex,
  }) as Log);
  return parseEventLogs({ abi: CLAIM_EVENT, eventName: "WithdrawalClaimed", strict: true, logs: viemLogs }).some(
    ({ address, args }) =>
      isAddressEqual(address, expected.vault as Address) &&
      args.messageHash.toLowerCase() === expected.payloadHash.toLowerCase() &&
      isAddressEqual(args.receiver, expected.receiver as Address) &&
      args.shares === expected.shares,
  );
}

// Observed from deployed vaults for message not registered yet.
const MESSAGE_NOT_FOUND = "VaultController: message not found";

/**
 * Readiness to record after failed claim, or undefined to keep previous one.
 * Wallet rejection or failure before call reaches vault keeps previous readiness.
 * "VaultController: already claimed" is simulation result, not proof of claim: it stays unknown.
 */
export function readinessAfterFailedClaim(error: unknown): ReadinessFact | undefined {
  if (!ethers.isCallException(error)) return undefined;
  if (error.revert?.name === "Error" && String(error.revert.args[0]) === MESSAGE_NOT_FOUND) return { kind: "NOT_READY" };
  return { kind: "UNKNOWN" };
}
