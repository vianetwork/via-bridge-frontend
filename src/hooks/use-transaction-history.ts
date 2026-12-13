"use client";

import { useEffect, useMemo } from "react";
import { skipToken, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getAddress,
  isAddress,
  isAddressEqual,
  MethodNotFoundRpcError,
  MethodNotSupportedRpcError,
  TransactionNotFoundError,
} from "viem";
import { getTransaction } from "viem/actions";
import { useConfig } from "wagmi";
import { transactionExplorerUrl, ViaTestnet } from "@/lib/networks";
import { TransferFailedError } from "@/services/bridge/sent-transfer";
import { BRIDGE_CONFIG, NETWORK } from "@/services/config";
import { bitcoinTransactionStatus, broadcastWindowMs } from "@/services/bitcoin/esplora";
import { BitcoinNetwork } from "@/services/bitcoin/types";
import {
  assertClaimed,
  confirmTransfer,
  isDropped,
  transactionByNonce,
} from "@/services/ethereum/execute";
import {
  type ReportedHistory,
  type Transaction,
  fetchEthUserTransactions,
  fetchUserTransactions,
  mapApiTransactionsToAppFormat,
  mapEthApiTransactionsToAppFormat,
} from "@/services/api/transactions";
import {
  isBitcoinTransaction,
  sentOf,
  useTransactionStore,
  type SavedRow,
  type SentTransaction,
} from "@/store/transaction-store";
import { refreshAfterTransfer } from "@/utils/queries";

const REFRESH_MS = 30_000;
/** Whether backend's row may change by itself. USDC rows end at their last bridge step: Claim is not row status. */
function isOpen(transaction: Transaction, bitcoin: boolean): boolean {
  if (bitcoin) return transaction.status !== "Processed" && transaction.status !== "Failed";
  return transaction.status !== (transaction.type === "deposit" ? "ExecutedOnL2" : "Relayed");
}

type HistorySource =
  | { kind: "bitcoin"; bitcoinAddress: string | undefined; viaAddress: string | undefined }
  | { kind: "ethereum"; address: string | undefined };

const sameEvm = (a: string | undefined, b: string | undefined) =>
  !!a &&
  !!b &&
  isAddress(a, { strict: false }) &&
  isAddress(b, { strict: false }) &&
  isAddressEqual(a, b);

/** Saved row is shown only to account that sent it. */
function isSentBy(row: SavedRow, source: HistorySource): boolean {
  if (source.kind === "ethereum") return sameEvm(row.from, source.address);
  return row.chainId === undefined
    ? row.from === source.bitcoinAddress
    : sameEvm(row.from, source.viaAddress);
}

function networkOf({ chainId }: SavedRow) {
  if (chainId === undefined) return NETWORK.bitcoin;
  return chainId === ViaTestnet.id ? NETWORK.via : NETWORK.ethereum;
}

const toTransaction = (row: SavedRow): Transaction => ({
  id: row.id,
  type: row.type,
  amount: row.amount,
  status: row.type === "claim" && row.claimed ? "Processed" : "Pending",
  timestamp: row.timestamp,
  txHash: row.hash,
  symbol: row.symbol,
  [row.chainId === ViaTestnet.id ? "l2ExplorerUrl" : "l1ExplorerUrl"]: transactionExplorerUrl(
    networkOf(row),
    row.hash,
  ),
});

/** Saved rows of one page's history, read from storage once page has mounted. */
function useSavedRows(bitcoin: boolean): SavedRow[] {
  const saved = useTransactionStore((state) => state.saved);
  const load = useTransactionStore((state) => state.load);
  // After mount: first render must match prerendered page, which has no storage.
  useEffect(load, [load]);
  return useMemo(
    () => saved.filter((row) => isBitcoinTransaction(row) === bitcoin),
    [saved, bitcoin],
  );
}

/** Reported rows first, then saved rows of connected account that backend does not have yet, newest on top. */
function useMerged(reported: Transaction[] | undefined, source: HistorySource): Transaction[] {
  const saved = useSavedRows(source.kind === "bitcoin");
  const dropReported = useTransactionStore((state) => state.dropReported);
  useEffect(() => {
    if (reported) dropReported(reported);
  }, [reported, dropReported]);
  // Every saved row is watched, shown or not: Claim of another account locks its Withdrawal too.
  useSentTransferOutcomes(saved);
  return useMemo(() => {
    const hashes = new Set(reported?.map((transaction) => transaction.txHash.toLowerCase()));
    const local = saved
      .filter((row) => isSentBy(row, source) && !hashes.has(row.hash))
      .map(toTransaction);
    return [...(reported ?? []), ...local].sort((a, b) => b.timestamp - a.timestamp);
  }, [reported, saved, source]);
}

/**
 * What `replacement` needs, read from node by hash once.
 * Best effort: without it, receipt is read by hash alone.
 */
