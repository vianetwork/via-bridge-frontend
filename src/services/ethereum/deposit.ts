// srs/services/ethereum/deposit.ts
import { ethers } from 'ethers';
import {ERC20_ABI, VAULT_ABI} from "@/services/ethereum/abis";
import {
  getAssetAddress,
  type SupportedAsset,
} from "@/services/ethereum/config";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { getEvmTxExplorerUrl } from "@/services/bridge/explorer";
import { abortablePromise } from "@/utils/promise";
import { toBaseUnits } from "@/utils/token-amount";
import { prepareWrite } from "@/services/ethereum/preflight";

/** Input payload for an Ethereum to VIA deposit. */
export interface ExecuteEthereumDepositParams {
  asset: SupportedAsset;
  amount: string;
  recipientViaAddress: string;
  isYield: boolean;
  signer: ethers.JsonRpcSigner;
  /** Throws unless wallet connection attempt started with remains active. */
  assertConnection: () => void;
  signal?: AbortSignal;
}

/** Minimal response for tracking the deposit on L1. */
export interface ExecuteEthereumDepositResponse {
  txHash: string;
  l1ExplorerUrl: string | null;
}

/**
 * Executes an Ethereum deposit by transferring the specified asset to a vault
 * and bridging it to a recipient address on VIA.
 *
 * Handles token approval, vault deposit, and returns transaction metadata.
 *
 * @throws {Error} If the asset is unsupported (missing token or vault address)
 */
export async function executeEthereumDeposit(params: ExecuteEthereumDepositParams): Promise<ExecuteEthereumDepositResponse> {
  const { asset, amount, recipientViaAddress, isYield, signer, assertConnection, signal } = params;

  const route = GetCurrentRoute("deposit", "ethereum");

  const tokenAddress = getAssetAddress(asset);
  
  const vaultAddress = isYield
    ? asset.vaultAddresses.ethereum.yieldBearing
    : asset.vaultAddresses.ethereum.standard;

  if (!tokenAddress || !vaultAddress) throw new Error("Missing token or vault address for this asset");

  const amountBN = toBaseUnits(amount, asset.decimals);

  const tokenRead = new ethers.Contract(tokenAddress, ERC20_ABI, signer);
  const userAddress = await signer.getAddress();
  const allowance = await tokenRead.allowance(userAddress, vaultAddress);

  const depositPreflight = { network: route.fromNetwork, contracts: [vaultAddress], recipient: recipientViaAddress, assertConnection };
  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, signer);
  const depositRequest = () => vault.depositWithBridge.populateTransaction(amountBN, recipientViaAddress);

  // Approve only when the current allowance is insufficient.
  // abortablePromise only stops waiting: a write already started still reaches the wallet. Check before each one.
  let approvalHash: string | undefined;
  if (allowance < amountBN) {
    // Vault checked too: deposit that cannot happen never gets approval.
    const sendApproval = await prepareWrite(signer, () => tokenRead.approve.populateTransaction(vaultAddress, amountBN), { ...depositPreflight, contracts: [tokenAddress, vaultAddress] });
    signal?.throwIfAborted();
    const approveTx = await abortablePromise(sendApproval(), signal);
    await abortablePromise(approveTx.wait(), signal);
    approvalHash = approveTx.hash;
  }

  let tx: ethers.TransactionResponse;
  try {
    const sendDeposit = await prepareWrite(signer, depositRequest, depositPreflight);
    signal?.throwIfAborted();
    tx = await abortablePromise(sendDeposit(), signal);
  } catch (error) {
    if (!approvalHash) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Approval ${approvalHash} is confirmed, but the deposit was not sent: ${reason}`, { cause: error });
  }
  await abortablePromise(tx.wait(), signal);

  return {
    txHash: tx.hash,
    l1ExplorerUrl: getEvmTxExplorerUrl(route.fromNetwork, tx.hash) || null,
  };
}
