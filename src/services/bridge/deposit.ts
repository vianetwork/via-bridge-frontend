import { WalletChangedError } from "@/lib/wallet/send-attempt";
import { broadcastTransaction, buildDepositTransaction, fetchDepositFeeRate, finalizeSignedDeposit } from "@/services/bitcoin/transaction";
import { getUTXOs } from "@/services/bitcoin/utxo";
import { askXverse, readBitcoinAccount, type BitcoinAccount } from "@/services/bitcoin/xverse";
import { BRIDGE_CONFIG } from "@/services/config";
import type { TransferStep } from "./types";

/**
 * Bitcoin Deposit: built for exactly `sats`, signed in Xverse, checked against what was shown, then broadcast.
 * Wallet is read again right before prompt: transfer reviewed for one account is not signed by another.
 */
export async function executeBitcoinDeposit({ account, recipient, sats, signal, report, onSent }: {
  account: BitcoinAccount;
  recipient: string;
  sats: bigint;
  signal: AbortSignal;
  report: (step: TransferStep) => void;
  /** Called with transaction id before broadcast: id stays known when broadcast outcome is not. */
  onSent: (txId: string) => void;
}): Promise<{ txHash: string }> {
  const network = BRIDGE_CONFIG.defaultNetwork;
  const [utxos, feeRate] = await Promise.all([
    getUTXOs(account.address, network, signal),
    fetchDepositFeeRate(network, BRIDGE_CONFIG.maxFeeRate, signal),
  ]);
  const deposit = buildDepositTransaction({
    utxos,
    payment: account,
    bridgeAddress: BRIDGE_CONFIG.addresses[network],
    recipient,
    sats,
    feeRate,
    network,
  });

  const current = await readBitcoinAccount();
  signal.throwIfAborted();
  if (!current) throw new WalletChangedError("connection");
  if (current.address !== account.address) throw new WalletChangedError("account");
  if (current.network !== account.network) throw new WalletChangedError("network");
  report("SigningTransfer");
  const signed = await askXverse("signPsbt", {
    psbt: deposit.psbtBase64,
    signInputs: { [account.address]: Array.from({ length: deposit.inputCount }, (_, index) => index) },
    broadcast: false,
  });

  const { rawTx, txId } = finalizeSignedDeposit(deposit.tx, signed.psbt);
  report("Broadcasting");
  onSent(txId);
  await broadcastTransaction({ rawTx, txId, network });
  return { txHash: txId };
}
