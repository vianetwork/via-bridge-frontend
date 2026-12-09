import axios from "axios";
import { L1_BTC_DECIMALS, L2_BTC_DECIMALS } from "../constants";
import { ethers } from "ethers";
import { isAddress, isAddressEqual, maxUint256 } from "viem";
import { z } from "zod";
import { SUPPORTED_ASSETS } from "@/services/ethereum/config";
import type { TransactionStatus } from "@/store/transaction-store";
import { API_BASE_URL, API_CONFIG, BRIDGE_CONFIG, getNetworkConfig } from "../config";
import { computeWithdrawalPayloadHash } from "@/utils/payload-hash";
import { GetCurrentRoute } from '@/services/bridge/routes';
import { getEvmTxExplorerUrl } from '@/services/bridge/explorer';

// Define types for the API response
interface Deposit {
  status: string,
  block_number: number,
  l2_receiver: string,
  value: number,
  l1_tx_id: string,
  l2_tx_hash: string,
  created_at: number
}

interface BridgeWithdrawal {
  tx_id: string,
  fee: number,
  withdrawals_count: number,
  block_number: number,
  created_at: number,
}

interface Withdrawal {
  status: string,
  l2_sender: string,
  l1_receiver: string,
  amount: string,
  block_number: number,
  created_at: number,
  l2_tx_hash: string,
  bridge_withdrawal: BridgeWithdrawal,
}

interface TransactionsResponse {
  success: boolean;
  data: {
    deposits: Deposit[];
    withdrawals: Withdrawal[];
  };
  message: string;
}

/** Bitcoin deposits and withdrawals of one pair of accounts. Rejects when backend cannot answer. */
export async function fetchUserTransactions(bitcoinAddress: string, viaAddress: string, signal?: AbortSignal): Promise<TransactionsResponse["data"]> {
  const response = await axios.get<TransactionsResponse>(`${API_BASE_URL}/user/btc/deposit-withdrawal`, {
    params: { l1_account: bitcoinAddress, l2_account: viaAddress },
    signal,
  });
  if (!response.data.success) throw new Error(response.data.message || "Failed to fetch transactions");
  return response.data.data;
}

// Helper function to convert transaction data to our app's format
export function mapApiTransactionsToAppFormat(data: TransactionsResponse["data"]) {
  const { deposits, withdrawals } = data;

  const mappedDeposits = deposits.map(deposit => ({
    id: `deposit-${deposit.l1_tx_id}`,
    type: 'deposit' as const,
    amount: ethers.formatUnits(deposit.value.toString(), L1_BTC_DECIMALS),
    status: deposit.status as TransactionStatus,
    timestamp: deposit.created_at * 1000,
    txHash: deposit.l1_tx_id,
    l1ExplorerUrl: API_CONFIG.endpoints.bitcoin.explorer[BRIDGE_CONFIG.defaultNetwork] + deposit.l1_tx_id,
    l2TxHash: deposit.l2_tx_hash || undefined,
    l2ExplorerUrl: deposit.l2_tx_hash ? new URL(`tx/${deposit.l2_tx_hash}`, getNetworkConfig().blockExplorerUrls[0]).toString() : undefined,
  }));

  const mappedWithdrawals = withdrawals.map(withdrawal => ({
    id: `withdrawal-${withdrawal.l2_tx_hash}`,
    type: 'withdraw' as const,
    amount: ethers.formatUnits(withdrawal.amount, L2_BTC_DECIMALS),
    status: withdrawal.status as TransactionStatus,
    timestamp: withdrawal.created_at * 1000,
    txHash: withdrawal.l2_tx_hash,
    l2ExplorerUrl: new URL(`tx/${withdrawal.l2_tx_hash}`, getNetworkConfig().blockExplorerUrls[0]).toString(),
    l1TxHash: withdrawal.bridge_withdrawal?.tx_id || undefined,
    l1ExplorerUrl: withdrawal.bridge_withdrawal?.tx_id ? API_CONFIG.endpoints.bitcoin.explorer[BRIDGE_CONFIG.defaultNetwork] + withdrawal.bridge_withdrawal.tx_id : undefined,
  }));

  return [...mappedDeposits, ...mappedWithdrawals];
}

