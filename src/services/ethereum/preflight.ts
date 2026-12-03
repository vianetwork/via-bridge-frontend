// src/services/ethereum/preflight.ts
import type { ethers } from "ethers";
import type { NetworkInfo } from "@/services/bridge/types";
import { verifyRecipientAddress } from "@/utils/address";

interface WritePreflight {
  network: NetworkInfo;
  contracts: string[];
  recipient: string;
  /** Throws unless wallet connection attempt started with remains active. */
  assertConnection: () => void;
}

function assertChain(chainIdHex: string, network: NetworkInfo): void {
  if (Number(chainIdHex) !== network.chainId) {
    throw new Error(`Wallet is on chain ${Number(chainIdHex)}, expected ${network.displayName} (${network.chainId}).`);
  }
}

/**
 * Returns `send` for transaction `populate` builds: from, chainId and gas limit filled in.
 * `populate` runs only after recipient and code checks pass: malformed recipient never reaches ENS resolution.
 * Throws on invalid EVM recipient, missing code or RPC failure.
 * `send` throws when wallet left `network`, signer's account or connector.
 */
// Adapted from LI.FI checkClient: compare wallet chain and account with those step was built for.
// Differs: never switches chain, asks wallet itself (wagmi chain is config state), adds code, recipient, connector checks.
// https://github.com/lifinance/sdk/blob/67bc471f95a4f1d9c5474f3d7e0e6293154a4371/packages/sdk-provider-ethereum/src/core/EthereumStepExecutor.ts#L73-L107
export async function prepareWrite(
  signer: ethers.JsonRpcSigner,
  populate: () => Promise<ethers.ContractTransaction>,
  { network, contracts, recipient, assertConnection }: WritePreflight
): Promise<() => Promise<ethers.TransactionResponse>> {
  if (!verifyRecipientAddress(recipient, "evm")) throw new Error(`Invalid recipient address: ${recipient}`);

  const provider = signer.provider;
  const [chainIdHex, ...codes] = await Promise.all([
    provider.send("eth_chainId", []) as Promise<string>,
    ...contracts.map((address) => (provider.send("eth_getCode", [address, "latest"]) as Promise<string>).catch((error: unknown) => {
      throw new Error(`Could not check contract ${address} on ${network.displayName}: RPC request failed.`, { cause: error });
    })),
  ]);
  assertChain(chainIdHex, network);
  const missing = contracts.find((_, i) => codes[i] === "0x");
  if (missing) throw new Error(`No contract at ${missing} on ${network.displayName}.`);

  // Estimated here: left to sendTransaction, gas estimation would run after identity read below.
  // from and chainId travel with send: wallet that checks them refuses it after later switch.
  const tx: ethers.TransactionRequest = { ...(await populate()), from: signer.address, chainId: network.chainId };
  tx.gasLimit = await signer.estimateGas(tx);

  // ethers sendTransaction awaits getBlockNumber, then calls this.sendUncheckedTransaction, which posts eth_sendTransaction.
  // Identity read sits inside that call: nothing awaited between check and wallet request, rest of ethers flow kept.
  const guarded: ethers.JsonRpcSigner = Object.create(signer);
  guarded.sendUncheckedTransaction = async (request) => {
    const [finalChainIdHex, accounts] = await Promise.all([
      provider.send("eth_chainId", []) as Promise<string>,
      provider.send("eth_accounts", []) as Promise<string[]>,
    ]);
    assertChain(finalChainIdHex, network);
    if (accounts[0]?.toLowerCase() !== signer.address.toLowerCase()) {
      throw new Error(`Wallet account changed from ${signer.address}.`);
    }
    assertConnection();
    return signer.sendUncheckedTransaction.call(guarded, request);
  };
  return () => guarded.sendTransaction(tx);
}
