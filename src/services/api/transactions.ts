import axios from "axios";
import { L1_BTC_DECIMALS, L2_BTC_DECIMALS, MAX_DATE_MS } from "../constants";
import { formatUnits, isAddress, isAddressEqual, maxUint256 } from "viem";
import { z } from "zod";
import { SUPPORTED_ASSETS } from "@/services/ethereum/config";
import { API_BASE_URL } from "@/services/endpoints";
import { NETWORK } from "@/services/config";
import { bitcoinTxid, evmHash, transactionExplorerUrl } from "@/lib/networks";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";

type TransactionStatus =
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

/** Rows of one history answer, and whether rows too malformed to show were left out. */
export interface ReportedHistory {
  transactions: Transaction[];
  partial: boolean;
}

/** Both history endpoints answer with lists of rows. Anything else is no answer, never an empty history. */
const envelope = z.object({
  success: z.literal(true),
  data: z.object({ deposits: z.array(z.unknown()), withdrawals: z.array(z.unknown()) }),
});
type HistoryRows = z.infer<typeof envelope>["data"];

async function fetchHistoryRows(
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<HistoryRows> {
  const response = await axios.get<unknown>(`${API_BASE_URL}${path}`, { params, signal });
  const parsed = envelope.safeParse(response.data);
  if (!parsed.success) throw new Error("The history service gave no usable answer");
  return parsed.data.data;
}

/** Parses each row alone: malformed row is left out and counted, rest stay. Log carries count only, never values. */
function rowsOf<T>(
  items: unknown[],
  schema: z.ZodType<T>,
  kind: string,
): { rows: T[]; dropped: number } {
  const rows = items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  const dropped = items.length - rows.length;
  if (dropped > 0)
    console.warn(`Left out ${dropped} ${kind} rows the backend sent in an unreadable shape`);
  return { rows, dropped };
}

// Bounded to uint256: larger value passes as digits and then throws in ABI encoding of payload hash.
const digits = z.string().refine((value) => /^\d+$/.test(value) && BigInt(value) <= maxUint256);
// Seconds a JavaScript date holds. Larger value would throw when shown.
const unixSeconds = z
  .int()
  .min(0)
  .max(MAX_DATE_MS / 1000);
const secondsText = z.string().regex(/^\d+$/).transform(Number).pipe(unixSeconds);
// Optional link: malformed one leaves out only link, row stays.
const optionalLink = <T>(schema: z.ZodType<T>) => schema.optional().catch(undefined);

const KNOWN_STATUSES = [
  "Pending",
  "InProgress",
  "ExecutedOnL2",
  "CommittedToL1",
  "ProvedOnL1",
  "ExecutedOnL1",
  "Relayed",
  "Processed",
  "Failed",
] as const;
// Newer backend's status keeps its row, with no terminal meaning. Value that is no string is malformed.
const bitcoinStatus = z
  .enum(KNOWN_STATUSES)
  .or(z.string().transform((): TransactionStatus => "Unknown"));
const sats = z.union([z.int().nonnegative(), digits]).transform(BigInt);

const bitcoinDeposit = z.object({
  status: bitcoinStatus,
  value: sats,
  l1_tx_id: bitcoinTxid,
  l2_tx_hash: optionalLink(evmHash),
  created_at: unixSeconds,
});
const bitcoinWithdrawal = z.object({
  status: bitcoinStatus,
  amount: sats,
  l2_tx_hash: evmHash,
  created_at: unixSeconds,
  bridge_withdrawal: optionalLink(z.object({ tx_id: bitcoinTxid })),
});

/** Bitcoin deposits and withdrawals of one pair of accounts. Rejects when backend cannot answer. */
export const fetchUserTransactions = (
  bitcoinAddress: string,
  viaAddress: string,
  signal?: AbortSignal,
) =>
  fetchHistoryRows(
    "/user/btc/deposit-withdrawal",
    { l1_account: bitcoinAddress, l2_account: viaAddress },
    signal,
  );

const bitcoinExplorerUrl = (txid: string) => transactionExplorerUrl(NETWORK.bitcoin, txid);
const viaExplorerUrl = (hash: string) => transactionExplorerUrl(NETWORK.via, hash);

export function mapApiTransactionsToAppFormat(data: HistoryRows): ReportedHistory {
  const deposits = rowsOf(data.deposits, bitcoinDeposit, "Bitcoin deposit");
  const withdrawals = rowsOf(data.withdrawals, bitcoinWithdrawal, "Bitcoin withdrawal");

  const mappedDeposits = deposits.rows.map((deposit): Transaction => ({
    id: `deposit-${deposit.l1_tx_id}`,
    type: "deposit",
    amount: formatUnits(deposit.value, L1_BTC_DECIMALS),
    status: deposit.status,
    timestamp: deposit.created_at * 1000,
    txHash: deposit.l1_tx_id,
    l1ExplorerUrl: bitcoinExplorerUrl(deposit.l1_tx_id),
    l2ExplorerUrl: deposit.l2_tx_hash && viaExplorerUrl(deposit.l2_tx_hash),
  }));

  const mappedWithdrawals = withdrawals.rows.map((withdrawal): Transaction => ({
    id: `withdrawal-${withdrawal.l2_tx_hash}`,
    type: "withdraw",
    amount: formatUnits(withdrawal.amount, L2_BTC_DECIMALS),
    status: withdrawal.status,
    timestamp: withdrawal.created_at * 1000,
    txHash: withdrawal.l2_tx_hash,
    l2ExplorerUrl: viaExplorerUrl(withdrawal.l2_tx_hash),
    l1ExplorerUrl:
      withdrawal.bridge_withdrawal && bitcoinExplorerUrl(withdrawal.bridge_withdrawal.tx_id),
  }));

  return {
    transactions: [...mappedDeposits, ...mappedWithdrawals],
    partial: deposits.dropped + withdrawals.dropped > 0,
  };
}

/** USDC deposits and withdrawals of one account. Rejects when backend cannot answer. */
export const fetchEthUserTransactions = (address: string, signal?: AbortSignal) =>
  fetchHistoryRows(
    "/user/eth/deposit-withdrawal",
    { l1_address: address, l2_address: address },
    signal,
  );

const address = z.string().refine((value) => isAddress(value, { strict: false }));
const depositRow = z.object({
  shares: digits,
  transaction_hash: evmHash,
  block_timestamp: secondsText,
});
const withdrawalRow = z.object({
  nonce: digits,
  shares: digits,
  l1_vault: address,
  receiver: address,
  transaction_hash: evmHash,
  block_timestamp: secondsText,
});
// Execution and relay rows are optional evidence. Malformed one counts as absent: its row stays listed.
const executionRow = z.object({ transaction_hash: evmHash });
const relayRow = executionRow.extend({
  vault_nonce: z.string().optional(),
  l1_vault: z.string().optional(),
  receiver: z.string().optional(),
  shares: z.string().optional(),
});
type EthWithdrawalExecutionData = z.infer<typeof relayRow>;

// Ethereum yield vault address to symbol of its share token.
const YIELD_VAULTS = new Map(
  SUPPORTED_ASSETS.map((asset) => [
    asset.vaultAddresses.ethereum.yieldBearing.toLowerCase(),
    asset.l2ValueSymbol,
  ]),
);

const sameAddress = (a: string | undefined, b: string) =>
  a !== undefined &&
  isAddress(a, { strict: false }) &&
  isAddress(b, { strict: false }) &&
  isAddressEqual(a, b);
const sameInteger = (a: string | undefined, b: string) =>
  a !== undefined && /^\d+$/.test(a) && /^\d+$/.test(b) && BigInt(a) === BigInt(b);

/**
 * Backend pairs relay with Withdrawal by nonce alone, and each vault counts nonces from zero.
 * Relay counts only when vault, nonce, receiver and amount are all Withdrawal's.
 */
export function matchingRelay(
  withdrawal: Record<"nonce" | "l1_vault" | "receiver" | "shares", string>,
  candidate: unknown,
): EthWithdrawalExecutionData | undefined {
  const parsed = relayRow.safeParse(candidate);
  if (!parsed.success) return undefined;
  const relay = parsed.data;
  const matches =
    sameInteger(relay.vault_nonce, withdrawal.nonce) &&
    sameAddress(relay.l1_vault, withdrawal.l1_vault) &&
    sameAddress(relay.receiver, withdrawal.receiver) &&
    sameInteger(relay.shares, withdrawal.shares);
  return matches ? relay : undefined;
}

const ethDeposit = z.object({
  l1_deposit: depositRow,
  l2_execution: executionRow.nullish().catch(undefined),
});
const ethWithdrawal = z.object({ l2_withdrawal: withdrawalRow, l1_execution: z.unknown() });

export function mapEthApiTransactionsToAppFormat(data: HistoryRows): ReportedHistory {
  const deposits = rowsOf(data.deposits, ethDeposit, "USDC deposit");
  const withdrawals = rowsOf(data.withdrawals, ethWithdrawal, "USDC withdrawal");

  const mappedDeposits = deposits.rows.map(
    ({ l1_deposit: deposit, l2_execution: execution }): Transaction => ({
      id: `deposit-${deposit.transaction_hash}`,
      type: "deposit",
      amount: formatUnits(BigInt(deposit.shares), 6), // USDC
      status: execution ? "ExecutedOnL2" : "CommittedToL1",
      timestamp: deposit.block_timestamp * 1000,
      txHash: deposit.transaction_hash,
      l1ExplorerUrl: transactionExplorerUrl(NETWORK.ethereum, deposit.transaction_hash),
      l2ExplorerUrl: execution
        ? transactionExplorerUrl(NETWORK.via, execution.transaction_hash)
        : undefined,
      symbol: "USDC",
    }),
  );

  const mappedWithdrawals = withdrawals.rows.map(
    ({ l2_withdrawal: withdrawal, l1_execution }): Transaction => {
      const execution = matchingRelay(withdrawal, l1_execution);
      // Relayed comes before Claim. Whether it was claimed is vault's to say, not this row's.
      const status: TransactionStatus = execution ? "Relayed" : "ExecutedOnL2";
      // Lower case: backend's letter case carries no checksum, and hashing refuses mixed case with wrong one.
      const l1Vault = withdrawal.l1_vault.toLowerCase();
      const receiver = withdrawal.receiver.toLowerCase();
      return {
        id: `withdrawal-${withdrawal.transaction_hash}`,
        type: "withdraw",
        amount: formatUnits(BigInt(withdrawal.shares), 6),
        status,
        timestamp: withdrawal.block_timestamp * 1000,
        txHash: withdrawal.transaction_hash,
        l2ExplorerUrl: transactionExplorerUrl(NETWORK.via, withdrawal.transaction_hash),
        l1ExplorerUrl: execution
          ? transactionExplorerUrl(NETWORK.ethereum, execution.transaction_hash)
          : undefined,
        // Withdrawal amount is in vault shares. Yield vault's shares are not USDC one to one.
        symbol: YIELD_VAULTS.get(l1Vault) ?? "USDC",
        // What Claim needs: nonce, amount, Recipient, vault, and payload hash readiness is asked by.
        withdrawalId: withdrawal.nonce,
        withdrawalShares: withdrawal.shares,
        withdrawalRecipient: receiver,
        withdrawalL1Vault: l1Vault,
        withdrawalPayloadHash: computeWithdrawalPayloadHash(
          withdrawal.nonce,
          l1Vault,
          receiver,
          withdrawal.shares,
        ),
      };
    },
  );

  return {
    transactions: [...mappedDeposits, ...mappedWithdrawals],
    partial: deposits.dropped + withdrawals.dropped > 0,
  };
}
