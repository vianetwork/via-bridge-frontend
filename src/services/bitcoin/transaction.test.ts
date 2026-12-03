import { describe, it, expect, vi } from "vitest";
import * as btc from "@scure/btc-signer";
import { hex, base64 } from "@scure/base";
import { buildTransaction, finalizeTransaction } from "./transaction";
import { BitcoinNetwork } from "./types";

const feeApi = vi.hoisted(() => ({ halfHourFee: 2 }));

vi.mock("axios", () => ({
  default: {
    create: () => ({ get: async () => ({ data: { halfHourFee: feeApi.halfHourFee } }) }),
  },
}));

vi.mock("@/services/config", () => ({
  API_CONFIG: {
    timeout: 1000,
    endpoints: { bitcoin: { primary: { testnet4: "x" }, fallback: { testnet4: "y" } } },
  },
  BRIDGE_CONFIG: { maxPriorityFeeRate: 5, defaultFee: 400 },
}));

// PRIVATE_KEY 1 gives generator point G. Expected scripts come from spec, not scure.
// Addresses and scripts are BIP173 test vectors: https://github.com/bitcoin/bips/blob/master/bip-0173.mediawiki#test-vectors
const PRIVATE_KEY = hex.decode("00".repeat(31) + "01");
const PUBKEY_G = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const SENDER = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const SENDER_SCRIPT = "0014751e76e8199196d454941c45d1b3a323f1433bd6";
const BRIDGE = "tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7";
const BRIDGE_SCRIPT = "00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262";
// TAPROOT_BRIDGE matches deployed testnet4 bridge type, witness v1. BIP350 test vector: https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki#test-vectors-for-bech32m
const TAPROOT_BRIDGE = "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c";
const TAPROOT_BRIDGE_SCRIPT = "5120000000c4a5cad46221b2a187905e5266362b99d5e91c6ce24d165dab93e86433";
const L2_RECEIVER = "0x" + "11".repeat(20);
const OP_RETURN_SCRIPT = "6a14" + "11".repeat(20);

const UTXOS = [
  { txid: "aa".repeat(32), vout: 0, value: 7000 },
  { txid: "bb".repeat(32), vout: 1, value: 8000 },
];
const DEPOSIT = 10000;

// EXPECTED_PSBT captured from @scure/btc-signer 1.8.1. Any byte change alters what users sign.
const EXPECTED_PSBT =
  "cHNidP8BAMUCAAAAAqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqAAAAAAD/////u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7sBAAAAAP////8DAAAAAAAAAAAWahQREREREREREREREREREREREREREZARAAAAAAAAFgAUdR526BmRltRUlBxF0bOjI/FDO9YQJwAAAAAAACIAIBhjFDwUxRZoBL0ZIDNW2hNsmFZ4zU0nobjGMpYEkDJiAAAAAAABAR9YGwAAAAAAABYAFHUedugZkZbUVJQcRdGzoyPxQzvWAAEBH0AfAAAAAAAAFgAUdR526BmRltRUlBxF0bOjI/FDO9YAAAAA";
const EXPECTED_RAW_TX =
  "02000000000102aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0000000000ffffffffbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb0100000000ffffffff030000000000000000166a1411111111111111111111111111111111111111119011000000000000160014751e76e8199196d454941c45d1b3a323f1433bd610270000000000002200201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262024830450221009922034b601fc5c21e3bad39bbe83552346b99ab6c90a468dc6244dfeaf6e3ba02205c4dd31816414f5ff8cc4279c4f6f9639b477d50668d3a7165dc2c5546d3d0fa01210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f8179802473044022044954529ad47bb28ebf821bf97bc7691ea531b1b788793a63d5dd303bde8769902201ece87a22174fc0e337ed03a9626b632448b4116bb06f97dec06152e172a994701210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f8179800000000";

