"use client";

import { checkIfEnoughBalance, getUTXOs } from "../bitcoin/utxo";
import { buildTransaction, broadcastTransaction, finalizeTransaction } from "../bitcoin/transaction";
import { type UserAddress, BitcoinNetwork } from "../bitcoin/types";
import { BRIDGE_CONFIG } from "@/services/config";
import { getTransactionExplorerUrl } from "../bitcoin/transaction";
import { abortablePromise } from "@/utils/promise";
import { btcToSats } from "@/utils/token-amount";

// Interface for deposit parameters
export interface DepositParams {
  bitcoinAddress: string
  bitcoinPublicKey: string
  recipientViaAddress: string
  amountInBtc: string
  network?: BitcoinNetwork
  signal?: AbortSignal
}

// Interface for deposit result
export interface DepositResult {
  txId: string
  explorerUrl: string
}

/**
 * Executes a deposit from Bitcoin to VIA
 */
export async function executeDeposit(params: DepositParams): Promise<DepositResult> {
  const { signTransaction, BitcoinNetworkType } = await import("sats-connect");

  const network = params.network || BRIDGE_CONFIG.defaultNetwork;
  const bridgeAddress = BRIDGE_CONFIG.addresses[network];
  const satsAmount = Number(btcToSats(params.amountInBtc));
  // btcToSats returns 0 for input it cannot parse ("1e-3", "0.001 BTC"); never build a zero-value deposit.
  if (satsAmount <= 0) throw new Error("Invalid deposit amount");

  const utxos = await getUTXOs(params.bitcoinAddress, network);
  checkIfEnoughBalance(utxos, satsAmount);

  if (utxos.length === 0) {
    throw new Error("No UTXOs found. Please fund your wallet with Bitcoin");
  }

  // Build transaction with automatic UTXO selection
  const userAddress: UserAddress = {
    address: params.bitcoinAddress,
    publicKey: params.bitcoinPublicKey,
    purpose: "payment",
  };

  const { psbtBase64, fee, inputCount } = await buildTransaction(utxos, userAddress, {
    bridgeAddress,
    l2ReceiverAddress: params.recipientViaAddress,
    satsAmount,
    network,
  });
  console.log("Estimated fee", fee.toString(), ", Number of inputs:", inputCount);

  const bitcoinNetworkType =
    network === BitcoinNetwork.TESTNET ? BitcoinNetworkType.Testnet4 : BitcoinNetworkType.Mainnet;

  // Request signature from Xverse wallet with abort support
  const signingPromise = new Promise<any>((resolve, reject) => {
    // Check if already aborted before starting
    if (params.signal?.aborted) {
      reject(params.signal?.reason ?? new Error("Operation aborted"));
      return;
    }

    // Set up abort listener (no programmatic cancel in sats-connect)
    const onAbort = () => {
      reject(params.signal?.reason ?? new Error("Operation aborted"));
    };
    params.signal?.addEventListener("abort", onAbort, { once: true });

    signTransaction({
      payload: {
        network: { type: bitcoinNetworkType },
        message: "Sign VIA deposit transaction",
        psbtBase64,
        inputsToSign: [{
          address: params.bitcoinAddress,
          signingIndexes: Array.from({ length: inputCount }, (_, i) => i),
        }],
        broadcast: false,
      },
      onFinish: (response) => {
        resolve(response);
      },
      onCancel: () => {
        reject(new Error("Transaction signing cancelled in wallet"));
      },
    });
  });

  const signedTxResponse = await abortablePromise(signingPromise, params.signal);

  // Finalize and broadcast
  const rawTx = await finalizeTransaction(signedTxResponse.psbtBase64);
  const txId = await broadcastTransaction(rawTx, network);

  return {
    txId,
    explorerUrl: getTransactionExplorerUrl(txId, network),
  };
}
