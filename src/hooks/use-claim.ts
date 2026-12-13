"use client";

import { useMemo } from "react";
import {
  skipToken,
  useMutation,
  useMutationState,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import axios from "axios";
import { formatUnits, getAddress, isAddress, isHash, type Address } from "viem";
import { useConfig, useConnection, useReadContracts } from "wagmi";
import { getContractEvents } from "wagmi/actions";
import { EthereumSepolia } from "@/lib/networks";
import { createSendAttempt, type ReviewedWallet } from "@/lib/wallet/send-attempt";
import { VAULT_ABI } from "@/services/ethereum/abis";
import { KNOWN_VAULTS, USDC_DECIMALS } from "@/services/ethereum/config";
import {
  claimStatus,
  hasClaimEvent,
  withdrawalKeyId,
  type ClaimStatus,
  type WithdrawalKey,
} from "@/services/ethereum/claim-status";
import { executeEthereumClaim } from "@/services/ethereum/execute";
import { API_BASE_URL } from "@/services/endpoints";
import { trackSentTransfer } from "@/services/bridge/sent-transfer";
import { NETWORK } from "@/services/config";
import { UNCONFIGURED } from "@/services/bridge/routes";
import {
  readAll,
  savedRowsOf,
  useTransactionStore,
  type SavedRow,
} from "@/store/transaction-store";
import type { Transaction } from "@/services/api/transactions";
import { refreshAfterTransfer } from "@/utils/queries";

const REFRESH_MS = 120_000;
const CLAIM_CHAIN = EthereumSepolia.id;
// Both Sepolia vaults were deployed from this block on: no claim event is older.
const VAULTS_DEPLOYED_AT = 9_824_547n;

export interface ClaimableWithdrawal {
  key: WithdrawalKey;
  nonce: bigint;
  shares: bigint;
  receiver: Address;
  symbol: string;
  viaExplorerUrl?: string;
  timestamp: number;
}

// Backend names vault of each withdrawal, and Claim is sent only to one this build knows.
const CLAIM_VAULTS: string[] = Object.values(KNOWN_VAULTS).map((vault) => vault.toLowerCase());

/** USDC withdrawals in history list that carry everything Claim needs. Malformed rows and unknown vaults are left out. */
function withdrawalsOf(transactions: Transaction[]): ClaimableWithdrawal[] {
  return transactions.flatMap((transaction) => {
    const {
      withdrawalId,
      withdrawalShares,
      withdrawalRecipient,
      withdrawalL1Vault,
      withdrawalPayloadHash,
    } = transaction;
    if (
      transaction.type !== "withdraw" ||
      !withdrawalId ||
      !withdrawalShares ||
      !withdrawalRecipient ||
      !withdrawalL1Vault ||
      !withdrawalPayloadHash
    )
      return [];
    if (
      !isAddress(withdrawalL1Vault) ||
      !isAddress(withdrawalRecipient) ||
      !isHash(withdrawalPayloadHash) ||
      !/^\d+$/.test(withdrawalId) ||
      !/^[1-9]\d*$/.test(withdrawalShares)
    )
      return [];
    if (!CLAIM_VAULTS.includes(withdrawalL1Vault.toLowerCase())) return [];
    return [
      {
        key: {
          chainId: CLAIM_CHAIN,
          vault: getAddress(withdrawalL1Vault),
          payloadHash: withdrawalPayloadHash,
        },
        nonce: BigInt(withdrawalId),
        shares: BigInt(withdrawalShares),
        receiver: getAddress(withdrawalRecipient),
        symbol: transaction.symbol ?? "USDC",
        viaExplorerUrl: transaction.l2ExplorerUrl,
        timestamp: transaction.timestamp,
      },
    ];
  });
}

interface ReadinessRow {
  payload_hash: string;
  is_ready: boolean;
  error?: string | null;
}

/** Asks the backend which Withdrawals are ready for a Claim. Row with error, or no row at all, gives no answer for that withdrawal. */
async function fetchReadiness(
  withdrawals: ClaimableWithdrawal[],
  signal: AbortSignal,
): Promise<Record<string, "ready" | "not_ready">> {
  const response = await axios.post<{ success: boolean; data: ReadinessRow[] }>(
    `${API_BASE_URL}/eth/withdrawals/readiness`,
    {
      withdrawals: withdrawals.map(({ key, nonce }) => ({
        payload_hash: key.payloadHash.toLowerCase(),
        l1_vault: key.vault,
        nonce: nonce.toString(),
      })),
    },
    { params: { network: "sepolia" }, signal },
  );
  if (!response.data?.success || !Array.isArray(response.data.data))
    throw new Error("The readiness service gave no usable answer");
  const answers = new Map(
    response.data.data
      .filter(
        (row) =>
          row &&
          !row.error &&
          typeof row.payload_hash === "string" &&
          typeof row.is_ready === "boolean",
      )
      .map((row) => [row.payload_hash.toLowerCase(), row.is_ready] as const),
  );
  return Object.fromEntries(
    withdrawals.flatMap(({ key }) => {
      const ready = answers.get(key.payloadHash.toLowerCase());
      return ready === undefined
        ? []
        : [[withdrawalKeyId(key), ready ? "ready" : "not_ready"] as const];
    }),
  );
}

/**
 * USDC withdrawals of history list with status of each.
 * Claimed comes from vault, readiness from backend, and failed read of either shows as unknown, never as older answer.
 */
export function useClaimStatuses(transactions: Transaction[], dialogOpen: boolean) {
  const withdrawals = useMemo(() => withdrawalsOf(transactions), [transactions]);
  const ids = withdrawals.map(({ key }) => withdrawalKeyId(key));

  const vault = useReadContracts({
    contracts: withdrawals.map(({ key }) => ({
      chainId: CLAIM_CHAIN,
      address: key.vault,
      abi: VAULT_ABI,
      functionName: "withdrawalInfo" as const,
      args: [key.payloadHash] as const,
    })),
    // No retry: while retry runs, older answer would be shown as current.
    query: { refetchInterval: REFRESH_MS, enabled: withdrawals.length > 0, retry: false },
  });
  const readiness = useQuery({
    queryKey: ["claim-readiness", ids],
    queryFn:
      withdrawals.length > 0 ? ({ signal }) => fetchReadiness(withdrawals, signal) : skipToken,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
  const claiming = useMutationState({
    filters: { mutationKey: ["claim"], status: "pending" },
    select: (mutation) => mutation.options.mutationKey?.[1],
  });
  const claimRows = useClaimRows();
  const loaded = useTransactionStore((state) => state.loaded);
  const config = useConfig();
  const provenBySavedClaim = new Set(claimRows.filter((row) => row.claimed).map(claimKeyId));
  // The Vault flag can reach the node before its log. Only a matching event stays fresh.
  const events = useQueries({
    queries: withdrawals.map(({ key, receiver, shares }, index) => {
      const info = vault.data?.[index];
      const search =
        dialogOpen &&
        info?.status === "success" &&
        info.result[0] &&
        !provenBySavedClaim.has(ids[index]);
      return {
        queryKey: ["claim-event", ids[index]],
        queryFn: search
          ? () =>
              getContractEvents(config, {
                chainId: CLAIM_CHAIN,
                address: key.vault,
                abi: VAULT_ABI,
                eventName: "WithdrawalClaimed",
                args: { messageHash: key.payloadHash, receiver },
                fromBlock: VAULTS_DEPLOYED_AT,
                strict: true,
              }).then((logs) => hasClaimEvent(logs, { key, receiver, shares }))
          : skipToken,
        staleTime: (query: { state: { data?: boolean } }) =>
          query.state.data ? Number.POSITIVE_INFINITY : REFRESH_MS,
        retry: false,
        refetchOnWindowFocus: false,
      };
    }),
  });

  const proven = new Set([
    ...provenBySavedClaim,
    ...ids.filter((_, index) => events[index]?.data === true),
  ]);
  const statuses = new Map<string, ClaimStatus>(
    ids.map((id, index) => {
      const info = vault.isError ? undefined : vault.data?.[index];
      const saved = claimRows.filter((row) => claimKeyId(row) === id);
      // Before saved claims are read, a Claim on its way may be missing: nothing is offered yet.
      if (!loaded) return [id, "unknown"];
      return [
        id,
        claimStatus({
          claimProven: proven.has(id),
          claimedInVault: info?.status === "success" ? info.result[0] : undefined,
          claiming: claiming.includes(id) || saved.length > 0,
          readiness: readiness.isError ? undefined : readiness.data?.[id],
        }),
      ];
    }),
  );

  return {
    withdrawals,
    statusOf: (withdrawal: ClaimableWithdrawal): ClaimStatus =>
      statuses.get(withdrawalKeyId(withdrawal.key)) ?? "unknown",
    /** Whether app saw vault's claim event itself. Without it, "claimed" is what vault's record says. */
    isClaimProven: (withdrawal: ClaimableWithdrawal): boolean =>
      proven.has(withdrawalKeyId(withdrawal.key)),
    isChecking: vault.isFetching || readiness.isFetching,
  };
}

type ClaimRow = Extract<SavedRow, { type: "claim" }>;
const claimKeyId = (row: ClaimRow) =>
  withdrawalKeyId({
    chainId: row.chainId,
    vault: getAddress(row.claim.vault),
    payloadHash: row.claim.payloadHash as `0x${string}`,
  });

/** Saved Claims of every account: Claim is open to anyone, so one on its way locks its Withdrawal whoever sent it. */
function useClaimRows(): ClaimRow[] {
  const saved = useTransactionStore((state) => state.saved);
  return useMemo(() => saved.filter((row): row is ClaimRow => row.type === "claim"), [saved]);
}

/**
 * Claim for one Withdrawal, saved as history row once its hash is known, and kept in mutation cache under Withdrawal key while it runs.
 * Status list reads both: claiming while either exists, claimed once vault's event is in receipt.
 */
export function useClaim(withdrawal: ClaimableWithdrawal) {
  const config = useConfig();
  const queryClient = useQueryClient();
  const connection = useConnection();
  const mutationKey = ["claim", withdrawalKeyId(withdrawal.key)];
  const mutation = useMutation({
    mutationKey,
    mutationFn: async (reviewed: ReviewedWallet) => {
      if (!NETWORK.ethereum) throw new Error(UNCONFIGURED);
      const { key, shares, receiver, symbol } = withdrawal;
      const rows = savedRowsOf(CLAIM_CHAIN, (hash) => ({
        type: "claim",
        chainId: CLAIM_CHAIN,
        hash,
        from: reviewed.address,
        amount: formatUnits(shares, USDC_DECIMALS),
        symbol,
        claim: {
          vault: key.vault,
          payloadHash: key.payloadHash,
          receiver,
          shares: shares.toString(),
        },
      }));
      const { update } = useTransactionStore.getState();
      const { txHash } = await trackSentTransfer(
        NETWORK.ethereum,
        rows,
        async (onSent, onDispatch) => {
          const attempt = await createSendAttempt({
            config,
            chainId: CLAIM_CHAIN,
            signal: new AbortController().signal,
            reviewed,
          });
          try {
            const receipt = await executeEthereumClaim(
              {
                config,
                attempt,
                chainId: CLAIM_CHAIN,
                report: () => undefined,
                onSent,
                onDispatch,
                onTransaction: rows.learn,
              },
              withdrawal,
            );
            return { txHash: receipt.transactionHash };
          } finally {
            attempt.release();
          }
        },
      );
      // After move: row is under hash Claim confirmed under.
      update(CLAIM_CHAIN, txHash, { claimed: true });
    },
    retry: false,
    networkMode: "always",
    onSettled: () => void refreshAfterTransfer(queryClient),
  });
  return {
    ...mutation,
    /** Starts Claim unless one for this Withdrawal is already on its way, from this row or another. */
    claim: () => {
      const { loaded, saved } = useTransactionStore.getState();
      // Storage too: another tab may have saved its Claim since this tab last read.
      const onItsWay = [...saved, ...readAll()].some(
        (row) => row.type === "claim" && claimKeyId(row) === mutationKey[1],
      );
      if (
        !connection.address ||
        !connection.connector ||
        !loaded ||
        onItsWay ||
        queryClient.isMutating({ mutationKey, exact: true }) > 0
      )
        return;
      mutation.mutate({ address: connection.address, connectorUid: connection.connector.uid });
    },
  };
}
