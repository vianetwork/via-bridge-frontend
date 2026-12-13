import { beforeEach, describe, expect, it, vi } from "vitest";
import * as btc from "@scure/btc-signer";
import { base64, hex } from "@scure/base";
import { AxiosError, type AxiosResponse } from "axios";
import { BroadcastOutcomeUnknownError, broadcastTransaction, depositFeeRate } from "./esplora";
import { buildDepositTransaction, finalizeSignedDeposit } from "./transaction";
import { BitcoinNetwork } from "./types";

vi.mock("@/services/endpoints", () => ({
  BTC_API: { testnet4: ["https://first.invalid", "https://second.invalid"], regtest: [] },
}));

const post = vi.hoisted(() => vi.fn());
vi.mock("axios", async (importOriginal) => {
  const actual = await importOriginal<typeof import("axios")>();
  return { ...actual, default: { ...actual.default, post } };
});

// Private key 1 gives generator point G. Addresses and scripts are BIP173 and BIP350 test vectors, not scure output.
const PRIVATE_KEY = hex.decode("00".repeat(31) + "01");
const PUBKEY_G = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const SENDER = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const SENDER_SCRIPT = "0014751e76e8199196d454941c45d1b3a323f1433bd6";
const BRIDGE = "tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7";
const BRIDGE_SCRIPT = "00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262";
const TAPROOT_BRIDGE = "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c";
const TAPROOT_BRIDGE_SCRIPT =
  "5120000000c4a5cad46221b2a187905e5266362b99d5e91c6ce24d165dab93e86433";
const RECIPIENT = `0x${"11".repeat(20)}` as const;
const OP_RETURN_SCRIPT = "6a14" + "11".repeat(20);
const UTXOS = [
  { txid: "aa".repeat(32), vout: 0, value: 7000 },
  { txid: "bb".repeat(32), vout: 1, value: 8000 },
];

// Captured on `main` with @scure/btc-signer 1.8.1, before upgrade to 2.4. Byte change alters what people sign.
const EXPECTED_PSBT =
  "cHNidP8BAMUCAAAAAqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqAAAAAAD/////u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7sBAAAAAP////8DAAAAAAAAAAAWahQREREREREREREREREREREREREREZARAAAAAAAAFgAUdR526BmRltRUlBxF0bOjI/FDO9YQJwAAAAAAACIAIBhjFDwUxRZoBL0ZIDNW2hNsmFZ4zU0nobjGMpYEkDJiAAAAAAABAR9YGwAAAAAAABYAFHUedugZkZbUVJQcRdGzoyPxQzvWAAEBH0AfAAAAAAAAFgAUdR526BmRltRUlBxF0bOjI/FDO9YAAAAA";
const EXPECTED_RAW_TX =
  "02000000000102aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0000000000ffffffffbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb0100000000ffffffff030000000000000000166a1411111111111111111111111111111111111111119011000000000000160014751e76e8199196d454941c45d1b3a323f1433bd610270000000000002200201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262024830450221009922034b601fc5c21e3bad39bbe83552346b99ab6c90a468dc6244dfeaf6e3ba02205c4dd31816414f5ff8cc4279c4f6f9639b477d50668d3a7165dc2c5546d3d0fa01210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f8179802473044022044954529ad47bb28ebf821bf97bc7691ea531b1b788793a63d5dd303bde8769902201ece87a22174fc0e337ed03a9626b632448b4116bb06f97dec06152e172a994701210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f8179800000000";

function build(overrides: Partial<Parameters<typeof buildDepositTransaction>[0]> = {}) {
  return buildDepositTransaction({
    utxos: UTXOS,
    payment: { address: SENDER, publicKey: PUBKEY_G },
    bridgeAddress: BRIDGE,
    recipient: RECIPIENT,
    sats: 10_000n,
    feeRate: 2n,
    network: BitcoinNetwork.TESTNET,
    ...overrides,
  });
}

function outputsOf(tx: btc.Transaction) {
  return Array.from({ length: tx.outputsLength }, (_, i) => {
    const out = tx.getOutput(i);
    return { script: hex.encode(out.script!), amount: out.amount! };
  });
}

/** Signs way wallet does: from PSBT it was handed, returning PSBT. */
function walletSigns(psbtBase64: string): string {
  const tx = btc.Transaction.fromPSBT(base64.decode(psbtBase64));
  tx.sign(PRIVATE_KEY);
  return base64.encode(tx.toPSBT(0));
}

