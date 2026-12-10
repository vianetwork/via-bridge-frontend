import { create } from "zustand";
import { isAddress, isHash, isHex, type Transaction as ChainTransaction } from "viem";
import { z } from "zod";
import { EthereumSepolia, ViaTestnet } from "@/lib/wagmi/chains";
import { BRIDGE_CONFIG } from "@/services/config";

export type TransactionStatus =
  | "Pending"
  | "InProgress"
  | "ExecutedOnL2"
  | "CommittedToL1"
  | "ProvedOnL1"
  | "ExecutedOnL1"
  | "Relayed"
  | "Processed"
  | "Failed"
  // Status string this build does not know: no terminal meaning.
  | "Unknown";

/** Row of history list, reported by backend or saved here. */
export interface Transaction {
  id: string;
  type: "deposit" | "withdraw" | "claim";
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

/** Largest time a JavaScript date holds, in milliseconds (ECMAScript TimeClip). */
export const MAX_DATE_MS = 8_640_000_000_000_000;

const lower = (value: string) => value.toLowerCase();
export const evmHash = z.string().refine((value) => isHash(value));
/** Bitcoin txid as 64 hex characters, either letter case. Byte order is explorer's. */
export const bitcoinTxid = z.hash("sha256");
const evmAddress = z.string().refine((value) => isAddress(value, { strict: false }));
const common = {
  // Storage key of row: chain and first hash. Stays when transfer moves to another hash.
  id: z.string(),
  amount: z.string().regex(/^\d+(\.\d+)?$/),
  symbol: z.string().min(1),
  timestamp: z.int().min(0).max(MAX_DATE_MS),
};
const digits = z.string().regex(/^\d+$/);
/**
 * Transaction as wallet's node gave it, read once after sending.
 * After reload these find transfer's speed-up by sender and nonce.
 * That works where node no longer knows first hash and offers that lookup.
 */
const sent = z.looseObject({ nonce: z.int().nonnegative(), to: evmAddress.nullable(), input: z.string().refine((value) => isHex(value)), value: digits });
const evm = { ...common, chainId: z.literal([ViaTestnet.id, EthereumSepolia.id]), hash: evmHash.transform(lower), from: evmAddress, sent: sent.optional() };
// Loose: fields a newer build adds survive an update by this one.
const savedRow = z.union([
  z.looseObject({ ...common, type: z.literal("deposit"), chainId: z.undefined().optional(), hash: bitcoinTxid.transform(lower), from: z.string().min(1) }),
  z.looseObject({ ...evm, type: z.enum(["deposit", "withdraw"]) }),
  z.looseObject({
    ...evm,
    type: z.literal("claim"),
    chainId: z.literal(EthereumSepolia.id),
    claim: z.looseObject({ vault: evmAddress, payloadHash: evmHash, receiver: evmAddress, shares: digits }),
    // Vault's claim event was seen in receipt of `hash`.
    claimed: z.literal(true).optional(),
  }),
]);

/** Transfer or Claim sent from this browser, saved until backend reports it or it is known to have failed. Claims stay: backend never reports them. */
export type SavedRow = z.infer<typeof savedRow>;
// Known fields only: loose rows also carry an index signature, which `Omit` would collapse to.
type WithoutKeys<Row> = Row extends unknown ? { [K in keyof Row as string extends K ? never : Exclude<K, "id" | "timestamp">]: Row[K] } : never;
type NewRow = WithoutKeys<z.input<typeof savedRow>>;
/** What later reads add to row, or hash that sped-up transfer confirmed under. */
type RowChange = { hash?: string; sent?: SentTransaction; claimed?: true };
export type SentTransaction = z.infer<typeof sent>;
/** Saved form of transaction node gave: value as decimal digits, since JSON holds no bigint. */
export const sentOf = ({ nonce, to, input, value }: Pick<ChainTransaction, "nonce" | "to" | "input" | "value">): SentTransaction => ({ nonce, to, input, value: value.toString() });

// Version is in key: older build never reads or overwrites newer layout.
// Network is in key: regtest shares Via testnet's chain id, and Bitcoin rows name no chain.
const PREFIX = `via-bridge.history.v1:${BRIDGE_CONFIG.defaultNetwork}:`;
const keyOf = (row: Pick<SavedRow, "id">) => PREFIX + row.id;
const isRow = (chainId: number | undefined, hash: string) => (row: SavedRow) => row.chainId === chainId && row.hash === hash.toLowerCase();

function parse(value: unknown): SavedRow | undefined {
  const parsed = savedRow.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Storage that throws (blocked site data, quota) is logged, and the change lives in this page only. */
function attempt<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch (error) {
    console.error("Browser storage of transfer history failed:", error);
    return undefined;
  }
}

// Rows whose first save storage refused: they live in this page only, so their absence from storage says nothing.
const pageOnly = new Set<string>();
function write(row: SavedRow): boolean {
  const saved = attempt(() => (localStorage.setItem(keyOf(row), JSON.stringify(row)), true)) === true;
  if (saved) pageOnly.delete(row.id);
  return saved;
}
const read = (key: string) => attempt(() => parse(JSON.parse(localStorage.getItem(key) ?? "null")));

/** Rows storage holds now. Storage that throws gives none. */
export function readAll(): SavedRow[] {
  const keys = attempt(() => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX))) ?? [];
  // Value under wrong key is copy of another row, not row of its own.
  return keys.flatMap((key) => {
    const row = read(key);
    return row && keyOf(row) === key ? [row] : [];
  });
}