async function learnSent(
  config: ReturnType<typeof useConfig>,
  row: { chainId: number; hash: string; sent?: SentTransaction },
) {
  if (row.sent) return row.sent;
  const transaction = await getTransaction(config.getClient({ chainId: row.chainId }), {
    hash: row.hash as `0x${string}`,
  }).catch(() => undefined);
  if (!transaction) return undefined;
  const sent = sentOf(transaction);
  useTransactionStore.getState().update(row.chainId, row.hash, { sent });
  return sent;
}

/** Transaction mined in sender's nonce slot. Node without that lookup is searched block by block, other failures throw. */
async function transactionInSlot(
  config: ReturnType<typeof useConfig>,
  chainId: number,
  sender: `0x${string}`,
  nonce: number,
) {
  // Adapted from viem's nonce-slot lookup (node without it searched by block, empty slot gives none, other errors throw):
  // https://github.com/wevm/viem/blob/419c43c4b6a892894698ec8bdd8d642422515f20/src/actions/public/waitForTransactionReceipt.ts#L458-L474
  return getTransaction(config.getClient({ chainId }), { sender, nonce }).catch(
    (error: unknown) => {
      if (error instanceof MethodNotFoundRpcError || error instanceof MethodNotSupportedRpcError)
        return transactionByNonce(config, chainId, sender, nonce);
      if (error instanceof TransactionNotFoundError) return undefined;
      throw error;
    },
  );
}

type Outcome = "confirmed" | "failed" | "pending";

/**
 * Bitcoin row: removed once network no longer knows it, as mempool may drop it.
 * Only read started after its broadcast window counts.
 */
async function bitcoinOutcome(row: SavedRow, signal: AbortSignal): Promise<Outcome> {
  const network = BRIDGE_CONFIG.defaultNetwork;
  const settled = Date.now() - row.timestamp > broadcastWindowMs(network);
  const status = await bitcoinTransactionStatus(row.hash, network, signal);
  if (status !== "missing") return status;
  if (!settled) return "pending";
  useTransactionStore.getState().remove(undefined, row.hash);
  return "failed";
}

/**
 * Watches each saved row until chain gives outcome, also after reload, when nothing else remembers transfer.
 * Known failure removes row, speed-up moves it to hash it confirmed under, unread outcome leaves it as is.
 * Claim fails too when no transaction mined in its nonce slot holds vault's claim event.
 */
function useSentTransferOutcomes(saved: SavedRow[]): void {
  const config = useConfig();
  const queryClient = useQueryClient();
  useQueries({
    queries: saved.flatMap((row) => {
      if (row.type === "claim" && row.claimed) return [];
      // Regtest build has no Bitcoin endpoint for regtest: public testnet's answer says nothing of its rows.
      if (row.chainId === undefined && BRIDGE_CONFIG.defaultNetwork === BitcoinNetwork.REGTEST)
        return [];
      return [
        {
          queryKey: ["sent-transfer", row.chainId ?? "bitcoin", row.hash],
          staleTime: Number.POSITIVE_INFINITY,
          retry: false,
          // Unread or pending outcome is asked for again while page stays open.
          refetchInterval: (query: { state: { status: string; data?: Outcome } }) =>
            query.state.status === "error" || query.state.data === "pending" ? REFRESH_MS : false,
          queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Outcome> => {
            if (row.chainId === undefined) return bitcoinOutcome(row, signal);
            const { chainId, hash } = row;
            const { update, remove } = useTransactionStore.getState();
            const claim = row.type === "claim" ? row.claim : undefined;
            try {
              const sent = await learnSent(config, { ...row, chainId });
              // Dropped row confirms by transaction in its nonce slot. viem looks up nonce only once node forgets first hash,
              // and on node without that lookup (Via) it misses replacement mined before its wait began.
              const dropped =
                sent &&
                (await isDropped(config, chainId, {
                  hash: hash as `0x${string}`,
                  from: row.from,
                  nonce: sent.nonce,
                }));
              const slot = dropped
                ? await transactionInSlot(config, chainId, row.from, sent.nonce)
                : undefined;
              // Empty answer ends Claim only: vault decides it. Withdrawal may be listed by Receiver alone: it stays.
              if (dropped && !slot)
                throw claim
                  ? new TransferFailedError("The claim's nonce went to another transaction.")
                  : new Error("The transaction in this nonce slot was not found");
              // viem's "repriced": same target, value and calldata is same transfer. Claim is proven by its receipt instead.
              if (
                slot &&
                sent &&
                !claim &&
                !(
                  slot.to &&
                  sent.to &&
                  isAddressEqual(slot.to, sent.to) &&
                  slot.input === sent.input &&
                  slot.value === BigInt(sent.value)
                )
              ) {
                throw new TransferFailedError(
                  "The transaction was cancelled or replaced in your wallet and was not sent as reviewed.",
                );
              }
              const replacement =
                !slot && sent ? { ...sent, from: row.from, value: BigInt(sent.value) } : undefined;
              const receipt = await confirmTransfer(
                config,
                chainId,
                slot?.hash ?? (hash as `0x${string}`),
                { signal, replacement, provenByEvents: claim !== undefined },
              );
              // Checked before row moves: a sped-up Claim without vault's event fails under hash row is still saved at.
              if (claim)
                assertClaimed(receipt, {
                  key: {
                    chainId,
                    vault: getAddress(claim.vault),
                    payloadHash: claim.payloadHash as `0x${string}`,
                  },
                  receiver: getAddress(claim.receiver),
                  shares: BigInt(claim.shares),
                });
              update(
                chainId,
                hash,
                claim
                  ? { hash: receipt.transactionHash, claimed: true }
                  : { hash: receipt.transactionHash },
              );
              if (claim) void refreshAfterTransfer(queryClient);
              return "confirmed";
            } catch (error) {
              if (!(error instanceof TransferFailedError)) throw error;
              remove(chainId, hash);
              // Vault and readiness decide whether Claim is offered again.
              if (claim) void refreshAfterTransfer(queryClient);
              return "failed";
            }
          },
        },
      ];
    }),
  });
}

