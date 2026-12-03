import { describe, it, expect, vi } from "vitest";
import { verifyRecipientAddress } from "./address";
import { BitcoinNetwork } from "@/services/bitcoin/types";

vi.mock("@/services/config", () => ({ BRIDGE_CONFIG: { defaultNetwork: "testnet4" } }));

// Valid vectors come from BIP173 (SegWit) and BIP350 (Taproot), independent of scure: https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki#test-vectors-for-v0-v16-native-segregated-witness-addresses
const TESTNET_P2WPKH = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const TESTNET_P2WSH = "tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7";
const TESTNET_TAPROOT = "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c";
const MAINNET_P2WPKH = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";

describe("verifyRecipientAddress for bitcoin", () => {
  it("accepts SegWit and Taproot addresses of the deployment network", () => {
    expect(verifyRecipientAddress(TESTNET_P2WPKH, "bitcoin", BitcoinNetwork.TESTNET)).toBe(true);
    expect(verifyRecipientAddress(TESTNET_P2WSH, "bitcoin", BitcoinNetwork.TESTNET)).toBe(true);
    expect(verifyRecipientAddress(TESTNET_TAPROOT, "bitcoin", BitcoinNetwork.TESTNET)).toBe(true);
    expect(verifyRecipientAddress(MAINNET_P2WPKH, "bitcoin", BitcoinNetwork.MAINNET)).toBe(true);
  });

  it("rejects an address from another network", () => {
    expect(verifyRecipientAddress(MAINNET_P2WPKH, "bitcoin", BitcoinNetwork.TESTNET)).toBe(false);
    expect(verifyRecipientAddress(TESTNET_P2WPKH, "bitcoin", BitcoinNetwork.MAINNET)).toBe(false);
  });

  it("rejects a mistyped address through its checksum", () => {
    expect(verifyRecipientAddress(TESTNET_P2WPKH.slice(0, -1) + "y", "bitcoin", BitcoinNetwork.TESTNET)).toBe(false);
  });

  it("rejects legacy base58 addresses, which the bridge does not take", () => {
    expect(verifyRecipientAddress("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn", "bitcoin", BitcoinNetwork.TESTNET)).toBe(false);
  });

  it("defaults to the deployment network", () => {
    expect(verifyRecipientAddress(TESTNET_TAPROOT, "bitcoin")).toBe(true);
    expect(verifyRecipientAddress(MAINNET_P2WPKH, "bitcoin")).toBe(false);
  });
});
