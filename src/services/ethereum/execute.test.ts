import { describe, it, expect, vi, beforeEach } from "vitest";
import { SUPPORTED_ASSETS } from "./config";
import { executeEthereumDeposit } from "./deposit";
import { executeEthereumWithdraw } from "./withdraw";

const calls: { target: string; method: string; args: unknown[] }[] = [];

vi.mock("ethers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ethers")>();
  class Contract {
    constructor(private target: string) {}
    allowance = async () => 0n;
    approve = (...args: unknown[]) => this.send("approve", args);
    depositWithBridge = (...args: unknown[]) => this.send("depositWithBridge", args);
    withdraw = (...args: unknown[]) => this.send("withdraw", args);
    private async send(method: string, args: unknown[]) {
      calls.push({ target: this.target, method, args });
      return { hash: "0xabc", wait: async () => ({}) };
    }
  }
  return { ...actual, ethers: { ...actual.ethers, Contract } };
});

const usdc = SUPPORTED_ASSETS.find((asset) => asset.symbol === "USDC")!;
const signer = { getAddress: async () => "0x000000000000000000000000000000000000dEaD" } as never;
const recipient = "0x1111111111111111111111111111111111111111";

describe("Ethereum bridge execution", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it.each([
    [false, usdc.vaultAddresses.via.standard],
    [true, usdc.vaultAddresses.via.yieldBearing],
  ])("withdraw (yield %s) calls the Via vault with exact base units", async (isYield, vault) => {
    await executeEthereumWithdraw({ asset: usdc, amount: "1.234567", recipientEthereumAddress: recipient, isYield, signer });

    expect(calls).toEqual([{ target: vault, method: "withdraw", args: [1_234_567n, recipient] }]);
  });

  it.each([
    [false, usdc.vaultAddresses.ethereum.standard],
    [true, usdc.vaultAddresses.ethereum.yieldBearing],
  ])("deposit (yield %s) approves and deposits on the Ethereum vault", async (isYield, vault) => {
    await executeEthereumDeposit({ asset: usdc, amount: "0.5", recipientViaAddress: recipient, isYield, signer });

    expect(calls.map(({ method, args }) => [method, args])).toEqual([
      ["approve", [vault, 500_000n]],
      ["depositWithBridge", [500_000n, recipient]],
    ]);
    expect(calls[1].target).toBe(vault);
  });

  it("never starts a wallet write once the transfer is cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      executeEthereumWithdraw({ asset: usdc, amount: "1", recipientEthereumAddress: recipient, isYield: false, signer, signal: controller.signal }),
    ).rejects.toThrow();
    await expect(
      executeEthereumDeposit({ asset: usdc, amount: "1", recipientViaAddress: recipient, isYield: false, signer, signal: controller.signal }),
    ).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it.each(["0,5", "-1", "1.1234567", "0", ""])("rejects %j instead of signing a repaired amount", async (amount) => {
    await expect(
      executeEthereumWithdraw({ asset: usdc, amount, recipientEthereumAddress: recipient, isYield: false, signer }),
    ).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