// Ethereum API Type Definitions
interface EthDepositData {
  id: string;
  shares: string;
  transaction_hash: string;
  block_timestamp: string;
  receiver: string;
}

interface EthExecutionData {
  transaction_hash: string;
  block_timestamp: string;
}

interface EthDepositResponseItem {
  l1_deposit: EthDepositData;
  l2_execution: EthExecutionData | null;
}

/** Relay row. Older backends leave out fields that identify Withdrawal. */
interface EthWithdrawalExecutionData extends EthExecutionData {
  vault_nonce?: string;
  l1_vault?: string;
  receiver?: string;
  shares?: string;
}
interface EthWithdrawalData {
  id: string;
  nonce: string;
  l1_vault: string;
  l2_vault: string;
  receiver: string; // L1 recipient address for claiming
  shares: string;
  block_number: string;
  block_timestamp: string;
  transaction_hash: string;
}

interface EthWithdrawalResponseItem {
  l2_withdrawal: EthWithdrawalData;
  l1_execution: EthWithdrawalExecutionData | null;
}

interface EthTransactionsResponseData {
  deposits: EthDepositResponseItem[];
  withdrawals: EthWithdrawalResponseItem[];
}

/** USDC deposits and withdrawals of one account. Rejects when backend cannot answer. */
export async function fetchEthUserTransactions(address: string, signal?: AbortSignal): Promise<EthTransactionsResponseData> {
  const response = await axios.get<{ success: boolean; data: EthTransactionsResponseData; message: string }>(
    `${API_BASE_URL}/user/eth/deposit-withdrawal`,
    { params: { l1_address: address, l2_address: address }, signal },
  );
  if (!response.data.success) throw new Error(response.data.message || "Failed to fetch ETH transactions");
  return response.data.data;
}

// Bounded to uint256: larger value passes as digits and then throws in ABI encoding of payload hash.
const digits = z.string().refine((value) => /^\d+$/.test(value) && BigInt(value) <= maxUint256);
const address = z.string().refine((value) => isAddress(value, { strict: false }));
const depositRow = z.object({ shares: digits, transaction_hash: z.string(), block_timestamp: digits });
const withdrawalRow = z.object({ nonce: digits, shares: digits, l1_vault: address, receiver: address, transaction_hash: z.string(), block_timestamp: digits });
// Execution and relay rows are optional evidence. Malformed one counts as absent: its row stays listed.
const executionRow = z.object({ transaction_hash: z.string() });
const relayRow = executionRow.extend({ vault_nonce: z.string().optional(), l1_vault: z.string().optional(), receiver: z.string().optional(), shares: z.string().optional() });

// Ethereum yield vault address to symbol of its share token.
const YIELD_VAULTS = new Map(SUPPORTED_ASSETS.map((asset) => [asset.vaultAddresses.ethereum.yieldBearing.toLowerCase(), asset.l2ValueSymbol]));

const sameAddress = (a: string | undefined, b: string) =>
  a !== undefined && isAddress(a, { strict: false }) && isAddress(b, { strict: false }) && isAddressEqual(a, b);
const sameInteger = (a: string | undefined, b: string) => a !== undefined && /^\d+$/.test(a) && /^\d+$/.test(b) && BigInt(a) === BigInt(b);

/**
 * Backend pairs relay with Withdrawal by nonce alone, and each vault counts nonces from zero.
 * Relay counts only when vault, nonce, receiver and amount are all Withdrawal's.
 */
export function matchingRelay(withdrawal: EthWithdrawalData, relay: EthWithdrawalExecutionData | null): EthWithdrawalExecutionData | undefined {
  if (!relay || !relayRow.safeParse(relay).success) return undefined;
  const matches =
    sameInteger(relay.vault_nonce, withdrawal.nonce) &&
    sameAddress(relay.l1_vault, withdrawal.l1_vault) &&
    sameAddress(relay.receiver, withdrawal.receiver) &&
    sameInteger(relay.shares, withdrawal.shares);
  return matches ? relay : undefined;
}

