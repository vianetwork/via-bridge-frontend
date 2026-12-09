"use client";

import { useEffect, useMemo } from "react";
import { skipToken, useQueries, useQuery } from "@tanstack/react-query";
import { isHash } from "viem";
import { useConfig } from "wagmi";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { TransferFailedError } from "@/services/bridge/sent-transfer";
import { confirmTransfer } from "@/services/ethereum/execute";
import { fetchEthUserTransactions, fetchUserTransactions, mapApiTransactionsToAppFormat, mapEthApiTransactionsToAppFormat } from "@/services/api";
import { isBitcoinTransaction, useTransactionStore, type Transaction } from "@/store/transaction-store";

const REFRESH_MS = 30_000;
/** Whether backend's row may change by itself. USDC rows end at their last bridge step: Claim is not row status. */
function isOpen(transaction: Transaction, bitcoin: boolean): boolean {
  if (bitcoin) return transaction.status !== "Processed" && transaction.status !== "Failed";
  return transaction.status !== (transaction.type === "deposit" ? "ExecutedOnL2" : "Relayed");
}

/** Reported rows first, then local rows backend does not have yet, newest on top. */
function useMerged(reported: Transaction[] | undefined, bitcoin: boolean): Transaction[] {
  const localTransactions = useTransactionStore((state) => state.localTransactions);
  const loadLocalTransactions = useTransactionStore((state) => state.loadLocalTransactions);
  const dropLocalTransactions = useTransactionStore((state) => state.dropLocalTransactions);
  useEffect(loadLocalTransactions, [loadLocalTransactions]);
  useEffect(() => {
    if (reported) dropLocalTransactions(reported);
  }, [reported, dropLocalTransactions]);
  const local = useMemo(() => {
    const hashes = new Set(reported?.map((transaction) => transaction.txHash));
    return localTransactions.filter((transaction) => isBitcoinTransaction(transaction) === bitcoin && !hashes.has(transaction.txHash));
  }, [reported, localTransactions, bitcoin]);
  useSentTransferOutcomes(local, bitcoin);
  return useMemo(() => [...(reported ?? []), ...local].sort((a, b) => b.timestamp - a.timestamp), [reported, local]);
}

/** Chain local row was sent on, when that is EVM chain: Bitcoin deposit has none. */
function sourceChainOf(transaction: Transaction, bitcoin: boolean): number | undefined {
  if (transaction.type === "withdraw") return ViaTestnet.id;
  return bitcoin ? undefined : EthereumSepolia.id;
}

/**
 * Watches each local row by its hash until chain gives outcome, also after reload, when nothing else remembers transfer.
 * Known failure removes row. Sped-up transfer moves to hash it confirmed under.
 * Unread outcome leaves row as is.
 */
function useSentTransferOutcomes(local: Transaction[], bitcoin: boolean): void {
  const config = useConfig();
  useQueries({
    queries: local.flatMap((transaction) => {
      const chainId = sourceChainOf(transaction, bitcoin);
      const { txHash } = transaction;
      if (chainId === undefined || !isHash(txHash)) return [];
      return [{
        queryKey: ["sent-transfer", chainId, txHash],
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
        // Unread outcome is asked for again while page stays open.
        refetchInterval: (query: { state: { status: string } }) => (query.state.status === "error" ? REFRESH_MS : false),
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          const { moveLocalTransaction, removeLocalTransaction } = useTransactionStore.getState();
          try {
            const receipt = await confirmTransfer(config, chainId, txHash, signal);
            moveLocalTransaction(txHash, receipt.transactionHash);
            return "confirmed";
          } catch (error) {
            if (!(error instanceof TransferFailedError)) throw error;
            removeLocalTransaction(txHash);
            return "failed";
          }
        },
      }];
    }),
  });
}

/** While transfer is open, reported by backend or only known here, list refreshes by itself. */
const refetchIntervalFor = (bitcoin: boolean) => (query: { state: { data?: Transaction[] } }) => {
  const local = useTransactionStore.getState().localTransactions.some((transaction) => isBitcoinTransaction(transaction) === bitcoin);
  return local || query.state.data?.some((transaction) => isOpen(transaction, bitcoin)) ? REFRESH_MS : false;
};

type HistorySource =
  | { kind: "bitcoin"; bitcoinAddress: string | undefined; viaAddress: string | undefined }
  | { kind: "ethereum"; address: string | undefined };

async function fetchHistory(source: HistorySource, signal: AbortSignal): Promise<Transaction[] | undefined> {
  if (source.kind === "ethereum") {
    return source.address ? mapEthApiTransactionsToAppFormat(await fetchEthUserTransactions(source.address, signal)) : undefined;
  }
  if (!source.bitcoinAddress || !source.viaAddress) return undefined;
  const reported = await fetchUserTransactions(source.bitcoinAddress, source.viaAddress, signal);
  return mapApiTransactionsToAppFormat(reported).map((transaction) => ({ ...transaction, symbol: "BTC" }));
}

/**
 * Deposits and withdrawals of connected accounts: Bitcoin for Bitcoin and Via account, USDC for one EVM account.
 * Accounts are part of key: change of account starts fresh list.
 */
export function useTransactionHistory(source: HistorySource) {
  const accounts = source.kind === "bitcoin" ? [source.bitcoinAddress, source.viaAddress] : [source.address];
  const query = useQuery({
    queryKey: ["history", source.kind, ...accounts],
    queryFn: accounts.every(Boolean) ? async ({ signal }) => (await fetchHistory(source, signal)) ?? [] : skipToken,
    refetchInterval: refetchIntervalFor(source.kind === "bitcoin"),
  });
  return { transactions: useMerged(query.data, source.kind === "bitcoin"), isLoading: query.isFetching, refresh: query.refetch };
}
