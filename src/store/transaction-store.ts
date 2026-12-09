import { create } from "zustand";

export type TransactionStatus =
  | "Pending"
  | "InProgress"
  | "ExecutedOnL2"
  | "CommittedToL1"
  | "ProvedOnL1"
  | "ExecutedOnL1"
  | "Relayed"
  | "Processed"
  | "Failed";

export interface Transaction {
  id: string;
  type: "deposit" | "withdraw";
  amount: string;
  status: TransactionStatus;
  timestamp: number;
  txHash: string;
  l1ExplorerUrl?: string;
  l2ExplorerUrl?: string;
  symbol?: string;
  // What Claim needs, present on USDC withdrawals backend reports.
  withdrawalId?: string;
  withdrawalShares?: string;
  withdrawalRecipient?: string;
  withdrawalL1Vault?: string;
  withdrawalPayloadHash?: string;
}

const STORAGE_KEY = "wallet_local_transactions";

function readStored(): Transaction[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const rows: unknown = stored ? JSON.parse(stored) : [];
    // Value written by older version or by hand may be anything.
    return Array.isArray(rows) ? rows.filter((row) => typeof row?.txHash === "string") : [];
  } catch (error) {
    console.error("Failed to load transactions from localStorage:", error);
    return [];
  }
}

function writeStored(transactions: Transaction[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
  } catch (error) {
    console.error("Failed to save transactions to localStorage:", error);
  }
}

interface TransactionState {
  /** Transfers sent from this browser that backend does not report yet. */
  localTransactions: Transaction[];
  loadLocalTransactions: () => void;
  addLocalTransaction: (transaction: Omit<Transaction, "id" | "timestamp">) => void;
  /** Forgets local row of transfer known to have failed. */
  removeLocalTransaction: (txHash: string) => void;
  /** Sped-up transfer confirmed under another hash: its row and explorer links follow. */
  moveLocalTransaction: (from: string, to: string) => void;
  /** Forgets local rows backend now reports. */
  dropLocalTransactions: (reported: Pick<Transaction, "txHash">[]) => void;
}

export const useTransactionStore = create<TransactionState>((set, get) => ({
  localTransactions: [],
  loadLocalTransactions: () => set({ localTransactions: readStored() }),
  addLocalTransaction: (transaction) => {
    // One row per hash: transfer in progress and observer of its hash may both record it.
    if (get().localTransactions.some((listed) => listed.txHash === transaction.txHash)) return;
    const localTransactions = [{ ...transaction, id: transaction.txHash, timestamp: Date.now() }, ...get().localTransactions];
    writeStored(localTransactions);
    set({ localTransactions });
  },
  removeLocalTransaction: (txHash) => get().dropLocalTransactions([{ txHash }]),
  moveLocalTransaction: (from, to) => {
    const listed = get().localTransactions.find((transaction) => transaction.txHash === from);
    if (!listed || from === to) return;
    get().removeLocalTransaction(from);
    get().addLocalTransaction({
      ...listed,
      txHash: to,
      l1ExplorerUrl: listed.l1ExplorerUrl?.replace(from, to),
      l2ExplorerUrl: listed.l2ExplorerUrl?.replace(from, to),
    });
  },
  dropLocalTransactions: (reported) => {
    const hashes = new Set(reported.map((transaction) => transaction.txHash));
    const localTransactions = get().localTransactions.filter((transaction) => !hashes.has(transaction.txHash));
    if (localTransactions.length === get().localTransactions.length) return;
    writeStored(localTransactions);
    set({ localTransactions });
  },
}));

export const isBitcoinTransaction = (transaction: Transaction) => (transaction.symbol ?? "BTC") === "BTC";
