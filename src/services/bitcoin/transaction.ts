import * as btc from "@scure/btc-signer";
import { base64, hex } from "@scure/base";
import { getPrevOut, toVsize } from "@scure/btc-signer/transaction.js";
import { BTC_NETWORK_PARAMS, checkDepositFee, depositFeeLimit } from "@/services/networks/bitcoin";
import type { BitcoinNetwork, UTXO } from "./types";

interface DepositTransactionParams {
  utxos: UTXO[];
  payment: { address: string; publicKey: string };
  bridgeAddress: string;
  recipient: string;
  sats: bigint;
  feeRate: bigint;
  network: BitcoinNetwork;
}

/**
 * Builds unsigned Deposit: amount to bridge, Recipient in OP_RETURN, change back to payer.
 * Spend script is one whose address is payment address, native or nested SegWit.
 */
export function buildDepositTransaction({
  utxos,
  payment,
  bridgeAddress,
  recipient,
  sats,
  feeRate,
  network,
}: DepositTransactionParams) {
  const params = BTC_NETWORK_PARAMS[network];
  const publicKey = hex.decode(payment.publicKey);
  const native = btc.p2wpkh(publicKey, params);
  const spend = [native, btc.p2sh(native, params)].find(
    (candidate) => candidate.address === payment.address,
  );
  if (!spend)
    throw new Error(
      "This Bitcoin payment address type is not supported. Use a SegWit payment address.",
    );
  if (!/^0x[0-9a-fA-F]{40}$/.test(recipient)) throw new Error("Invalid recipient address");

  const inputs = utxos.map((utxo) => ({
    ...spend,
    txid: hex.decode(utxo.txid),
    index: utxo.vout,
    witnessUtxo: { script: spend.script, amount: BigInt(utxo.value) },
  }));
  const outputs = [
    { address: bridgeAddress, amount: sats },
    { script: btc.Script.encode(["RETURN", hex.decode(recipient.slice(2))]), amount: 0n },
  ];
  const options = {
    changeAddress: payment.address,
    // Change output below dust limit would block broadcast: that remainder goes to fee.
    alwaysChange: false,
    feePerByte: feeRate,
    bip69: true,
    createTx: true,
    network: params,
    allowUnknownOutputs: true,
  };
  let selected = btc.selectUTXO(inputs, outputs, "default", options);
  // Dust can push the first selection over the ceiling even when a smaller coin fits.
  if (selected?.tx && selected.tx.fee > depositFeeLimit(toVsize(selected.weight))) {
    const smaller = btc.selectUTXO(inputs, outputs, "accumSmallest", options);
    if (smaller?.tx && smaller.tx.fee < selected.tx.fee) selected = smaller;
  }
  if (!selected?.tx) {
    throw new Error("Not enough Bitcoin for this amount and the network fee");
  }
  const { tx } = selected;
  const fee = tx.fee;
  checkDepositFee(fee, toVsize(selected.weight));
  return { tx, psbtBase64: base64.encode(tx.toPSBT(0)), fee, inputCount: tx.inputsLength };
}

/**
 * Finalizes what wallet signed, after checking it is transaction that was shown.
 * Id is known before sending: explorer finds transaction when answer is lost.
 */
export function finalizeSignedDeposit(
  shown: btc.Transaction,
  signedPsbtBase64: string,
): { rawTx: string; txId: string } {
  const signed = btc.Transaction.fromPSBT(base64.decode(signedPsbtBase64));
  if (hex.encode(signed.unsignedTx) !== hex.encode(shown.unsignedTx)) {
    throw new Error(
      "The wallet returned a different transaction than the one shown. Nothing was sent.",
    );
  }
  // Unsigned bytes exclude input amounts, even when the wallet has already finalized the inputs.
  for (let index = 0; index < signed.inputsLength; index++) {
    const input = signed.getInput(index);
    if (getPrevOut(input).amount !== getPrevOut(shown.getInput(index)).amount)
      throw new Error("The wallet changed a Bitcoin input amount. Nothing was sent.");
    if (!input.finalScriptWitness && !input.finalScriptSig) signed.finalizeIdx(index);
  }
  // Signatures can be shorter than estimated.
  checkDepositFee(shown.fee, signed.vsize);
  return { rawTx: hex.encode(signed.extract()), txId: signed.id };
}