describe("depositFeeRate", () => {
  it("rounds up and never goes below 1 sat/vB", () => {
    expect(depositFeeRate(2)).toBe(2n);
    expect(depositFeeRate(2.1)).toBe(3n);
    expect(depositFeeRate(0.3)).toBe(1n);
    expect(depositFeeRate(0)).toBe(1n);
  });

  it("refuses a rate above the limit instead of paying the limit", () => {
    expect(depositFeeRate(5.1)).toBe(6n);
    expect(depositFeeRate(10_000)).toBe(10_000n);
    expect(() => depositFeeRate(10_000.1)).toThrow("10,000 sat/vB");
  });

  it.each([undefined, null, "2", Number.NaN, Number.POSITIVE_INFINITY, -1])(
    "refuses %j as a rate",
    (rate) => {
      expect(() => depositFeeRate(rate)).toThrow("Could not read the Bitcoin network fee");
    },
  );
});

describe("buildDepositTransaction", () => {
  it("pays the bridge exactly the amount, carries the recipient and returns the change", () => {
    const { tx, fee } = build();
    expect(outputsOf(tx)).toEqual(
      expect.arrayContaining([
        { script: BRIDGE_SCRIPT, amount: 10_000n },
        { script: OP_RETURN_SCRIPT, amount: 0n },
        { script: SENDER_SCRIPT, amount: 15_000n - 10_000n - fee },
      ]),
    );
    expect(tx.outputsLength).toBe(3);
  });

  it("pays a Taproot bridge address with its witness v1 script", () => {
    expect(outputsOf(build({ bridgeAddress: TAPROOT_BRIDGE }).tx)).toContainEqual({
      script: TAPROOT_BRIDGE_SCRIPT,
      amount: 10_000n,
    });
  });

  it("pays at least the given rate and less than one more", () => {
    const { psbtBase64, fee } = build();
    const signed = btc.Transaction.fromPSBT(base64.decode(walletSigns(psbtBase64)));
    signed.finalize();
    const rate = Number(fee) / signed.vsize;
    expect(rate).toBeGreaterThanOrEqual(2);
    expect(rate).toBeLessThan(3);
  });

  it("produces the PSBT and signed bytes captured before the signer upgrade", () => {
    const deposit = build();
    expect(deposit.psbtBase64).toBe(EXPECTED_PSBT);
    expect(finalizeSignedDeposit(deposit.tx, walletSigns(deposit.psbtBase64)).rawTx).toBe(
      EXPECTED_RAW_TX,
    );
  });

  it("spends from a nested SegWit payment address with its redeem script", () => {
    const nested = btc.p2sh(btc.p2wpkh(hex.decode(PUBKEY_G), btc.TEST_NETWORK), btc.TEST_NETWORK);
    const deposit = build({ payment: { address: nested.address!, publicKey: PUBKEY_G } });
    const { rawTx } = finalizeSignedDeposit(deposit.tx, walletSigns(deposit.psbtBase64));
    const sent = btc.Transaction.fromRaw(hex.decode(rawTx), { allowUnknownOutputs: true });
    expect(hex.encode(sent.getInput(0).finalScriptSig!)).toBe("16" + SENDER_SCRIPT);
    expect(outputsOf(sent)).toContainEqual({
      script: hex.encode(nested.script),
      amount: 15_000n - 10_000n - deposit.fee,
    });
  });

  it("refuses a payment address that the public key does not own", () => {
    expect(() => build({ payment: { address: BRIDGE, publicKey: PUBKEY_G } })).toThrow(
      "payment address",
    );
  });

  it("refuses when the coins do not cover amount and fee", () => {
    expect(() => build({ sats: 15_000n })).toThrow("Not enough Bitcoin");
  });

  it("refuses a recipient that is not a 20-byte address", () => {
    expect(() => build({ recipient: "0x1234" })).toThrow("recipient");
  });
});

