import { describe, expect, it } from "vitest";
import { verifyRecipientAddress } from "./address";
import { BitcoinNetwork } from "@/services/bitcoin/types";

// Vectors from BIP173 and BIP350. None come from scure.
// Regtest address is one Bitcoin Core's own functional test uses:
// https://github.com/bitcoin/bitcoin/blob/d0f6d9953a15d7c7111d46dcb76ab2bb18e5dee3/test/functional/rpc_generate.py#L54
const TESTNET_P2WPKH = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const TESTNET_P2WSH = "tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7";
const TESTNET_TAPROOT = "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c";
const MAINNET_P2WPKH = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const REGTEST_P2WPKH = "bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080";

const bitcoin = (address: string, network: BitcoinNetwork) => verifyRecipientAddress(address, "bitcoin", network);

describe("verifyRecipientAddress for Bitcoin", () => {
  it("accepts SegWit and Taproot addresses of the network", () => {
    expect(bitcoin(TESTNET_P2WPKH, BitcoinNetwork.TESTNET)).toBe(true);
    expect(bitcoin(TESTNET_P2WSH, BitcoinNetwork.TESTNET)).toBe(true);
    expect(bitcoin(TESTNET_TAPROOT, BitcoinNetwork.TESTNET)).toBe(true);
    expect(bitcoin(MAINNET_P2WPKH, BitcoinNetwork.MAINNET)).toBe(true);
    expect(bitcoin(REGTEST_P2WPKH, BitcoinNetwork.REGTEST)).toBe(true);
  });

  it("refuses an address of another network", () => {
    expect(bitcoin(MAINNET_P2WPKH, BitcoinNetwork.TESTNET)).toBe(false);
    expect(bitcoin(TESTNET_P2WPKH, BitcoinNetwork.MAINNET)).toBe(false);
    expect(bitcoin(TESTNET_P2WPKH, BitcoinNetwork.REGTEST)).toBe(false);
  });

  it("refuses a mistyped address through its checksum", () => {
    expect(bitcoin(`${TESTNET_P2WPKH.slice(0, -1)}y`, BitcoinNetwork.TESTNET)).toBe(false);
  });

  it("refuses mixed case, and a string that only has the right prefix and length", () => {
    expect(bitcoin(TESTNET_P2WPKH.replace("tb1q", "tb1Q"), BitcoinNetwork.TESTNET)).toBe(false);
    expect(bitcoin(`tb1${"q".repeat(39)}`, BitcoinNetwork.TESTNET)).toBe(false);
  });

  it("refuses legacy addresses, which the bridge does not pay to", () => {
    expect(bitcoin("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn", BitcoinNetwork.TESTNET)).toBe(false);
  });
});

describe("verifyRecipientAddress for EVM", () => {
  it("accepts an address and refuses system contracts and malformed text", () => {
    expect(verifyRecipientAddress(`0x${"11".repeat(20)}`, "evm", BitcoinNetwork.TESTNET)).toBe(true);
    expect(verifyRecipientAddress("0x000000000000000000000000000000000000800a", "evm", BitcoinNetwork.TESTNET)).toBe(false);
    expect(verifyRecipientAddress("0x1234", "evm", BitcoinNetwork.TESTNET)).toBe(false);
  });
});