interface TransactionState {
  saved: SavedRow[];
  /** Saved rows were read. Before that, absence of row proves nothing. */
  loaded: boolean;
  load: () => void;
  add: (row: NewRow) => void;
  /**
   * Adds what is learned to row, or moves it to hash it confirmed under: one write.
   * Builds on stored row, so what another tab saved before this read is kept.
   */
  update: (chainId: number | undefined, hash: string, change: RowChange) => void;
  /** Forgets row of transfer known to have failed. */
  remove: (chainId: number | undefined, hash: string) => void;
  /** Forgets rows backend now reports with status this build knows. */
  dropReported: (reported: Pick<Transaction, "txHash" | "status">[]) => void;
}

export const useTransactionStore = create<TransactionState>((set, get) => {
  const adopt = (row: SavedRow) => set({ saved: get().saved.map((each) => (each.id === row.id ? row : each)) });
  const forget = (gone: SavedRow) => {
    attempt(() => localStorage.removeItem(keyOf(gone)));
    pageOnly.delete(gone.id);
    set({ saved: get().saved.filter((row) => row.id !== gone.id) });
  };
  /**
   * Row as storage holds it, while it is still at `hash`. Nothing is returned when another tab removed it, which is forgotten here too,
   * or moved it to a newer hash, which is adopted: what is known about old hash no longer applies.
   */
  const stillAt = (chainId: number | undefined, hash: string): SavedRow | undefined => {
    const listed = get().saved.find(isRow(chainId, hash));
    if (!listed) return undefined;
    // Missing key: removed by another tab. Storage that throws says nothing.
    const stored = pageOnly.has(listed.id) ? undefined : attempt(() => localStorage.getItem(keyOf(listed)));
    if (stored === null) return void forget(listed);
    const current = (stored && attempt(() => parse(JSON.parse(stored)))) || listed;
    if (current.hash === listed.hash) return current;
    adopt(current);
    return undefined;
  };
  return {
    saved: [],
    loaded: false,
    load: () => set({ saved: [...get().saved.filter((row) => pageOnly.has(row.id)), ...readAll().filter((row) => !pageOnly.has(row.id))], loaded: true }),
    add: (input) => {
      const hash = input.hash.toLowerCase();
      if (get().saved.some(isRow(input.chainId, hash))) return;
      const row = parse({ ...input, id: `${input.chainId ?? "bitcoin"}:${hash}`, timestamp: Date.now() });
      if (!row) return console.error("Transfer was not saved: its row has an impossible shape");
      if (!write(row)) pageOnly.add(row.id);
      set({ saved: [row, ...get().saved] });
    },
    update: (chainId, hash, change) => {
      const current = stillAt(chainId, hash);
      const row = current && parse({ ...current, ...change });
      if (!row) return;
      write(row);
      adopt(row);
    },
    remove: (chainId, hash) => {
      const current = stillAt(chainId, hash);
      if (current) forget(current);
    },
    dropReported: (reported) => {
      const hashes = new Set(reported.filter(({ status }) => status !== "Unknown").map(({ txHash }) => txHash.toLowerCase()));
      get().saved.filter((row) => row.type !== "claim" && hashes.has(row.hash)).forEach(forget);
    },
  };
});

// Another tab saved or removed row: read rows again.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key.startsWith(PREFIX)) useTransactionStore.getState().load();
  });
}

/** What `trackSentTransfer` saves for one transfer sent on `chainId` (Bitcoin: undefined). */
export function savedRowsOf(chainId: number | undefined, rowAt: (hash: string) => NewRow) {
  const store = useTransactionStore.getState;
  return {
    add: (hash: string) => store().add(rowAt(hash)),
    move: (from: string, to: string) => store().update(chainId, from, { hash: to }),
    learn: (hash: string, transaction: Parameters<typeof sentOf>[0]) => store().update(chainId, hash, { sent: sentOf(transaction) }),
    remove: (hash: string) => store().remove(chainId, hash),
  };
}

export const isBitcoinTransaction = (transaction: Pick<Transaction, "symbol">) => (transaction.symbol ?? "BTC") === "BTC";
