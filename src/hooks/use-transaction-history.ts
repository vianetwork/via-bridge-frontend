"use client";

import { useEffect, useMemo } from "react";
import { skipToken, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAddress, isAddress, isAddressEqual, TransactionNotFoundError } from "viem";
import { getTransaction } from "viem/actions";
import { useConfig } from "wagmi";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { TransferFailedError } from "@/services/bridge/sent-transfer";
import { BRIDGE_CONFIG, getNetworkConfig } from "@/services/config";
import { BTC_API } from "@/services/endpoints";
import { assertClaimed, confirmTransfer, isDropped } from "@/services/ethereum/execute";
import { fetchEthUserTransactions, fetchUserTransactions, mapApiTransactionsToAppFormat, mapEthApiTransactionsToAppFormat } from "@/services/api";
import { isBitcoinTransaction, useTransactionStore, type SavedRow, type Transaction } from "@/store/transaction-store";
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

const sameEvm = (a: string | undefined, b: string | undefined) => !!a && !!b && isAddress(a, { strict: false }) && isAddress(b, { strict: false }) && isAddressEqual(a, b);

/** Saved row is shown only to account that sent it. */
function isSentBy(row: SavedRow, source: HistorySource): boolean {
  if (source.kind === "ethereum") return sameEvm(row.from, source.address);
  return row.chainId === undefined ? row.from === source.bitcoinAddress : sameEvm(row.from, source.viaAddress);
}

function explorerUrl({ chainId, hash }: SavedRow): string {
  if (chainId === undefined) return BTC_API.explorer[BRIDGE_CONFIG.defaultNetwork] + hash;
  // Via explorer of this build's network, as backend rows use.
  const explorer = chainId === ViaTestnet.id ? getNetworkConfig().blockExplorerUrls[0] : EthereumSepolia.blockExplorers.default.url;
  return new URL(`tx/${hash}`, `${explorer}/`).toString();
}

const toTransaction = (row: SavedRow): Transaction => ({
  id: row.id,
  type: row.type,
  amount: row.amount,
  status: row.type === "claim" && row.claimed ? "Processed" : "Pending",
  timestamp: row.timestamp,
  txHash: row.hash,
  symbol: row.symbol,
  [row.chainId === ViaTestnet.id ? "l2ExplorerUrl" : "l1ExplorerUrl"]: explorerUrl(row),
});

/** Saved rows of one page's history, read from storage once page has mounted. */
function useSavedRows(bitcoin: boolean): SavedRow[] {
  const saved = useTransactionStore((state) => state.saved);
  const load = useTransactionStore((state) => state.load);
  // After mount: first render must match prerendered page, which has no storage.
  useEffect(load, [load]);
  return useMemo(() => saved.filter((row) => isBitcoinTransaction(row) === bitcoin), [saved, bitcoin]);
}

/** Reported rows first, then saved rows of connected account that backend does not have yet, newest on top. */
function useMerged(reported: Transaction[] | undefined, source: HistorySource): Transaction[] {
  const saved = useSavedRows(source.kind === "bitcoin");
  const dropReported = useTransactionStore((state) => state.dropReported);
  useEffect(() => {
    if (reported) dropReported(reported);
  }, [reported, dropReported]);
  // Every saved EVM row is watched, shown or not: Claim of another account still locks its Withdrawal.
  useSentTransferOutcomes(saved);
  return useMemo(() => {
    const hashes = new Set(reported?.map((transaction) => transaction.txHash.toLowerCase()));
    const local = saved.filter((row) => isSentBy(row, source) && !hashes.has(row.hash)).map(toTransaction);
    return [...(reported ?? []), ...local].sort((a, b) => b.timestamp - a.timestamp);
  }, [reported, saved, source]);
}

/** Nonce of row, read from node once. Node that does not know hash leaves it unknown. */
async function learnNonce(config: ReturnType<typeof useConfig>, row: { hash: string; nonce?: number; chainId: number }) {
  if (row.nonce !== undefined) return row.nonce;
  const sent = await getTransaction(config.getClient({ chainId: row.chainId }), { hash: row.hash as `0x${string}` }).catch((error: unknown) => {
    if (error instanceof TransactionNotFoundError) return undefined;
    throw error;
  });
  if (sent) useTransactionStore.getState().update(row.chainId, row.hash, { nonce: sent.nonce });
  return sent?.nonce;
}

