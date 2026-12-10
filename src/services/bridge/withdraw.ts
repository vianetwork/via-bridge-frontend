import {
  BrowserProvider,
  FetchRequest,
  JsonRpcSigner,
  toUtf8String,
  type FetchGetUrlFunc,
} from "ethers";
import { custom } from "viem";
import { Provider, Signer, types } from "via-ethers";
import type { SendAttempt } from "@/lib/wallet/send-attempt";
import { L1_BTC_DECIMALS, L2_BTC_DECIMALS } from "@/services/constants";
import { isWalletRejection } from "@/utils/errors";
import type { TransferStep } from "./types";

const SATS_TO_VIA_UNITS = 10n ** BigInt(L2_BTC_DECIMALS - L1_BTC_DECIMALS);

const isBroadcast = (body: Uint8Array | null) =>
  body !== null && toUtf8String(body).includes('"eth_sendRawTransaction"');

/** Signed transaction inside JSON-RPC body, single call or batch. */
function broadcastOf(body: Uint8Array | null): string | undefined {
  if (!body) return undefined;
  const calls: unknown = JSON.parse(toUtf8String(body));
  for (const call of Array.isArray(calls) ? calls : [calls]) {
    if (call?.method === "eth_sendRawTransaction" && typeof call.params?.[0] === "string")
      return call.params[0];
  }
  return undefined;
}

/**
 * Via RPC connection whose broadcasts pass attempt's check, including each retry.
 * Redirect is refused: ethers follows one with request that has lost these hooks.
 */
function viaRpc(
  attempt: SendAttempt,
  url: string,
  send: FetchGetUrlFunc,
  onBroadcast: (rawTransaction: string) => void,
): FetchRequest {
  const request = new FetchRequest(url);
  request.preflightFunc = async (pending) => {
    if (isBroadcast(pending.body)) attempt.assertUnchanged(await attempt.readWallet());
    return pending;
  };
  request.getUrlFunc = async (pending, cancel) => {
    if (isBroadcast(pending.body)) {
      attempt.assertAppState();
      const raw = broadcastOf(pending.body);
      if (raw) onBroadcast(raw);
    }
    const response = await send(pending, cancel);
    if (response.statusCode >= 300 && response.statusCode < 400)
      throw new Error("The Via RPC answered with a redirect");
    return response;
  };
  return request;
}

/**
 * Sends Bitcoin Withdrawal from Via. Only module that loads ethers and via-ethers: page loads it on submit.
 * Both go through attempt: signature request through its wallet, broadcast through its RPC connection.
 * Wallet signs typed data, then via-ethers broadcasts signed transaction on Via RPC, which wallet never sees.
 */
export async function executeViaWithdrawal({
  attempt,
  chainId,
  rpcUrl,
  sats,
  recipient,
  report,
  onSent,
  send = FetchRequest.createGetUrlFunc({ redirect: "error" }),
}: {
  attempt: SendAttempt;
  report: (step: TransferStep) => void;
  chainId: number;
  rpcUrl: string;
  sats: bigint;
  recipient: string;
  /** Called with transaction hash when signed transaction leaves for Via RPC: hash stays known when answer is lost. */
  onSent: (txHash: string) => void;
  /** Replaces HTTP transport in tests. */
  send?: FetchGetUrlFunc;
}): Promise<{ txHash: string }> {
  const via = new Provider(
    viaRpc(attempt, rpcUrl, send, (raw) => {
      const { hash } = types.Transaction.from(raw);
      if (hash) onSent(hash);
    }),
    chainId,
  );
  attempt.onPrompt = () => report("SigningTransfer");
  // viem names refusal in wallet (EIP-1193 4001, WalletConnect 5000), which ethers rewraps.
  // No retry: retried request would open second prompt.
  const { request } = custom(attempt.wallet, { retryCount: 0 })({});
  let rejected: unknown;
  const wallet = new BrowserProvider(
    {
      request: async (args) => {
        try {
          const answer = await request(args as Parameters<typeof request>[0]);
          // Signature is wallet's last part. What follows is bridge's send.
          if (args.method === "eth_signTypedData_v4") report("Broadcasting");
          return answer;
        } catch (error) {
          if (isWalletRejection(error)) rejected = error;
          throw error;
        }
      },
    },
    chainId,
  );
  // via-ethers types its first argument as signer on Via provider. Its third argument is provider it uses.
  const walletSigner = new JsonRpcSigner(wallet, attempt.address) as unknown as Parameters<
    typeof Signer.from
  >[0];
  const signer = Signer.from(walletSigner, chainId, via);
  const amount = sats * SATS_TO_VIA_UNITS;
  try {
    // Early check reports changed wallet as WalletChangedError. Without it ethers reports network or unknown error.
    attempt.assertUnchanged(await attempt.readWallet());
    if ((await via.getBalance(attempt.address)) < amount)
      throw new Error("Not enough balance for this withdrawal");
    const transaction = await signer.withdraw({ to: recipient, amount });
    return { txHash: transaction.hash };
  } catch (error) {
    throw attempt.stopped ?? rejected ?? error;
  } finally {
    wallet.destroy();
    via.destroy();
  }
}
