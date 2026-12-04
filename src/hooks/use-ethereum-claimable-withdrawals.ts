"use client";

import { useEffect, useMemo, useState } from "react";

import type { ClaimableWithdrawal } from "@/hooks/use-ethereum-claim";
import { useWalletState } from "@/hooks/use-wallet-state";
import { useWalletStore, type Transaction } from "@/store/wallet-store";
import { claimStatusOf, useWithdrawalReadinessStore } from "@/store/withdrawal-readiness-store";
import { TOKENS } from "@/services/bridge/tokens";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { claimKey } from "@/services/ethereum/claim-status";

// Extends ClaimableWithdrawal with display-only fields that the UI needs,
// but the execution layer (useEthereumClaim.claim()) does not.
// Structurally compatible: claim() accepts ClaimableWithdrawalDisplay
// because it contains all claimableWithdrawal fields.
export type ClaimableWithdrawalDisplay = ClaimableWithdrawal & { decimals: number };

type ClaimRow = Transaction &
  Required<Pick<Transaction, "withdrawalId" | "withdrawalShares" | "withdrawalPayloadHash" | "withdrawalL1Vault">>;

function isClaimRow(tx: Transaction): tx is ClaimRow {
  return tx.type === "withdraw" && !!tx.withdrawalId && !!tx.withdrawalShares && !!tx.withdrawalPayloadHash && !!tx.withdrawalL1Vault;
}

export interface UseEthereumClaimableWithdrawalsResult {
  pendingWithdrawals: ClaimableWithdrawalDisplay[];
  readyWithdrawals: ClaimableWithdrawalDisplay[];
  readyCount: number;
  isChecking: boolean;
}

export function useEthereumClaimableWithdrawals(): UseEthereumClaimableWithdrawalsResult {
  // Avoids triggering startPeriodicCheck during SSR/hydration when the store might not be populated yet
  const [ isMounted, setIsMounted ] = useState(false);
  const { viaAddress } = useWalletState();
  const { ethTransactions } = useWalletStore();
  const { readinessMap, claimedKeys, claimingKeys, startPeriodicCheck, stopPeriodicCheck, isChecking } =
    useWithdrawalReadinessStore();
  const chainId = useMemo(() => GetCurrentRoute("withdraw", "ethereum").toNetwork.chainId!, []);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Claimed rows leave list: they are neither ready nor pending.
  const pendingWithdrawals: ClaimableWithdrawalDisplay[] = useMemo(() => {
    return ethTransactions
      .filter(isClaimRow)
      .flatMap((tx) => {
        let key: string;
        try {
          key = claimKey(chainId, tx.withdrawalL1Vault, tx.withdrawalPayloadHash);
        } catch {
          return [];
        }
        const status = claimStatusOf({ readinessMap, claimedKeys, claimingKeys }, key);
        const l1ReceiverAddress = tx.withdrawalRecipient || viaAddress;
        if (status === "claimed" || !l1ReceiverAddress) return [];
        const symbol = tx.symbol || "USDC";
        return [{
          key,
          nonce: tx.withdrawalId,
          shares: tx.withdrawalShares,
          decimals: TOKENS[symbol]?.decimals ?? 6,
          l1VaultAddress: tx.withdrawalL1Vault,
          l1ReceiverAddress,
          payloadHash: tx.withdrawalPayloadHash,
          viaWithdrawalTxHash: tx.txHash,
          viaExplorerUrl: tx.l2ExplorerUrl || "",
          timestamp: tx.timestamp,
          symbol,
          status,
        }];
      });
  }, [chainId, claimedKeys, claimingKeys, ethTransactions, readinessMap, viaAddress]);

  // Row stays listed during its claim: button shows progress.
  const readyWithdrawals = useMemo(
    () => pendingWithdrawals.filter((w) => w.status === "claimable" || w.status === "claiming"),
    [pendingWithdrawals],
  );

  // Set up periodic readiness checking (every 2 minutes)
  useEffect(() => {
    if (!isMounted) return;

    const withdrawalsToCheck = ethTransactions.filter(isClaimRow).map((tx) => ({
      chainId,
      payloadHash: tx.withdrawalPayloadHash,
      l1Vault: tx.withdrawalL1Vault,
      nonce: tx.withdrawalId,
    }));

    if (withdrawalsToCheck.length === 0) {
      stopPeriodicCheck();
      return;
    }

    startPeriodicCheck(withdrawalsToCheck, 120000); // 2 minutes
    return () => stopPeriodicCheck();
    }, [chainId, ethTransactions, isMounted, startPeriodicCheck, stopPeriodicCheck]);

  return {
    pendingWithdrawals,
    readyWithdrawals,
    readyCount: readyWithdrawals.length,
    isChecking,
  };
}