/**
 * Watches each saved EVM row by its hash until chain gives outcome, also after reload, when nothing else remembers transfer.
 * Known failure removes row. Sped-up transfer moves to hash it confirmed under. Unread outcome leaves row as is.
 * Claim also counts as failed when its nonce went to another transaction, or it was mined without vault's event: vault decides from then on.
 */
function useSentTransferOutcomes(saved: SavedRow[]): void {
  const config = useConfig();
  const queryClient = useQueryClient();
  useQueries({
    queries: saved.flatMap((row) => {
      if (row.chainId === undefined || (row.type === "claim" && row.claimed)) return [];
      const { chainId, hash } = row;
      return [{
        queryKey: ["sent-transfer", chainId, hash],
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
        // Unread outcome is asked for again while page stays open.
        refetchInterval: (query: { state: { status: string } }) => (query.state.status === "error" ? REFRESH_MS : false),
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          const { update, remove } = useTransactionStore.getState();
          const claim = row.type === "claim" ? row.claim : undefined;
          try {
            if (claim) {
              const nonce = await learnNonce(config, { ...row, chainId });
              if (nonce !== undefined && (await isDropped(config, chainId, { hash: hash as `0x${string}`, from: getAddress(row.from), nonce }))) {
                throw new TransferFailedError("The claim's nonce went to another transaction.");
              }
            }
            const receipt = await confirmTransfer(config, chainId, hash as `0x${string}`, signal);
            // Checked before row moves: a sped-up Claim without vault's event fails under hash row is still saved at.
            if (claim) assertClaimed(receipt, { key: { chainId, vault: getAddress(claim.vault), payloadHash: claim.payloadHash as `0x${string}` }, receiver: getAddress(claim.receiver), shares: BigInt(claim.shares) });
            update(chainId, hash, claim ? { hash: receipt.transactionHash, claimed: true } : { hash: receipt.transactionHash });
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
      }];
    }),
  });
}

/** While transfer is open, reported by backend or only saved here, list refreshes by itself. Claims are never reported. */
const refetchIntervalFor = (bitcoin: boolean) => (query: { state: { data?: History } }) => {
  const saved = useTransactionStore.getState().saved.some((row) => row.type !== "claim" && isBitcoinTransaction(row) === bitcoin);
  return saved || query.state.data?.transactions.some((transaction) => isOpen(transaction, bitcoin)) ? REFRESH_MS : false;
};

/** Rows backend reported, and whether it sent rows too malformed to show. */
interface History {
  transactions: Transaction[];
  partial: boolean;
}

async function fetchHistory(source: HistorySource, signal: AbortSignal): Promise<History> {
  if (source.kind === "ethereum") {
    return source.address ? mapEthApiTransactionsToAppFormat(await fetchEthUserTransactions(source.address, signal)) : { transactions: [], partial: false };
  }
  if (!source.bitcoinAddress || !source.viaAddress) return { transactions: [], partial: false };
  const { transactions, partial } = mapApiTransactionsToAppFormat(await fetchUserTransactions(source.bitcoinAddress, source.viaAddress, signal));
  return { transactions: transactions.map((transaction) => ({ ...transaction, symbol: "BTC" })), partial };
}

/**
 * Deposits, withdrawals and claims of connected accounts: Bitcoin for Bitcoin and Via account, USDC for one EVM account.
 * Accounts are part of key: change of account starts fresh list.
 */
export function useTransactionHistory(source: HistorySource) {
  const accounts = source.kind === "bitcoin" ? [source.bitcoinAddress, source.viaAddress] : [source.address];
  const query = useQuery({
    queryKey: ["history", source.kind, ...accounts],
    queryFn: accounts.every(Boolean) ? ({ signal }) => fetchHistory(source, signal) : skipToken,
    refetchInterval: refetchIntervalFor(source.kind === "bitcoin"),
  });
  return {
    transactions: useMerged(query.data?.transactions, source),
    /** Backend left out rows it sent in a shape that cannot be shown. */
    isPartial: query.data?.partial ?? false,
    /** Backend could not be read and nothing it said earlier is at hand. */
    isUnavailable: query.isError && !query.data,
    isLoading: query.isFetching,
    refresh: query.refetch,
  };
}
