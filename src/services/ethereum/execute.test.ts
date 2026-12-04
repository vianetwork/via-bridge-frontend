import { describe, it, expect, vi, beforeEach } from "vitest";
import { ethers } from "ethers";
import { getConnection, type Config } from "@wagmi/core";
import { SUPPORTED_ASSETS } from "./config";
import { ERC20_ABI, VAULT_ABI } from "./abis";
import { executeEthereumDeposit } from "./deposit";
import { executeEthereumWithdraw } from "./withdraw";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { freezeConnection } from "@/lib/wagmi/connection";

vi.mock("@wagmi/core", () => ({ getConnection: vi.fn() }));

// Real ethers Contract encodes each write. Fake signer decodes what reaches sendUncheckedTransaction, wallet boundary.
const abi = new ethers.Interface([...ERC20_ABI, ...VAULT_ABI]);
const calls: { target: string; method: string; args: unknown[]; tx: ethers.TransactionRequest }[] = [];
const hooks: {
  allowance: bigint;
  afterAllowanceRead?: () => void;
  afterApprovalMined?: () => void;
  duringCodeRead?: () => Promise<void>;
  duringGasEstimate?: () => void;
  duringBlockNumber?: () => void;
} = { allowance: 0n };

const usdc = SUPPORTED_ASSETS.find((asset) => asset.symbol === "USDC")!;
const account = "0x000000000000000000000000000000000000dEaD";
const otherAccount = "0x2222222222222222222222222222222222222222";
const recipient = "0x1111111111111111111111111111111111111111";
const ethereumChainId = GetCurrentRoute("deposit", "ethereum").fromNetwork.chainId!;
const viaChainId = GetCurrentRoute("withdraw", "ethereum").fromNetwork.chainId!;

// Wallet state as reported. Tests change it mid-flow to simulate user switching account, chain or connector.
const wallet = {
  chainId: ethereumChainId,
  accounts: [account],
  codeless: new Set<string>(),
  rpcDown: false,
  codeChecks: [] as string[],
  log: [] as string[],
};
const connection = { address: account, connector: { uid: "metamask", name: "MetaMask" } };
vi.mocked(getConnection).mockImplementation(() => connection as never);

const signer = {
  address: account,
  getAddress: async () => account,
  call: async () => {
    hooks.afterAllowanceRead?.();
    return abi.encodeFunctionResult("allowance", [hooks.allowance]);
  },
  estimateGas: async () => {
    wallet.log.push("estimateGas");
    hooks.duringGasEstimate?.();
    return 90_000n;
  },
  // Same shape as ethers JsonRpcSigner.sendTransaction: getBlockNumber, then this.sendUncheckedTransaction.
  async sendTransaction(this: { sendUncheckedTransaction: (tx: ethers.TransactionRequest) => Promise<string> }, tx: ethers.TransactionRequest) {
    wallet.log.push("getBlockNumber");
    hooks.duringBlockNumber?.();
    const hash = await this.sendUncheckedTransaction(tx);
    return { hash, wait: async () => { if (hash === "0xapprove") hooks.afterApprovalMined?.(); } };
  },
  sendUncheckedTransaction: async (tx: ethers.TransactionRequest) => {
    wallet.log.push("send");
    const { name, args } = abi.parseTransaction({ data: tx.data as string })!;
    calls.push({ target: String(tx.to).toLowerCase(), method: name, args: [...args], tx });
    return `0x${name}`;
  },
  provider: {
    send: async (method: string, params: unknown[]) => {
      wallet.log.push(method);
      if (method === "eth_chainId") return `0x${wallet.chainId.toString(16)}`;
      if (method === "eth_accounts") return wallet.accounts;
      const address = params[0] as string;
      wallet.codeChecks.push(address);
      await hooks.duringCodeRead?.();
      if (wallet.rpcDown) throw new Error("fetch failed");
      return wallet.codeless.has(address) ? "0x" : "0x6080";
    },
  },
} as never;
// Frozen at call time, as form does at attempt start.
const attempt = () => ({ signer, assertConnection: freezeConnection({} as Config).assertUnchanged });
const deposit = (overrides: { recipientViaAddress?: string; signal?: AbortSignal; isYield?: boolean } = {}) =>
  executeEthereumDeposit({ asset: usdc, amount: "0.5", recipientViaAddress: recipient, isYield: false, ...attempt(), ...overrides });
