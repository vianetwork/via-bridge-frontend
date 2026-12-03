import { describe, expect, it } from "vitest";
import { isAddressEqual, parseAbi, parseEventLogs, toFunctionSelector, type Address, type Hex, type Log } from "viem";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { SUPPORTED_ASSETS } from "./config";
import { BRIDGE_ABI, VAULT_ABI } from "./abis";
// Fixture shape (provenance block, trimmed raw logs, expected decode) is idea only from Arbitrum SDK replay fixtures.
// Differs: one trimmed log per receipt and decimal-string args, no provider replay.
// https://github.com/OffchainLabs/arbitrum-sdk/blob/cbb96c6f7f84d71bdef65d0fd9d3d7275a236711/packages/sdk/tests/unit/fixtureHarness.ts#L113-L153
import depositStandard from "./fixtures/vault-receipts/deposit-standard.json";
import depositYield from "./fixtures/vault-receipts/deposit-yield.json";
import withdrawStandard from "./fixtures/vault-receipts/withdraw-standard.json";
import withdrawYield from "./fixtures/vault-receipts/withdraw-yield.json";
import claimStandard from "./fixtures/vault-receipts/claim-standard.json";
import claimYield from "./fixtures/vault-receipts/claim-yield.json";
import derivedNegatives from "./fixtures/vault-receipts/derived-negatives.json";

// Production decodes only WithdrawalClaimed (claim.ts hasClaimEvent). This test-local decoder covers all three.
// Fragments match deployed logs only. No compiler artifact exists for these proxies.
const BRIDGE_EVENTS = parseAbi([
  "event DepositMessageSent(uint256 indexed vaultNonce, address indexed l1Vault, address indexed l2Vault, address receiver, uint256 shares)",
  "event WithdrawalSent(uint256 indexed nonce, address indexed l1Vault, address indexed l2Vault, address receiver, uint256 shares)",
  "event WithdrawalClaimed(address indexed receiver, uint256 shares, uint256 assets, uint256 exchangeRate, bytes32 indexed messageHash)",
]);
type BridgeEventName = (typeof BRIDGE_EVENTS)[number]["name"];

// Deposit and withdraw events come from bridge proxies, never from called vault. Claims come from called L1 vault.
const SEPOLIA_BRIDGE: Address = "0x51Df0d26818d3ee4Ff115defd96Eee88425A2Cd7";
const VIA_BRIDGE: Address = "0x9dA9DEA66940b14933Dc884F8E0ddb95D04DF21E";
const usdcVaults = SUPPORTED_ASSETS.find((asset) => asset.symbol === "USDC")!.vaultAddresses;

type Step = "deposit" | "withdraw" | "claim";
type Mode = "standard" | "yield";

interface FixtureLog {
  logIndex: string;
  address: string;
  topics: string[];
  data: string;
}

interface ReceiptFixture {
  id: string;
  step: string;
  mode: string;
  provenance: { chainId: string; blockNumber: string; blockHash: string; transactionHash: string; rpcMethods: string[] };
  transaction: { to: string; selector: string };
  status: string;
  event: { name: string };
  logs: FixtureLog[];
  decodedArgs: Record<string, string>;
}

function abiFunction(abi: string[], name: string): string {
  return abi.find((fragment) => fragment.startsWith(`function ${name}(`))!;
}

// Calls come from app's ABIs: receipt captured from another call fails here.
const EXPECTED: Record<Step, { eventName: BridgeEventName; chainId: number; call: string }> = {
  deposit: { eventName: "DepositMessageSent", chainId: EthereumSepolia.id, call: abiFunction(VAULT_ABI, "depositWithBridge") },
  withdraw: { eventName: "WithdrawalSent", chainId: ViaTestnet.id, call: abiFunction(VAULT_ABI, "withdraw") },
  claim: { eventName: "WithdrawalClaimed", chainId: EthereumSepolia.id, call: abiFunction(BRIDGE_ABI, "claimWithdrawal") },
};

