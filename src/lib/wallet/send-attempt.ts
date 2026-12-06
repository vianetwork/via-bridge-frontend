import type { Config, Connector } from "wagmi";
import { getConnection, watchConnection } from "wagmi/actions";
import { FetchRequest, toUtf8String, type FetchGetUrlFunc } from "ethers";
import { isAddressEqual, type Address } from "viem";

type WalletRequest = (args: { method: string; params?: unknown }) => Promise<unknown>;

const CHANGES = {
  connection: "The wallet connection changed. Review the transfer again.",
  account: "The wallet switched to another account. Review the transfer again.",
  network: "The wallet switched to another network. Review the transfer again.",
} as const;

/** Wallet is no longer one transfer was reviewed with. Nothing was sent after this was thrown. */
export class WalletChangedError extends Error {
  constructor(readonly change: keyof typeof CHANGES) {
    super(CHANGES[change]);
    this.name = "WalletChangedError";
  }
}

// Requests that only read. Every other request is treated as one that makes wallet sign or send.
const READS = new Set([
  "eth_accounts", "eth_blockNumber", "eth_call", "eth_chainId", "eth_estimateGas", "eth_feeHistory", "eth_gasPrice",
  "eth_getBalance", "eth_getBlockByNumber", "eth_getCode", "eth_getTransactionByHash", "eth_getTransactionCount",
  "eth_getTransactionReceipt", "eth_maxPriorityFeePerGas",
]);

const isBroadcast = (body: Uint8Array | null) => body !== null && toUtf8String(body).includes('"eth_sendRawTransaction"');

/** Signed transaction inside JSON-RPC body, single call or batch. */
function broadcastOf(body: Uint8Array | null): string | undefined {
  if (!body) return undefined;
  const calls: unknown = JSON.parse(toUtf8String(body));
  for (const call of Array.isArray(calls) ? calls : [calls]) {
    if (call?.method === "eth_sendRawTransaction" && typeof call.params?.[0] === "string") return call.params[0];
  }
  return undefined;
}

function hasRequest(provider: unknown): provider is { request: WalletRequest } {
  return typeof provider === "object" && provider !== null && "request" in provider && typeof provider.request === "function";
}

/** What identifies wallet transfer was reviewed with. Read it with `useConnection` when person submits. */
export interface ReviewedWallet {
  address: Address;
  connectorUid: string;
}

export type SendAttempt = Awaited<ReturnType<typeof createSendAttempt>>;

/**
 * One reviewed transfer: wallet, account and network it may be sent with.
 * Disconnect or reconnect ends attempt, also when same wallet and account come back.
 * Every request that signs or sends, and separate broadcast of Via Withdrawal, is checked against it first.
 */
export async function createSendAttempt({ config, chainId, signal, reviewed }: {
  config: Config;
  chainId: number;
  signal: AbortSignal;
  /** Account and wallet on screen when person submitted. Attempt starts only for exactly those. */
  reviewed: ReviewedWallet;
}) {
  const connection = getConnection(config);
  if (connection.status !== "connected") throw new Error("Connect a wallet first");
  const connector: Connector = connection.connector;
  const address: Address = connection.address;

  const isReviewed = (current: ReturnType<typeof getConnection>) =>
    current.status === "connected" &&
    current.connector.uid === reviewed.connectorUid &&
    isAddressEqual(current.address, reviewed.address);
  if (!isReviewed(connection)) throw new WalletChangedError("connection");
  if (connection.chainId !== chainId) throw new WalletChangedError("network");

  // Subscribed before first await: change during provider lookup also ends attempt.
  let connectionChanged = false;
  let networkChanged = false;
  const release = watchConnection(config, {
    onChange: (current) => {
      if (!isReviewed(current)) connectionChanged = true;
      if (current.chainId !== chainId) networkChanged = true;
    },
  });
  const provider = await connector.getProvider().catch(() => undefined);
  if (!hasRequest(provider)) {
    release();
    throw new Error("This wallet cannot be used to send");
  }

  const attempt = {
    address,
    connector,
    /** Reason this attempt stopped itself, kept because libraries rewrap errors thrown inside request. */
    stopped: undefined as unknown,
    /** Called in same turn in which signing or sending request is handed to wallet. */
    onPrompt: (): void => {},
    release,

    /** What app itself knows: Cancel, and wallet, account and network selected in app. */
    assertAppState(): void {
      // Stopped attempt stays stopped: caller that swallowed first refusal gets it again.
      if (attempt.stopped !== undefined) throw attempt.stopped;
      if (signal.aborted) stop(signal.reason);
      const current = getConnection(config);
      if (connectionChanged || !isReviewed(current)) stop(new WalletChangedError("connection"));
      if (networkChanged || current.chainId !== chainId) stop(new WalletChangedError("network"));
    },

    /** Asks wallet for its account and network. Wallet that cannot answer ends attempt. */
    readWallet(): Promise<[readonly Address[], number]> {
      return Promise.all([connector.getAccounts(), connector.getChainId()]).catch(() =>
        stop(new WalletChangedError("connection")),
      );
    },

    /** Compares everything without awaiting: nothing runs between this and line after it. */
    assertUnchanged([accounts, walletChainId]: [readonly Address[], number]): void {
      attempt.assertAppState();
      // First account is selected one.
      // Authorised is not enough: wallet that moved from account 1 to account 2 signs for account 1.
      if (!accounts[0] || !isAddressEqual(accounts[0], address)) stop(new WalletChangedError("account"));
      if (walletChainId !== chainId) stop(new WalletChangedError("network"));
    },

    /** Wallet's provider with check in front of every request that is not plain read. */
    wallet: {
      request: async (args: Parameters<WalletRequest>[0]) => {
        if (READS.has(args.method)) return provider.request(args);
        attempt.assertUnchanged(await attempt.readWallet());
        attempt.onPrompt();
        return provider.request(args);
      },
    },

    /**
     * Via RPC connection whose broadcasts pass check, including each retry.
     * Redirect is refused: ethers follows one with request that has lost these hooks.
     */
    viaRpc(
      url: string,
      send: FetchGetUrlFunc = FetchRequest.createGetUrlFunc({ redirect: "error" }),
      /** Called with signed transaction in same turn in which it is handed to network. */
      onBroadcast?: (rawTransaction: string) => void,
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
          if (raw) onBroadcast?.(raw);
        }
        const response = await send(pending, cancel);
        if (response.statusCode >= 300 && response.statusCode < 400) throw new Error("The Via RPC answered with a redirect");
        return response;
      };
      return request;
    },
  };

  function stop(reason: unknown): never {
    attempt.stopped = reason;
    throw reason;
  }

  return attempt;
}
