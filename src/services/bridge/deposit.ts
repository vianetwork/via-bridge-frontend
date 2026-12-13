import { WalletChangedError } from "@/lib/wallet/send-attempt";
import { broadcastTransaction, fetchDepositFeeRate } from "@/services/bitcoin/esplora";
import { buildDepositTransaction, finalizeSignedDeposit } from "@/services/bitcoin/transaction";
import { getUTXOs } from "@/services/bitcoin/utxo";
import {
  askXverse,
  onXverseChange,
  readBitcoinAccount,
  type BitcoinAccount,
} from "@/services/bitcoin/xverse";
import { UNCONFIGURED } from "./routes";
import { BRIDGE_CONFIG, NETWORK } from "@/services/config";
import type { TransferStep } from "./types";

/**
 * Bitcoin Deposit: built for exactly `sats`, signed in Xverse, checked against what was shown, then broadcast.
 * Wallet change before prompt, during it, or before broadcast stops it unsent: review never sends from another account.
 */
export async function executeBitcoinDeposit({
  account,
  recipient,
  sats,
  signal,
  report,
  onSent,
}: {
  account: BitcoinAccount;
  recipient: string;
  sats: bigint;
  signal: AbortSignal;
  report: (step: TransferStep, note?: string) => void;
  /** Called with transaction id before broadcast: id stays known when broadcast outcome is not. */
  onSent: (txId: string) => void;
}): Promise<{ txHash: string }> {
  const network = BRIDGE_CONFIG.defaultNetwork;
  const { bridgeAddress } = NETWORK.bitcoin;
  if (!bridgeAddress) throw new Error(UNCONFIGURED);
  // Subscribed before first await: change during preparation or prompt stays latched if wallet returns to old account.
  let changed: WalletChangedError["change"] | undefined;
  const release = onXverseChange((change) => (changed ??= change));
  // Synchronous, called right after last await: no event runs between check and wallet prompt or broadcast.
  const assertReviewed = (current: BitcoinAccount | null) => {
    signal.throwIfAborted();
    if (changed) throw new WalletChangedError(changed);
    if (!current) throw new WalletChangedError("connection");
    if (current.address !== account.address) throw new WalletChangedError("account");
    if (current.network !== account.network) throw new WalletChangedError("network");
  };
  try {
    const [utxos, feeRate] = await Promise.all([
      getUTXOs(account.address, network, signal),
      fetchDepositFeeRate(network, signal),
    ]);
    const deposit = buildDepositTransaction({
      utxos,
      payment: account,
      bridgeAddress,
      recipient,
      sats,
      feeRate,
      network,
    });
    assertReviewed(await readBitcoinAccount(signal));
    const minerFee = `Bitcoin miner fee: ${deposit.fee.toLocaleString()} sats, paid in addition to the deposit.`;
    report("SigningTransfer", minerFee);
    const signed = await askXverse("signPsbt", {
      psbt: deposit.psbtBase64,
      signInputs: {
        [account.address]: Array.from({ length: deposit.inputCount }, (_, index) => index),
      },
      broadcast: false,
    });
    const { rawTx, txId } = finalizeSignedDeposit(deposit.tx, signed.psbt);
    assertReviewed(await readBitcoinAccount(signal));
    report("Broadcasting", minerFee);
    onSent(txId);
    await broadcastTransaction({ rawTx, txId, network });
    return { txHash: txId };
  } finally {
    release();
  }
}
