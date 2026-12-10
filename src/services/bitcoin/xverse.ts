import { addListener, AddressPurpose, BitcoinNetworkType, DefaultAdaptersInfo, isProviderInstalled, request, RpcErrorCode } from "sats-connect";

/** Wallet every Bitcoin request is addressed to: another installed Bitcoin wallet never answers. */
export const XVERSE = DefaultAdaptersInfo.xverse.id;

export interface BitcoinAccount {
  address: string;
  publicKey: string;
  network: BitcoinNetworkType;
}

/** Person declined in wallet. It is their answer, not failure to report. */
export class WalletRejectedError extends Error {
  constructor() {
    super("Rejected in the wallet");
    this.name = "WalletRejectedError";
  }
}

type Method = Parameters<typeof request>[0];

/** One request to Xverse. Resolves with result, rejects with wallet's message. */
export async function askXverse<M extends Method>(method: M, params: Parameters<typeof request<M>>[1]) {
  const response = await request(method, params, XVERSE);
  if (response.status === "success") return response.result;
  if (response.error.code === RpcErrorCode.USER_REJECTION) throw new WalletRejectedError();
  throw new Error(response.error.message);
}

/** Longest wait for silent account read. */
// Xverse that does not answer leaves request open: it cannot be withdrawn.
const XVERSE_READ_MS = 5_000;

// Adapted from Deno std abortablePromise (`Promise.withResolvers` replaced by executor: this build's browsers lack it).
// Late result stays observed through race, and listener goes on settle:
// https://github.com/denoland/std/blob/f834d0223364361169314833e3c7a8f62ce11d58/async/abortable.ts#L126-L137
function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort!: () => void;
  const promise = new Promise<never>((_, reject) => (abort = () => reject(signal.reason)));
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  return Promise.race([promise, p]).finally(() => signal.removeEventListener("abort", abort));
}

/**
 * Reads connected account without prompting.
 * Abort of `signal` rejects with its reason.
 * `null` means not installed or not connected.
 * No answer within limit rejects with message that names Xverse.
 * Address and network come from one answer: they always belong together.
 */
export async function readBitcoinAccount(signal?: AbortSignal): Promise<BitcoinAccount | null> {
  signal?.throwIfAborted();
  if (!isProviderInstalled(XVERSE)) return null;
  const limit = AbortSignal.timeout(XVERSE_READ_MS);
  // Nested instead of `AbortSignal.any`, which this build's browsers lack.
  // Limit inside: caller's listener goes within limit, also when Xverse never answers.
  const bounded = abortable(request("wallet_getAccount", null, XVERSE), limit);
  const response = await (signal ? abortable(bounded, signal) : bounded).catch((error: unknown) => {
    if (!signal?.aborted && limit.aborted) throw new Error("Xverse did not answer. Open Xverse, then try again.");
    throw error;
  });
  if (response.status === "error") {
    if (response.error.code === RpcErrorCode.ACCESS_DENIED) return null;
    throw new Error(response.error.message);
  }
  const payment = response.result.addresses.find((address) => address.purpose === AddressPurpose.Payment);
  if (!payment) return null;
  return { address: payment.address, publicKey: payment.publicKey, network: response.result.network.bitcoin.name };
}

/** Wallet events that make earlier read of account out of date, and what each one changed. */
const CHANGES = { accountChange: "account", networkChange: "network", disconnect: "connection" } as const;

/**
 * Returns release of every listener bound.
 * Event that cannot be bound leaves others bound.
 * Calls `onChange` on each account, network or disconnect event.
 * Xverse without events binds none: sats-connect logs and returns no-op release.
 */
export function onXverseChange(onChange: (change: (typeof CHANGES)[keyof typeof CHANGES]) => void): () => void {
  const releases: (() => void)[] = [];
  for (const [eventName, change] of Object.entries(CHANGES)) {
    try {
      releases.push(addListener({ eventName: eventName as keyof typeof CHANGES, cb: () => onChange(change) }, XVERSE));
    } catch (error) {
      console.warn(`Xverse event ${eventName} is unavailable`, error);
    }
  }
  return () => releases.forEach((release) => release());
}
