import { describe, expect, it } from "vitest";
import {
  getAbiItem,
  isAddressEqual,
  parseAbi,
  parseEventLogs,
  toFunctionSelector,
  type Address,
  type Hex,
  type Log,
} from "viem";
import { VAULT_ABI } from "./abis";
import { claimStatus, hasClaimEvent, withdrawalKeyId, type WithdrawalKey } from "./claim-status";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
// Receipts captured from deployed vaults on Sepolia and Via testnet. Each file records its block, hash and RPC.
// File layout (provenance, trimmed logs, expected values) follows Arbitrum SDK's replay fixtures.
import claimStandard from "./fixtures/vault-receipts/claim-standard.json";
import claimYield from "./fixtures/vault-receipts/claim-yield.json";
import depositStandard from "./fixtures/vault-receipts/deposit-standard.json";
import depositYield from "./fixtures/vault-receipts/deposit-yield.json";
import withdrawStandard from "./fixtures/vault-receipts/withdraw-standard.json";
import withdrawYield from "./fixtures/vault-receipts/withdraw-yield.json";

const SEPOLIA = 11155111;
const logsOf = (fixture: { logs: { address: string; topics: string[]; data: string }[] }) =>
  fixture.logs as unknown as Log[];
const expectedFrom = (fixture: typeof claimStandard) => ({
  key: {
    chainId: SEPOLIA,
    vault: fixture.event.emitter as Address,
    payloadHash: fixture.decodedArgs.messageHash as Hex,
  } satisfies WithdrawalKey,
  receiver: fixture.decodedArgs.receiver as Address,
  shares: BigInt(fixture.decodedArgs.shares),
});

describe("hasClaimEvent", () => {
  it.each([claimStandard, claimYield])(
    "finds the claim in the deployed vault's receipt $id",
    (fixture) => {
      expect(hasClaimEvent(logsOf(fixture), expectedFrom(fixture))).toBe(true);
    },
  );

  it("refuses the same event from another contract", () => {
    const expected = expectedFrom(claimStandard);
    const copied = logsOf(claimStandard).map((log) => ({
      ...log,
      address: claimYield.event.emitter as Address,
    }));
    expect(hasClaimEvent(copied, expected)).toBe(false);
  });

  it.each([
    [
      "another withdrawal",
      {
        key: {
          ...expectedFrom(claimStandard).key,
          payloadHash: claimYield.decodedArgs.messageHash as Hex,
        },
      },
    ],
    ["another receiver", { receiver: claimYield.decodedArgs.receiver as Address }],
    ["another amount", { shares: 1n }],
    [
      "the other vault",
      { key: { ...expectedFrom(claimStandard).key, vault: claimYield.event.emitter as Address } },
    ],
  ])("refuses a claim event for %s", (_name, change) => {
    expect(
      hasClaimEvent(logsOf(claimStandard), { ...expectedFrom(claimStandard), ...change }),
    ).toBe(false);
  });

  it("refuses a receipt without the event", () => {
    expect(hasClaimEvent([], expectedFrom(claimStandard))).toBe(false);
    expect(hasClaimEvent(logsOf(depositStandard), expectedFrom(claimStandard))).toBe(false);
  });

  it("matches the hash the app computes for that withdrawal", () => {
    const { key, receiver, shares } = expectedFrom(claimStandard);
    expect(computeWithdrawalPayloadHash("14", key.vault, receiver, shares)).toBe(key.payloadHash);
    expect(
      computeWithdrawalPayloadHash("14", key.vault.toLowerCase(), receiver.toLowerCase(), shares),
    ).toBe(key.payloadHash);
  });

  it("refuses an address whose mixed case breaks its checksum", () => {
    const { key, receiver, shares } = expectedFrom(claimStandard);
    const corrupt = `0x${receiver
      .slice(2)
      .toLowerCase()
      .replace(/[a-f]/, (letter) => letter.toUpperCase())}`;
    expect(() => computeWithdrawalPayloadHash("14", key.vault, corrupt, shares)).toThrow(
      "A withdrawal address is not valid",
    );
  });
});

describe("the vault calls the app sends", () => {
  it.each([
    ["depositWithBridge", depositStandard],
    ["depositWithBridge", depositYield],
    ["withdraw", withdrawStandard],
    ["withdraw", withdrawYield],
    ["claimWithdrawal", claimStandard],
    ["claimWithdrawal", claimYield],
  ] as const)("%s has the selector the deployed vault was called with ($1.id)", (name, fixture) => {
    expect(toFunctionSelector(getAbiItem({ abi: VAULT_ABI, name }))).toBe(
      fixture.transaction.selector,
    );
  });
});

// App reads neither of these events: their definitions live here.
// They record what Deposit and Withdrawal emit, and from where.
const BRIDGE_EVENTS = parseAbi([
  "event DepositMessageSent(uint256 indexed vaultNonce, address indexed l1Vault, address indexed l2Vault, address receiver, uint256 shares)",
  "event WithdrawalSent(uint256 indexed nonce, address indexed l1Vault, address indexed l2Vault, address receiver, uint256 shares)",
]);

describe("deposit and withdrawal receipts of the deployed vaults", () => {
  it.each([depositStandard, depositYield, withdrawStandard, withdrawYield])(
    "$id decodes to the recorded values, emitted by the bridge and not by the vault",
    (fixture) => {
      const [log] = parseEventLogs({ abi: BRIDGE_EVENTS, logs: logsOf(fixture) });
      expect(log.eventName).toBe(fixture.event.name);
      expect(isAddressEqual(log.address, fixture.event.emitter as Address)).toBe(true);
      expect(isAddressEqual(log.address, fixture.transaction.to as Address)).toBe(false);
      expect(
        Object.fromEntries(Object.entries(log.args).map(([name, value]) => [name, String(value)])),
      ).toEqual(fixture.decodedArgs);
    },
  );
});

describe("claimStatus", () => {
  const facts = {
    claimProven: false,
    claimedInVault: false,
    claiming: false,
    readiness: "ready",
  } as const;

  it("is claimable only when the vault says unclaimed and the backend says ready", () => {
    expect(claimStatus(facts)).toBe("claimable");
    expect(claimStatus({ ...facts, readiness: "not_ready" })).toBe("not_ready");
  });

  it("is claimed on the vault's word or on a proven claim, whatever the backend says", () => {
    expect(claimStatus({ ...facts, claimedInVault: true })).toBe("claimed");
    expect(
      claimStatus({ ...facts, claimProven: true, claimedInVault: undefined, readiness: undefined }),
    ).toBe("claimed");
  });

  it("stays claiming while a claim is being sent", () => {
    expect(claimStatus({ ...facts, claiming: true })).toBe("claiming");
  });

  it("is unknown, never claimable, when a read failed", () => {
    expect(claimStatus({ ...facts, claimedInVault: undefined })).toBe("unknown");
    expect(claimStatus({ ...facts, readiness: undefined })).toBe("unknown");
  });
});

describe("withdrawalKeyId", () => {
  it("keeps the same nonce in two vaults apart, and ignores letter case", () => {
    const key = expectedFrom(claimStandard).key;
    expect(withdrawalKeyId(key)).not.toBe(
      withdrawalKeyId({ ...key, vault: claimYield.event.emitter as Address }),
    );
    expect(withdrawalKeyId(key)).toBe(
      withdrawalKeyId({ ...key, vault: key.vault.toLowerCase() as Address }),
    );
  });
});