async function build(bridgeAddress = BRIDGE) {
  return buildTransaction(
    UTXOS,
    { address: SENDER, publicKey: PUBKEY_G, purpose: "payment" },
    { bridgeAddress, l2ReceiverAddress: L2_RECEIVER, satsAmount: DEPOSIT, network: BitcoinNetwork.TESTNET },
  );
}

function outputsOf(psbtBase64: string) {
  const tx = btc.Transaction.fromPSBT(base64.decode(psbtBase64));
  return Array.from({ length: tx.outputsLength }, (_, i) => {
    const out = tx.getOutput(i);
    return { script: hex.encode(out.script!), amount: out.amount! };
  });
}

describe("buildTransaction", () => {
  it("pays the bridge, carries the L2 receiver and returns change to the sender", async () => {
    const { psbtBase64, fee, inputCount } = await build();
    const outputs = outputsOf(psbtBase64);
    const totalIn = BigInt(UTXOS[0].value + UTXOS[1].value);

    expect(inputCount).toBe(2);
    expect(outputs).toContainEqual({ script: BRIDGE_SCRIPT, amount: BigInt(DEPOSIT) });
    expect(outputs).toContainEqual({ script: OP_RETURN_SCRIPT, amount: 0n });
    expect(outputs).toContainEqual({ script: SENDER_SCRIPT, amount: totalIn - BigInt(DEPOSIT) - fee });
    expect(outputs).toHaveLength(3);
  });

  it("pays a Taproot bridge address with its witness v1 script", async () => {
    const { psbtBase64, fee } = await build(TAPROOT_BRIDGE);
    const outputs = outputsOf(psbtBase64);
    const totalIn = BigInt(UTXOS[0].value + UTXOS[1].value);

    expect(outputs).toContainEqual({ script: TAPROOT_BRIDGE_SCRIPT, amount: BigInt(DEPOSIT) });
    expect(outputs).toContainEqual({ script: OP_RETURN_SCRIPT, amount: 0n });
    expect(outputs).toContainEqual({ script: SENDER_SCRIPT, amount: totalIn - BigInt(DEPOSIT) - fee });
  });

  it("orders outputs per BIP69: amount ascending, then script bytes", async () => {
    const outputs = outputsOf((await build()).psbtBase64);
    const sorted = [...outputs].sort((a, b) => {
      if (a.amount !== b.amount) return a.amount < b.amount ? -1 : 1;
      return a.script.localeCompare(b.script);
    });
    expect(outputs).toEqual(sorted);
  });

  it("pays at least the fetched fee rate of 2 sat/vB and under 3", async () => {
    const { psbtBase64, fee } = await build();
    const signed = btc.Transaction.fromPSBT(base64.decode(psbtBase64));
    signed.sign(PRIVATE_KEY);
    signed.finalize();
    const rate = Number(fee) / signed.vsize;
    expect(rate).toBeGreaterThanOrEqual(2);
    expect(rate).toBeLessThan(3);
  });

  it("rounds a fee rate below 1 sat/vB up to 1, never 0", async () => {
    feeApi.halfHourFee = 0.3;
    try {
      const { psbtBase64, fee } = await build();
      const signed = btc.Transaction.fromPSBT(base64.decode(psbtBase64));
      signed.sign(PRIVATE_KEY);
      signed.finalize();
      const rate = Number(fee) / signed.vsize;
      expect(rate).toBeGreaterThanOrEqual(1);
      expect(rate).toBeLessThan(2);
    } finally {
      feeApi.halfHourFee = 2;
    }
  });

  it("produces the same PSBT and signed transaction bytes as before", async () => {
    const { psbtBase64 } = await build();
    const tx = btc.Transaction.fromPSBT(base64.decode(psbtBase64));
    tx.sign(PRIVATE_KEY);
    const rawTx = await finalizeTransaction(base64.encode(tx.toPSBT(0)));
    expect(psbtBase64).toBe(EXPECTED_PSBT);
    expect(rawTx).toBe(EXPECTED_RAW_TX);
  });
});