const withdraw = (overrides: { recipientEthereumAddress?: string; signal?: AbortSignal; amount?: string; isYield?: boolean } = {}) =>
  executeEthereumWithdraw({ asset: usdc, amount: "1", recipientEthereumAddress: recipient, isYield: false, ...attempt(), ...overrides });

const token = usdc.addresses.sepolia;
const depositVault = usdc.vaultAddresses.ethereum.standard;
const withdrawVault = usdc.vaultAddresses.via.standard;
const methods = () => calls.map(({ method }) => method);

beforeEach(() => {
  calls.length = 0;
  Object.assign(hooks, { allowance: 0n, afterAllowanceRead: undefined, afterApprovalMined: undefined, duringCodeRead: undefined, duringGasEstimate: undefined, duringBlockNumber: undefined });
  Object.assign(wallet, { chainId: ethereumChainId, accounts: [account], codeless: new Set(), rpcDown: false, codeChecks: [], log: [] });
  Object.assign(connection, { address: account, connector: { uid: "metamask", name: "MetaMask" } });
});

describe("Ethereum bridge execution", () => {
  it.each([
    [false, usdc.vaultAddresses.via.standard],
    [true, usdc.vaultAddresses.via.yieldBearing],
  ])("withdraw (yield %s) calls the Via vault with exact base units", async (isYield, vault) => {
    wallet.chainId = viaChainId;
    await withdraw({ amount: "1.234567", isYield });

    expect(calls.map(({ target, method, args }) => ({ target, method, args }))).toEqual([
      { target: vault.toLowerCase(), method: "withdraw", args: [1_234_567n, recipient] },
    ]);
  });

  it.each([
    [false, usdc.vaultAddresses.ethereum.standard],
    [true, usdc.vaultAddresses.ethereum.yieldBearing],
  ])("deposit (yield %s) approves and deposits on the Ethereum vault", async (isYield, vault) => {
    await deposit({ isYield });

    expect(calls.map(({ method, args }) => [method, args])).toEqual([
      ["approve", [vault, 500_000n]],
      ["depositWithBridge", [500_000n, recipient]],
    ]);
    expect(calls[1].target).toBe(vault.toLowerCase());
  });

  it("sends each write with sender, chain and gas limit fixed before the final wallet check", async () => {
    await deposit();
    for (const { tx } of calls) {
      expect(tx).toMatchObject({ from: account, chainId: ethereumChainId, gasLimit: 90_000n });
    }
    // Per write: chain and code, gas estimate, ethers' block number, then chain and account last. Nothing but send follows.
    const perWrite = ["eth_chainId", "eth_getCode", "estimateGas", "getBlockNumber", "eth_chainId", "eth_accounts", "send"];
    expect(wallet.log).toEqual([
      "eth_chainId", "eth_getCode", "eth_getCode", ...perWrite.slice(2),
      ...perWrite,
    ]);
  });

  it("never starts a wallet write once the transfer is cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    wallet.chainId = viaChainId;
    await expect(withdraw({ signal: controller.signal })).rejects.toThrow();
    wallet.chainId = ethereumChainId;
    await expect(deposit({ signal: controller.signal })).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it.each(["0,5", "-1", "1.1234567", "0", ""])("rejects %j instead of signing a repaired amount", async (amount) => {
    wallet.chainId = viaChainId;
    await expect(withdraw({ amount })).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});

describe("checks before each wallet write", () => {
  it.each<[string, () => void, RegExp]>([
    ["the wallet is on another chain", () => { wallet.chainId = viaChainId; }, /Wallet is on chain/],
    ["another account is active", () => { wallet.accounts = [otherAccount]; }, /Wallet account changed/],
    ["another connector is active", () => { connection.connector = { uid: "rabby", name: "Rabby" }; }, /Wallet connection changed/],
    ["the token has no code", () => { wallet.codeless.add(token); }, /No contract at/],
    ["the vault has no code", () => { wallet.codeless.add(depositVault); }, /No contract at/],
  ])("deposit sends no approval and no deposit when %s", async (_case, change, message) => {
    // Changed after attempt froze its connection, before any wallet read resolves.
    const pending = deposit();
    change();
    await expect(pending).rejects.toThrow(message);
    expect(calls).toEqual([]);
  });

  it("deposit rejects a malformed recipient before any wallet request", async () => {
    await expect(deposit({ recipientViaAddress: "0x1234" })).rejects.toThrow(/Invalid recipient/);
    expect(calls).toEqual([]);
    expect(wallet.codeChecks).toEqual([]);
  });

  it("reports an RPC failure as such, not as a missing contract", async () => {
    wallet.rpcDown = true;
    const error = await deposit().then(() => null, (e: Error) => e.message);
    expect(error).toMatch(/RPC request failed/);
    expect(error).not.toMatch(/No contract/);
    expect(calls).toEqual([]);
  });

  it("sends nothing when the account changes while a contract code read is pending", async () => {
    hooks.duringCodeRead = async () => {
      await Promise.resolve();
      wallet.accounts = [otherAccount];
    };
    await expect(deposit()).rejects.toThrow(/Wallet account changed/);
    wallet.chainId = viaChainId;
    wallet.accounts = [account];
    await expect(withdraw()).rejects.toThrow(/Wallet account changed/);
    expect(calls).toEqual([]);
  });

  it.each<[string, () => void, RegExp]>([
    ["account", () => { wallet.accounts = [otherAccount]; }, /Wallet account changed/],
    ["connector", () => { connection.connector = { uid: "walletconnect", name: "WalletConnect" }; }, /Wallet connection changed/],
  ])("sends nothing when the %s changes during ethers' block number read before send", async (_, change, error) => {
    hooks.duringBlockNumber = change;
    wallet.chainId = viaChainId;
    await expect(withdraw()).rejects.toThrow(error);
    expect(calls).toEqual([]);
  });

  it("sends nothing when the account changes during gas estimation", async () => {
    hooks.duringGasEstimate = () => { wallet.accounts = [otherAccount]; };
    wallet.chainId = viaChainId;
    await expect(withdraw()).rejects.toThrow(/Wallet account changed/);
    expect(calls).toEqual([]);
  });

  it.each<[string, () => void, RegExp]>([
    ["account", () => { wallet.accounts = [otherAccount]; }, /Wallet account changed/],
    ["chain", () => { wallet.chainId = viaChainId; }, /Wallet is on chain/],
    // Same address on connector B: connector A's wallet keeps reporting frozen account and chain.
    ["connector", () => { connection.connector = { uid: "rabby", name: "Rabby" }; }, /Wallet connection changed/],
  ])("keeps a confirmed approval but sends no deposit when the %s changes during the approval wait", async (_case, change, reason) => {
    hooks.afterApprovalMined = change;
    const error = await deposit().then(() => null, (e: Error) => e.message);
    expect(error).toMatch(/Approval 0xapprove is confirmed, but the deposit was not sent/);
    expect(error).toMatch(reason);
    expect(methods()).toEqual(["approve"]);
  });

  it("checks the account again after the allowance read", async () => {
    hooks.allowance = 10n ** 18n;
    hooks.afterAllowanceRead = () => { wallet.accounts = [otherAccount]; };
    await expect(deposit()).rejects.toThrow(/Wallet account changed/);
    expect(calls).toEqual([]);
  });

  it("checks token code only before the approval, the one write that calls the token", async () => {
    await deposit();
    expect(wallet.codeChecks).toEqual([token, depositVault, depositVault]);
  });

  it("withdraw checks the Via vault only and sends nothing on the wrong chain", async () => {
    await expect(withdraw()).rejects.toThrow(/Wallet is on chain/);
    expect(calls).toEqual([]);

    wallet.chainId = viaChainId;
    wallet.codeChecks = [];
    await withdraw();
    expect(wallet.codeChecks).toEqual([withdrawVault]);
  });

  it("withdraw rejects a malformed recipient", async () => {
    wallet.chainId = viaChainId;
    await expect(withdraw({ recipientEthereumAddress: "not-an-address" })).rejects.toThrow(/Invalid recipient/);
    expect(calls).toEqual([]);
  });
});