function vaultFor(step: Step, mode: Mode): Address {
  const side = step === "withdraw" ? usdcVaults.via : usdcVaults.ethereum;
  return (mode === "standard" ? side.standard : side.yieldBearing) as Address;
}

function emitterFor(step: Step, mode: Mode): Address {
  if (step === "deposit") return SEPOLIA_BRIDGE;
  if (step === "withdraw") return VIA_BRIDGE;
  return vaultFor(step, mode);
}

function toViemLog(log: FixtureLog): Log {
  return {
    address: log.address as Address,
    topics: log.topics as [Hex, ...Hex[]],
    data: log.data as Hex,
    logIndex: Number(log.logIndex),
    blockHash: null,
    blockNumber: null,
    transactionHash: null,
    transactionIndex: null,
    removed: false,
  };
}

// parseEventLogs is strict by default but ignores emitter. Emitter filter below closes that gap.
function decodeBridgeEvent(logs: FixtureLog[], eventName: BridgeEventName, emitter: Address) {
  const matches = parseEventLogs({ abi: BRIDGE_EVENTS, eventName, strict: true, logs: logs.map(toViemLog) })
    .filter((log) => isAddressEqual(log.address, emitter));
  if (matches.length !== 1) {
    throw new Error(`expected one ${eventName} from ${emitter}, found ${matches.length}`);
  }
  return matches[0];
}

function asDecimalStrings(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => [key, typeof value === "bigint" ? value.toString() : value]),
  );
}

const positives: ReceiptFixture[] = [depositStandard, depositYield, withdrawStandard, withdrawYield, claimStandard, claimYield];

describe("deployed vault receipt fixtures", () => {
  it("covers every step in both vault modes", () => {
    expect(positives.map((fixture) => `${fixture.step}-${fixture.mode}`).sort()).toEqual(
      ["claim-standard", "claim-yield", "deposit-standard", "deposit-yield", "withdraw-standard", "withdraw-yield"],
    );
  });

  it.each(positives)("$id decodes strictly from the expected emitter", (fixture) => {
    const step = fixture.step as Step;
    const mode = fixture.mode as Mode;
    const { eventName, chainId, call } = EXPECTED[step];

    expect(fixture.provenance.chainId).toBe(String(chainId));
    expect(fixture.provenance.rpcMethods).toContain("eth_getTransactionReceipt");
    expect(fixture.status).toBe("success");
    expect(isAddressEqual(fixture.transaction.to as Address, vaultFor(step, mode))).toBe(true);
    expect(fixture.transaction.selector).toBe(toFunctionSelector(call));
    expect(fixture.event.name).toBe(eventName);

    const decoded = decodeBridgeEvent(fixture.logs, eventName, emitterFor(step, mode));
    expect(decoded.eventName).toBe(eventName);
    expect(asDecimalStrings(decoded.args)).toEqual(fixture.decodedArgs);
  });
});

describe("derived negative fixtures", () => {
  const byId = Object.fromEntries(derivedNegatives.cases.map((negative) => [negative.id, negative]));

  it("are marked as derived, not captured", () => {
    expect(derivedNegatives.derived).toBe(true);
  });

  it("rejects a log with valid topics and data from the wrong emitter", () => {
    const { logs } = byId["wrong-emitter"];
    // Strict decoding accepts it. Only emitter check rejects it.
    expect(parseEventLogs({ abi: BRIDGE_EVENTS, eventName: "DepositMessageSent", strict: true, logs: logs.map(toViemLog) })).toHaveLength(1);
    expect(() => decodeBridgeEvent(logs, "DepositMessageSent", SEPOLIA_BRIDGE)).toThrow("found 0");
  });

  it("rejects a receipt without the bridge log", () => {
    expect(() => decodeBridgeEvent(byId["missing-log"].logs, "DepositMessageSent", SEPOLIA_BRIDGE)).toThrow("found 0");
  });
});