export function mapEthApiTransactionsToAppFormat(data: EthTransactionsResponseData) {
  const { deposits, withdrawals } = data;

  const ethDepositRoute = GetCurrentRoute('deposit', 'ethereum');
  const ethWithdrawRoute = GetCurrentRoute('withdraw', 'ethereum');

  const mappedDeposits = deposits.filter((item) => depositRow.safeParse(item?.l1_deposit).success).map(item => {
    const deposit = item.l1_deposit;
    const execution = executionRow.safeParse(item.l2_execution).success ? item.l2_execution : null;
    const amount = ethers.formatUnits(deposit.shares, 6); // Assuming USDC (6 decimals)

    // Determine status
    let status: TransactionStatus = 'CommittedToL1';
    if (execution) {
      status = 'ExecutedOnL2';
    }

    return {
      id: `deposit-${deposit.transaction_hash}`,
      type: 'deposit' as const,
      amount: amount,
      status: status,
      timestamp: parseInt(deposit.block_timestamp) * 1000,
      txHash: deposit.transaction_hash,
      l1ExplorerUrl: getEvmTxExplorerUrl(ethDepositRoute.fromNetwork, deposit.transaction_hash) ?? undefined,
      l2TxHash: execution?.transaction_hash,
      l2ExplorerUrl: execution?.transaction_hash
        ? (getEvmTxExplorerUrl(ethDepositRoute.toNetwork, execution.transaction_hash) ?? undefined)
        : undefined,
      symbol: "USDC"
    };
  });

  // One malformed row is left out. Without this check its amount or hash would throw and empty whole list.
  const mappedWithdrawals = withdrawals.filter((item) => withdrawalRow.safeParse(item?.l2_withdrawal).success).map(item => {
    const withdrawal = item.l2_withdrawal;
    const execution = matchingRelay(withdrawal, item.l1_execution);
    const amount = ethers.formatUnits(withdrawal.shares, 6);
    // Relayed comes before Claim. Whether it was claimed is vault's to say, not this row's.
    const status: TransactionStatus = execution ? 'Relayed' : 'ExecutedOnL2';
    // Lower case: backend's letter case carries no checksum, and hashing refuses mixed case with wrong one.
    const l1Vault = withdrawal.l1_vault.toLowerCase();
    const receiver = withdrawal.receiver.toLowerCase();
    const payloadHash = computeWithdrawalPayloadHash(
      withdrawal.nonce,
      l1Vault,
      receiver,
      withdrawal.shares
    );

    return {
      id: `withdrawal-${withdrawal.transaction_hash}`,
      type: 'withdraw' as const,
      amount: amount,
      status: status,
      timestamp: parseInt(withdrawal.block_timestamp) * 1000,
      txHash: withdrawal.transaction_hash,
      l2ExplorerUrl: getEvmTxExplorerUrl(ethWithdrawRoute.fromNetwork, withdrawal.transaction_hash) ?? undefined,
      l1TxHash: execution?.transaction_hash,
      l1ExplorerUrl: execution?.transaction_hash
        ? (getEvmTxExplorerUrl(ethWithdrawRoute.toNetwork, execution.transaction_hash) ?? undefined)
        : undefined,
      // Withdrawal amount is in vault shares. Yield vault's shares are not USDC one to one.
      symbol: YIELD_VAULTS.get(withdrawal.l1_vault.toLowerCase()) ?? "USDC",
      // Additional fields for pending withdrawals
      withdrawalId: withdrawal.nonce, // nonce for claiming
      withdrawalShares: withdrawal.shares, // shares amount
      withdrawalRecipient: receiver, // L1 recipient address
      withdrawalL1Vault: l1Vault, // L1 vault address
      withdrawalPayloadHash: payloadHash, // computed payload hash for checking readiness
    };
  });

  return [...mappedDeposits, ...mappedWithdrawals];
}
