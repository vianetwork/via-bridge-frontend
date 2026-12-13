import { inspect, stripVTControlCharacters } from "node:util";
import * as btc from "@scure/btc-signer";
import { expect, test, type Page, type Route } from "@playwright/test";
import * as viem from "viem";
import claim from "../src/services/ethereum/fixtures/vault-receipts/claim-standard.json" with { type: "json" };
import { VAULT_ABI } from "../src/services/ethereum/abis";
import { createTestHarness, experimental_readRawConfig } from "wrangler";

const { main, compatibility_date, assets } = experimental_readRawConfig({}).rawConfig;
const config = { main, compatibility_date, assets: { ...assets, directory: "./out-smoke" } };
const server = createTestHarness({ workers: [{ config }] });
test.use({ baseURL: async ({}, provide) => provide((await server.listen()).url.origin) });
test.afterAll(() => server.close());
test.beforeEach(async ({ context, baseURL }) => {
  await context.routeWebSocket("**/*", (socket) => socket.close());
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort(),
  );
});

test("the Worker sanitizes both CSP formats", async ({ request, baseURL }) => {
  const page = await request.get("/bitcoin-bridge");
  expect(page.headers()["content-security-policy"]).toBeUndefined();
  expect(page.headers()["reporting-endpoints"]).toBe('csp="/csp-report"');
  expect(page.headers()["content-security-policy-report-only"]).toContain(
    "report-to csp; report-uri /csp-report",
  );
  const missing = await request.get("/missing.js");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("<!DOCTYPE html>");
  const send = async (type: string, data: unknown, report: object) => {
    server.clearLogs();
    const headers = { "content-type": type };
    const response = await request.post("/csp-report", { headers, data: JSON.stringify(data) });
    expect(response.status()).toBe(204);
    const logs = () => server.getLogs().map((entry) => stripVTControlCharacters(entry.message));
    await expect.poll(logs).toEqual([inspect({ reports: [report] })]);
  };
  const legacy = {
    "csp-report": {
      "document-uri": `${baseURL}/bitcoin-bridge?private`,
      "blocked-uri": "https://example.org/private",
      "effective-directive": "connect-src",
    },
  };
  const body = {
    documentURL: `${baseURL}/ethereum-bridge#private`,
    blockedURL: "https://img.example.org/?private",
    effectiveDirective: "img-src",
  };
  await send("application/csp-report", legacy, {
    directive: "connect-src",
    blockedOrigin: "https://example.org",
    documentPath: "/bitcoin-bridge",
  });
  await send("application/reports+json", [{ type: "csp-violation", body }], {
    directive: "img-src",
    blockedOrigin: "https://img.example.org",
    documentPath: "/ethereum-bridge",
  });
});

const json = (body: object) => (route: Route) => route.fulfill({ json: body });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const isMobile = (width = 1280) => width < 768;
async function openWallet(page: Page, name: string) {
  if (!isMobile(page.viewportSize()?.width)) return button(page, name).press("Enter");
  await button(page, "Menu").click();
  await page.getByRole("menuitem", { name }).press("Enter");
}

