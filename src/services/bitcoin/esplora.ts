import axios, { isAxiosError } from "axios";
import { TransferFailedError } from "@/services/bridge/sent-transfer";
import { BTC_API } from "@/services/endpoints";
import type { BitcoinNetwork } from "./types";

const TIMEOUT_MS = 30_000;

/** Endpoints for network, without repeats: testnet4 lists same host twice. */
const endpoints = (network: BitcoinNetwork) => [
  ...new Set([BTC_API.primary[network], BTC_API.fallback[network]]),
];

/**
 * Turns recommended rate into rate Deposit pays, in whole sat/vB.
 * Missing or above-limit rate stops Deposit: guessed fee leaves it stuck or overpaid.
 */
export function depositFeeRate(recommended: unknown, limit: number): bigint {
  if (typeof recommended !== "number" || !Number.isFinite(recommended) || recommended < 0) {
    throw new Error("Could not read the Bitcoin network fee. Try again.");
  }
  const rate = Math.ceil(Math.max(1, recommended));
  if (rate > limit) {
    throw new Error(
      `Bitcoin network fees are above this bridge's limit of ${limit} sat/vB. Try again later.`,
    );
  }
  return BigInt(rate);
}

/** Reads rate for confirmation in about three blocks from first endpoint that answers. */
export async function fetchDepositFeeRate(
  network: BitcoinNetwork,
  limit: number,
  signal: AbortSignal,
): Promise<bigint> {
  for (const api of endpoints(network)) {
    let recommended: unknown;
    try {
      const response = await axios.get<{ halfHourFee?: unknown }>(`${api}/v1/fees/recommended`, {
        timeout: TIMEOUT_MS,
        signal,
      });
      recommended = response.data?.halfHourFee;
    } catch {
      signal.throwIfAborted();
      continue;
    }
    // Answer without usable rate counts as no answer: next endpoint is asked.
    if (typeof recommended === "number" && Number.isFinite(recommended) && recommended >= 0)
      return depositFeeRate(recommended, limit);
  }
  return depositFeeRate(undefined, limit);
}

/** Transaction may or may not have reached network. */
export class BroadcastOutcomeUnknownError extends Error {
  constructor(readonly txId: string) {
    super(
      "The Bitcoin network did not confirm receiving the transaction. Check the explorer before trying again.",
    );
    this.name = "BroadcastOutcomeUnknownError";
  }
}

// Bitcoin Core's answers for transaction it already has, in mempool or in block.
const ALREADY_KNOWN = /txn-already-(known|in-mempool)|already in (block ?chain|utxo set)/i;

/**
 * Posts signed bytes until one endpoint takes them or already has them. Same bytes give same id: reposting is safe.
 */
export async function broadcastTransaction({
  rawTx,
  txId,
  network,
}: {
  rawTx: string;
  txId: string;
  network: BitcoinNetwork;
}): Promise<void> {
  let refusal: string | undefined;
  let unanswered = false;
  // No Cancel here: transaction is signed, and stopping between endpoints would leave its outcome unknown.
  for (const api of endpoints(network)) {
    try {
      await axios.post(`${api}/tx`, rawTx, {
        timeout: TIMEOUT_MS,
        headers: { "Content-Type": "text/plain" },
      });
      return;
    } catch (error) {
      const answer =
        isAxiosError(error) && error.response?.status === 400
          ? String(error.response.data)
          : undefined;
      if (answer && ALREADY_KNOWN.test(answer)) return;
      refusal ??= answer;
      unanswered ||= answer === undefined;
    }
  }
  // Refusal counts only when every endpoint answered: endpoint that did not answer may have taken bytes.
  if (refusal && !unanswered)
    throw new TransferFailedError(`The Bitcoin network refused the transaction: ${refusal}`);
  throw new BroadcastOutcomeUnknownError(txId);
}

/** Longest time broadcast may be under way: endpoints are posted to in turn, each with its time limit. */
export const broadcastWindowMs = (network: BitcoinNetwork) =>
  endpoints(network).length * TIMEOUT_MS;

/**
 * What Bitcoin network says of transaction now.
 * Endpoint that gives no readable answer is no proof: it throws.
 * `missing` only when every endpoint answered that it does not know it.
 */
export async function bitcoinTransactionStatus(
  txId: string,
  network: BitcoinNetwork,
  signal?: AbortSignal,
): Promise<"confirmed" | "pending" | "missing"> {
  for (const api of endpoints(network)) {
    try {
      // Not `/tx/:txid/status`: Esplora answers it with "not confirmed" for txid it does not know.
      const { data } = await axios.get<{ status?: { confirmed?: unknown } }>(`${api}/tx/${txId}`, {
        timeout: TIMEOUT_MS,
        signal,
      });
      const confirmed = data?.status?.confirmed;
      if (typeof confirmed !== "boolean")
        throw new Error("The Bitcoin network gave no readable transaction status");
      return confirmed ? "confirmed" : "pending";
    } catch (error) {
      if (!isAxiosError(error) || error.response?.status !== 404) throw error;
    }
  }
  return "missing";
}