/**
 * While transfer is open, reported by backend or only saved here, or backend could not be read, list refreshes by itself.
 * Claims are never reported.
 */
const refetchIntervalFor =
  (bitcoin: boolean) => (query: { state: { data?: ReportedHistory; status: string } }) => {
    if (query.state.status === "error") return REFRESH_MS;
    // Saved transfers omit the recipient, who may now be viewing this bridge.
    const saved = useTransactionStore
      .getState()
      .saved.some((row) => row.type !== "claim" && isBitcoinTransaction(row) === bitcoin);
    return saved ||
      query.state.data?.transactions.some((transaction) => isOpen(transaction, bitcoin))
      ? REFRESH_MS
      : false;
  };

async function fetchHistory(source: HistorySource, signal: AbortSignal): Promise<ReportedHistory> {
  if (source.kind === "ethereum") {
    return source.address
      ? mapEthApiTransactionsToAppFormat(await fetchEthUserTransactions(source.address, signal))
      : { transactions: [], partial: false };
  }
  return mapApiTransactionsToAppFormat(
    await fetchUserTransactions(source.bitcoinAddress, source.viaAddress, signal),
  );
}

function creditedBalances(source: HistorySource, next: Transaction[], previous?: Transaction[]) {
  // The first history read can see a credit that raced the initial balance read.
  const paid = (tx: Transaction) =>
    tx.status === (source.kind === "bitcoin" ? "Processed" : "ExecutedOnL2");
  const known = new Set(previous?.filter(paid).map((tx) => tx.id));
  const credited = (type: Transaction["type"]) =>
    next.some((tx) => tx.type === type && paid(tx) && !known.has(tx.id));
  const chainId = ViaTestnet.id;
  if (source.kind === "ethereum") {
    const balance = { chainId, functionName: "balanceOf", args: [source.address] };
    return credited("deposit") ? [["readContract", balance]] : [];
  }
  const { bitcoinAddress, viaAddress } = source;
  return [
    bitcoinAddress &&
      credited("withdraw") && ["bitcoin-balance", BRIDGE_CONFIG.defaultNetwork, bitcoinAddress],
    viaAddress && credited("deposit") && ["balance", { chainId, address: viaAddress }],
  ];
}

/**
 * Deposits, withdrawals and claims of connected accounts: Bitcoin for either Bitcoin or Via, USDC for one EVM account.
 * Accounts are part of key: change of account starts fresh list.
 */
export function useTransactionHistory(source: HistorySource) {
  const accounts =
    source.kind === "bitcoin" ? [source.bitcoinAddress, source.viaAddress] : [source.address];
  const query = useQuery({
    queryKey: ["history", source.kind, ...accounts],
    queryFn: accounts.some(Boolean)
      ? async ({ client, signal, queryKey }) => {
          const previous = client.getQueryData<ReportedHistory>(queryKey);
          const next = await fetchHistory(source, signal);
          if (signal.aborted) return next;
          for (const key of creditedBalances(source, next.transactions, previous?.transactions)) {
            if (!key) continue;
            // Invalidation alone reuses a pending first read that may predate the credit.
            await client.cancelQueries({ queryKey: key, type: "active" });
            void client.invalidateQueries({ queryKey: key });
          }
          return next;
        }
      : skipToken,
    refetchInterval: refetchIntervalFor(source.kind === "bitcoin"),
  });
  return {
    transactions: useMerged(query.data?.transactions, source),
    /** Backend left out rows it sent in a shape that cannot be shown. */
    isPartial: query.data?.partial ?? false,
    /** Backend could not be read and nothing it said earlier is at hand. */
    // Kept while retry runs: refetch without data sets status back to pending.
    isUnavailable: query.data === undefined && query.errorUpdatedAt > 0,
    isLoading: query.isFetching,
    refresh: query.refetch,
  };
}