for (const width of [1280, 390, 568]) {
  const menu = isMobile(width) ? "Menu" : "Bridge";
  test(`navigate and find wallets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 568 ? 280 : 900 });
    await page.goto("/");
    await button(page, menu).click();
    await expect(page.getByRole("menuitem", { name: "Bitcoin Bridge" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Ethereum Bridge" }).click();
    await expect(page).toHaveURL(/ethereum-bridge$/);
    await openWallet(page, "Connect Xverse");
    await expect(page.getByRole("link", { name: "Find one" })).toHaveAttribute(
      "href",
      "https://ethereum.org/en/wallets/",
    );
    const install = page.getByRole("link", { name: "Install Xverse" });
    await expect(install).toHaveAttribute("href", "https://www.xverse.app/download");
    await install.click({ trial: true });
    await button(page, "Check for Xverse").click({ trial: true });
    await button(page, "Close").focus();
    await expect(button(page, "Close")).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(button(page, menu === "Menu" ? menu : "Connect Xverse")).toBeFocused();
  });
}

const sender = "0x1111111111111111111111111111111111111111";
const via = 25223;
const sepolia = 11155111;
const sepoliaRpc = "https://sepolia.example.invalid/";
const viaRpc = "https://rpc.testnet.vianetwork.xyz/";
const { receiver, messageHash, shares } = claim.decodedArgs;
const word = (n: number | bigint) => viem.toHex(n, { size: 32 });
const withdrawals = [1, 2].map((n) => ({
  l2_withdrawal: {
    l1_vault: claim.event.emitter,
    shares,
    receiver,
    nonce: String(13 + n),
    transaction_hash: word(n),
    block_timestamp: "1700000000",
  },
}));

const processed = { status: "Processed", created_at: 1700000100 };
const api: Record<string, unknown> = {
  "/fee-estimation": 600,
  "/eth/withdrawals/readiness": [{ payload_hash: messageHash, is_ready: true }],
  "/user/btc/deposit-withdrawal": {
    deposits: [],
    withdrawals: [{ ...processed, amount: "1250000000000000", l2_tx_hash: word(77) }],
  },
  "/user/eth/deposit-withdrawal": { deposits: [], withdrawals },
};

const abi = [...viem.multicall3Abi, ...VAULT_ABI, ...viem.erc4626Abi, ...viem.erc20Abi] as const;
function contractRead(data: viem.Hex): viem.Hex {
  const { functionName, args } = viem.decodeFunctionData({ abi, data });
  if (functionName === "aggregate3") {
    const result = args[0].map(({ callData }) => ({
      success: true,
      returnData: contractRead(callData),
    }));
    return viem.encodeFunctionResult({ abi: viem.multicall3Abi, functionName, result });
  }
  if (functionName === "withdrawalInfo") {
    const result = [args[0] !== messageHash, 144n] as const;
    return viem.encodeFunctionResult({ abi: VAULT_ABI, functionName, result });
  }
  if (functionName === "decimals") return word(6);
  if (functionName === "balanceOf" || functionName === "totalAssets") return word(100_000_000);
  if (functionName === "allowance") return word(0);
  if (functionName === "convertToAssets") return word(args[0] * 2n);
  if (functionName === "previewDeposit") return word(args[0] / 2n);
  return functionName === "approve" ? word(1) : "0x";
}

type Tx = { from: string; to: string; data: viem.Hex; value?: viem.Hex };
type Rpc = { id: number; method: string; params: unknown[] };
const replies: Record<string, unknown> = {
  eth_blockNumber: "0x10",
  eth_getBalance: viem.toHex(10n ** 18n),
  eth_getCode: "0x01",
  eth_estimateGas: "0x30d40",
  eth_gasPrice: "0x30d40",
  eth_getTransactionByHash: null,
  eth_getLogs: [],
  zks_estimateFee: {
    gas_limit: "0x30d40",
    gas_per_pubdata_limit: "0xc350",
    max_fee_per_gas: "0x5f5e100",
    max_priority_fee_per_gas: "0x5f5e100",
  },
};

const mined = { blockNumber: "0x10", logs: [], status: "0x1" };
function rpc({ method, params }: Rpc, chain: number) {
  if (method === "eth_chainId") return viem.toHex(chain);
  if (method === "eth_call") return contractRead((params[0] as Tx).data);
  if (method === "eth_getTransactionReceipt") {
    const logs = params[0] === claim.provenance.transactionHash ? claim.logs : [];
    return { ...mined, transactionHash: params[0], logs };
  }
  if (!Object.hasOwn(replies, method)) throw Error(method);
  return replies[method];
}

async function connect(page: Page, chain: number, bridge: "bitcoin" | "ethereum") {
  const transactions: object[] = [];
  const signatures: string[][] = [];
  let connected = false;
  await page.exposeFunction("walletRequest", ({ method, params }: Rpc) => {
    if (method === "eth_requestAccounts") connected = true;
    if (method === "eth_accounts" || method === "eth_requestAccounts")
      return connected ? [sender] : [];
    if (method === "eth_chainId") return viem.toHex(chain);
    if (method === "eth_getTransactionCount") return "0x0";
    if (method === "eth_getTransactionByHash") return null;
    if (method === "eth_signTypedData_v4") {
      signatures.push(params as string[]);
      throw Error("Stop before signing");
    }
    if (method !== "eth_sendTransaction") throw Error(method);
    const { from, to, data, value } = params[0] as Tx;
    expect(BigInt(value ?? 0)).toBe(0n);
    const { functionName, args } = viem.decodeFunctionData({ abi, data });
    expect(from).toBe(sender);
    transactions.push([to.toLowerCase(), functionName, ...(args ?? [])]);
    return functionName === "claimWithdrawal"
      ? claim.provenance.transactionHash
      : word(transactions.length + 10);
  });
  await page.addInitScript(() => {
    const info = {
      uuid: crypto.randomUUID(),
      name: "Test wallet",
      rdns: "org.example.wallet",
      icon: "data:image/svg+xml,<svg/>",
    };
    const request = Reflect.get(window, "walletRequest");
    const detail = { info, provider: { request, on() {}, removeListener() {} } };
    window.addEventListener("eip6963:requestProvider", () =>
      window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail })),
    );
  });
  await page.route(/^https:/, async (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (origin === "https://api.example.invalid") {
      if (!Object.hasOwn(api, pathname)) throw Error(pathname);
      return route.fulfill({ json: { success: true, data: api[pathname] } });
    }
    if (![viaRpc, sepoliaRpc].includes(req.url()) || req.method() !== "POST") return route.abort();
    const rpcChain = req.url() === viaRpc ? via : sepolia;
    const calls: Rpc | Rpc[] = req.postDataJSON();
    const reply = (call: Rpc) => ({ id: call.id, jsonrpc: "2.0", result: rpc(call, rpcChain) });
    return route.fulfill({ json: Array.isArray(calls) ? calls.map(reply) : reply(calls) });
  });
  await page.goto(`/${bridge}-bridge`);
  await openWallet(page, "Connect EVM Wallet");
  await button(page, "Test wallet").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  return { transactions, signatures };
}

const recipient = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const btcHistory = "**/user/btc/deposit-withdrawal?*";

const testnet = "2NAUYAHhujozruyzpsFRP63mbrdaU5wnEpN";
const mainnet = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
const mempool = "https://mempool.space/testnet4/api";
const coins = `${mempool}/address/${testnet}/utxo`;
const coin = { txid: "fa".repeat(32), vout: 0, value: 100_000 };

async function lateXverse(page: Page) {
  await button(page, "Connect Xverse").first().click();
  await expect(button(page, "Check for Xverse")).toBeVisible();
  await page.evaluate(
    ({ testnet, mainnet }) => {
      let name = "Mainnet";
      const publicKey = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
      const BitcoinProvider = {
        addListener({ eventName, cb }: { eventName: string; cb: () => void }) {
          if (eventName === "networkChange")
            Reflect.set(window, "leaveTestnet", () => {
              name = "Mainnet";
              cb();
            });
          return () => {};
        },
        async request(method: string, params: unknown) {
          if (method === "wallet_changeNetwork") name = "Testnet4";
          if (method === "signPsbt") {
            Reflect.set(window, "prompted", params);
            return new Promise(() => {});
          }
          const address = name === "Mainnet" ? mainnet : testnet;
          const addresses = [{ address, publicKey, purpose: "payment" }];
          const result = { addresses, network: { bitcoin: { name } }, version: "1.9.0" };
          return { id: "1", jsonrpc: "2.0", result };
        },
      };
      Reflect.set(window, "XverseProviders", { BitcoinProvider });
    },
    { testnet, mainnet },
  );
  await button(page, "Check for Xverse").click();
  await button(page, "Switch Network").click();
}

test("late Xverse uses only its testnet account for history and balance", async ({ page }) => {
  const deposit = { ...processed, value: 123456, l1_tx_id: "ac".repeat(32) };
  const data = { deposits: [deposit], withdrawals: [] };
  await page.route(btcHistory, json({ success: true, data }));
  const pending = Promise.withResolvers<Route>();
  await page.route(coins, (route) => pending.resolve(route), { times: 1 });
  await page.goto("/bitcoin-bridge");
  const requests: string[] = [];
  page.on("request", (req) => requests.push(req.url()));
  const history = page.waitForRequest(btcHistory);
  await lateXverse(page);
  expect(new URL((await history).url()).search).toBe(`?l1_account=${testnet}`);
  await page.locator("summary").click();
  await expect(page.getByText(/deposit 0\.00123456 BTC/i)).toBeVisible();
  const read = await pending.promise;
  await page.evaluate(() => Reflect.get(window, "leaveTestnet")());
  await expect(button(page, "Switch Network")).toBeVisible();
  await read.fulfill({ json: [coin] });
  await expect(page.getByText("0.001 BTC")).toHaveCount(0);
  await page.route(coins, json([coin]));
  await button(page, "Switch Network").click();
  await expect(page.getByText("0.001 BTC")).toBeVisible();
  expect(requests.join()).not.toContain(mainnet);
});

test("Xverse receives the reviewed Bitcoin Deposit and no broadcast request", async ({ page }) => {
  await connect(page, via, "bitcoin");
  await page.route(coins, json([coin]));
  await page.route(mempool + "/v1/fees/recommended", json({ halfHourFee: 100 }));
  await lateXverse(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await button(page, "Use maximum").click();
  await expect(page.getByText("Via verifier fee")).toBeVisible();
  await expect(page.getByText(/Max reserves 10,000 sats/)).toBeVisible();
  const submit = button(page, "Initiate Deposit");
  await submit.click();
  await expect(page.getByText(/Not enough Bitcoin/).first()).toBeVisible();
  await page.getByLabel("Transfer Amount").fill("0.0005");
  await submit.click();
  await expect(page.getByText(/Open your wallet.*Bitcoin miner fee: 20,800 sats/)).toBeVisible();
  const prompt = await page.evaluate(() => Reflect.get(window, "prompted"));
  expect(prompt).toMatchObject({ broadcast: false, signInputs: { [testnet]: [0] } });
  const tx = btc.Transaction.fromPSBT(Buffer.from(prompt.psbt, "base64"));
  expect(tx.fee).toBe(20_800n);
  expect(tx.outputsLength).toBe(3);
  expect(viem.toHex(tx.getOutput(0).script!)).toBe("0x6a14" + sender.slice(2));
  expect(tx.getOutputAddress(1, btc.TEST_NETWORK)).toBe(testnet);
  expect(tx.getOutput(1).amount).toBe(29_200n);
  expect(tx.getOutputAddress(2, btc.TEST_NETWORK)).toBe(
    "tb1ppsy8j80jtns42rkpdsfcv25qfschqejxmk6datkvu236eekr4fms06wnz0",
  );
  expect(tx.getOutput(2).amount).toBe(50_000n);
});

async function withdrawalDraft(page: Page) {
  const request = page.waitForRequest(btcHistory);
  const { signatures } = await connect(page, via, "bitcoin");
  expect(new URL((await request).url()).search).toBe(`?l2_account=${sender}`);
  await page.locator("summary").click();
  await expect(page.getByText(/withdraw 0\.00125 BTC/i)).toBeVisible();
  await button(page, "Withdraw").click();
  await page.getByLabel("Transfer Amount").fill("0.001");
  await button(page, "Enter Manually Instead").click();
  await page.getByRole("textbox", { name: /Recipient Bitcoin/ }).fill(recipient);
  await expect(button(page, "Initiate Withdrawal")).toBeEnabled();
  return signatures;
}

test("a changed Bitcoin fee requires review before signing", async ({ page }) => {
  const signatures = await withdrawalDraft(page);
  await page.route("**/fee-estimation?amount=100000", json({ success: true, data: 700 }));
  await button(page, "Initiate Withdrawal").click();
  await expect(page.getByText(/fee is now 700/).first()).toBeVisible();
  expect(signatures).toHaveLength(0);
});

test("Via signs the entered Bitcoin amount and recipient", async ({ page }) => {
  const signatures = await withdrawalDraft(page);
  await button(page, "Initiate Withdrawal").click();
  await expect.poll(() => signatures.length).toBe(1);
  const [[account, payload]] = signatures;
  expect(account.toLowerCase()).toBe(sender);
  const { domain, message } = JSON.parse(payload);
  expect(Number(domain.chainId)).toBe(via);
  expect(BigInt(message.from)).toBe(BigInt(sender));
  expect(BigInt(message.to)).toBe(0x800an);
  expect(BigInt(message.value)).toBe(10n ** 15n);
  const abi = viem.parseAbi(["function withdraw(bytes)"]);
  expect(message.data).toBe(viem.encodeFunctionData({ abi, args: [viem.stringToHex(recipient)] }));
});

async function holdReceipt(page: Page) {
  const requested = Promise.withResolvers<void>();
  const status = Promise.withResolvers<string>();
  await page.route(sepoliaRpc, async (route) => {
    const { method, params, id } = route.request().postDataJSON();
    if (method !== "eth_getTransactionReceipt") return route.fallback();
    requested.resolve();
    const result = { ...mined, transactionHash: params[0], status: await status.promise };
    return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
  });
  return { requested: requested.promise, respond: status.resolve };
}

for (const width of [1280, 390]) {
  test.describe(`USDC at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 } });

    for (const status of ["0x0", "0x1"]) {
      test(`deposit waits for approval (receipt ${status})`, async ({ page }) => {
        const { transactions } = await connect(page, sepolia, "ethereum");
        const approval = await holdReceipt(page);
        const vault = "0x15Cc81D136277b5D38f75151dD5D0DB0571526Fc";
        const token = "0x94a9d9ac8a22534e3faca9f4e7f2e2cf85d5e4c8";
        await page.getByLabel("Transfer Amount").fill("1.25");
        await expect(page.getByText(/0\.625 vUSDC/)).toBeVisible();
        await button(page, "Initiate Deposit").click();
        try {
          await approval.requested;
          const confirming = page.getByRole("heading", { name: "Confirming the allowance" });
          await expect(confirming).toBeVisible();
          expect(transactions).toEqual([[token, "approve", vault, 1_250_000n]]);
        } finally {
          approval.respond(status);
        }
        if (status === "0x0") {
          await expect(page.getByText(/failed on the network/).first()).toBeVisible();
          expect(transactions).toHaveLength(1);
        } else {
          await expect
            .poll(() => transactions.slice(1))
            .toEqual([[vault.toLowerCase(), "depositWithBridge", 1_250_000n, sender]]);
        }
      });
    }

    test("Via withdraws vUSDC shares to the Ethereum recipient", async ({ page }) => {
      const { transactions } = await connect(page, via, "ethereum");
      await button(page, "Withdraw").click();
      await page.getByLabel("Transfer Amount").fill("1.25");
      await expect(page.getByText(/2\.5 USDC/)).toBeVisible();
      await button(page, "Use Different").click();
      await page.getByRole("textbox", { name: /Recipient Ethereum/ }).fill(receiver);
      await button(page, "Initiate Withdrawal").click();
      const vault = "0x327d741e500e11ab69f9d1a496a0ab4f934fa463";
      await expect.poll(() => transactions).toEqual([[vault, "withdraw", 1_250_000n, receiver]]);
    });

    test("a successful receipt without a Claim event proves nothing", async ({ page }) => {
      await connect(page, sepolia, "ethereum");
      const receipt = await holdReceipt(page);
      receipt.respond("0x1");
      await page.getByRole("button", { name: /Withdrawals and claims/ }).click();
      await button(page, "Claim").click();
      await expect(page.getByText(/did not record a claim/).first()).toBeVisible();
      await expect(page.getByText("Claimed", { exact: true })).toHaveCount(0);
    });

    test("a Vault flag stays distinct from a Claim proven by receipt", async ({ page }) => {
      const { transactions } = await connect(page, sepolia, "ethereum");
      const rows = page.getByRole("dialog").getByRole("group");
      const row = (n: number) => rows.filter({ has: page.locator(`a[href$="${word(n)}"]`) });
      await page.getByRole("button", { name: /Withdrawals and claims/ }).click();
      await expect(row(1)).toContainText("Ready to Claim");
      await expect(row(2)).toContainText("Vault reports claimed");
      const data = { deposits: [], withdrawals: withdrawals.toReversed() };
      await page.route("**/user/eth/deposit-withdrawal?*", json({ success: true, data }));
      await button(page, "Claim").click();
      await expect(rows.first().and(row(2)).getByRole("link")).toBeVisible();
      await expect(row(1)).toContainText("Claimed");
      await expect(row(2)).toContainText("Vault reports claimed");
      expect(transactions).toEqual([
        [claim.transaction.to, "claimWithdrawal", 14n, BigInt(shares), receiver],
      ]);
    });
  });
}
