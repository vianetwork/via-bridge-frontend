// src/services/ethereum/withdraw.ts

import { VAULT_ABI } from "@/services/ethereum/abis";
import type { SupportedAsset } from "@/services/ethereum/config";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { getEvmTxExplorerUrl } from "@/services/bridge/explorer";
import {ethers} from "ethers";
import { abortablePromise } from "@/utils/promise";
import { toBaseUnits } from "@/utils/token-amount";
import { prepareWrite } from "@/services/ethereum/preflight";

export interface ExecuteEthereumWithdrawParams {
  asset: SupportedAsset;
  amount: string;
  recipientEthereumAddress: string;
  isYield: boolean;
  signer: ethers.JsonRpcSigner;
  /** Throws unless wallet connection attempt started with remains active. */
  assertConnection: () => void;
  signal?: AbortSignal;
}

export interface ExecuteEthereumWithdrawResult {
  txHash: string;
  l1ExplorerUrl: string | null;
}

/**
 * Executes an Ethereum withdrawal from VIA by calling the vault's withdraw method.
 *
 * @throws {Error} If the vault address is missing for the asset
 */
export async function executeEthereumWithdraw(params: ExecuteEthereumWithdrawParams): Promise<ExecuteEthereumWithdrawResult> {
  const { asset, amount, recipientEthereumAddress, isYield, signer, assertConnection, signal } = params;

  const route = GetCurrentRoute("withdraw", "ethereum");

  // Withdrawals are signed on Via, so the vault is the Via deployment. The Ethereum address has no code there.
  const vaultAddress = isYield
    ? asset.vaultAddresses.via.yieldBearing
    : asset.vaultAddresses.via.standard;

  if (!vaultAddress) throw new Error("Missing vault address for this asset");

  const amountBN = toBaseUnits(amount, asset.decimals);

  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, signer);
  const send = await prepareWrite(signer, () => vault.withdraw.populateTransaction(amountBN, recipientEthereumAddress), {
    network: route.fromNetwork, contracts: [vaultAddress], recipient: recipientEthereumAddress, assertConnection,
  });
  // abortablePromise only stops waiting: a write already started still reaches the wallet.
  signal?.throwIfAborted();
  const tx = await abortablePromise(send(), signal);
  await abortablePromise(tx.wait(), signal);

  return {
    txHash: tx.hash,
    l1ExplorerUrl: getEvmTxExplorerUrl(route.fromNetwork, tx.hash) || null,
  };
}