describe("finalizeSignedDeposit", () => {
  it("includes change left to miners and accepts exactly 10,000 sat/vB", () => {
    const atLimit = (...values: number[]) =>
      build({ feeRate: 10_000n, utxos: values.map((value, i) => ({ ...UTXOS[i], value })) });
    const deposit = atLimit(1_540_000);
    expect(deposit.fee).toBe(1_530_000n);
    expect(finalizeSignedDeposit(deposit.tx, walletSigns(deposit.psbtBase64))).toHaveProperty(
      "txId",
    );
    expect(() => atLimit(1_540_001)).toThrow("10,000 sat/vB");
    expect(atLimit(1_540_001, 1_540_000).fee).toBe(1_530_000n);
    // Adding the second input would meet the rate limit but increase the total fee.
    expect(() => atLimit(1_540_001, 1_200_000)).toThrow("10,000 sat/vB");
  });

  it("checks the finalized size when shorter signatures reduce 221 estimated vB to 220", () => {
    const utxos = UTXOS.map((coin) => ({ ...coin, vout: coin.vout + 4, value: 1_110_000 }));
    const shown = build({ feeRate: 10_000n, utxos });
    expect(shown.fee).toBe(2_210_000n);
    expect(() => finalizeSignedDeposit(shown.tx, walletSigns(shown.psbtBase64))).toThrow(
      "10,000 sat/vB",
    );
  });

  it("rejects changed input amounts even when the total fee is unchanged", () => {
    const utxos = UTXOS.map((coin, i) => ({ ...coin, value: coin.value + (i ? -500 : 500) }));
    const signed = walletSigns(build({ utxos }).psbtBase64);
    expect(() => finalizeSignedDeposit(build().tx, signed)).toThrow("input amount");
  });

  it("gives the transaction id of the bytes it returns", () => {
    const deposit = build();
    const { rawTx, txId } = finalizeSignedDeposit(deposit.tx, walletSigns(deposit.psbtBase64));
    expect(txId).toBe(btc.Transaction.fromRaw(hex.decode(rawTx), { allowUnknownOutputs: true }).id);
  });

  it("refuses a signed transaction that pays a different amount", () => {
    const shown = build();
    const other = build({ sats: 10_001n });
    expect(() => finalizeSignedDeposit(shown.tx, walletSigns(other.psbtBase64))).toThrow(
      "different transaction",
    );
  });

  it("refuses a signed transaction that pays a different address", () => {
    const shown = build();
    const other = build({ bridgeAddress: TAPROOT_BRIDGE });
    expect(() => finalizeSignedDeposit(shown.tx, walletSigns(other.psbtBase64))).toThrow(
      "different transaction",
    );
  });

  it("refuses a PSBT the wallet did not sign", () => {
    const deposit = build();
    expect(() => finalizeSignedDeposit(deposit.tx, deposit.psbtBase64)).toThrow();
  });
});

describe("broadcastTransaction", () => {
  const rejected = (status: number, data: string) =>
    new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, {
      status,
      data,
    } as AxiosResponse);
  const send = () =>
    broadcastTransaction({ rawTx: "00", txId: "ab".repeat(32), network: BitcoinNetwork.TESTNET });

  beforeEach(() => post.mockReset());

  it("posts the bytes once when the first endpoint accepts them", async () => {
    post.mockResolvedValueOnce({ data: "ab".repeat(32) });
    await send();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("treats 'already known' as sent: an earlier post reached the network", async () => {
    post.mockRejectedValueOnce(new AxiosError("timeout", "ECONNABORTED"));
    post.mockRejectedValueOnce(
      rejected(
        400,
        'sendrawtransaction RPC error: {"code":-27,"message":"Transaction outputs already in utxo set"}',
      ),
    );
    await expect(send()).resolves.toBeUndefined();
  });

  it("fails with the node's reason when the node refuses the transaction", async () => {
    const refusal = rejected(
      400,
      'sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}',
    );
    post.mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal);
    await expect(send()).rejects.toThrow("min relay fee not met");
  });

  it("reports an unknown outcome when one endpoint did not answer and the other refused", async () => {
    post.mockRejectedValueOnce(new AxiosError("timeout", "ECONNABORTED"));
    post.mockRejectedValueOnce(
      rejected(400, 'sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}'),
    );
    await expect(send()).rejects.toBeInstanceOf(BroadcastOutcomeUnknownError);
  });

  it("reports an unknown outcome with the transaction id when no endpoint answers", async () => {
    const offline = new AxiosError("Network Error", "ERR_NETWORK");
    post.mockRejectedValueOnce(offline).mockRejectedValueOnce(offline);
    const error = await send().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BroadcastOutcomeUnknownError);
    expect((error as BroadcastOutcomeUnknownError).txId).toBe("ab".repeat(32));
  });
});
