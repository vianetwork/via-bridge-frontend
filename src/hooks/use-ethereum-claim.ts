// src/hooks/use-ethereum-claim.ts
import { useCallback, useMemo } from "react";
import { useChainId, useSwitchChain } from "wagmi";
import type { Connector } from "@wagmi/core";
import { getAddChainParams } from "@/lib/wagmi/chains";
import { GetCurrentRoute } from "@/services/bridge/routes";
import { executeEthereumClaim, readinessAfterFailedClaim } from "@/services/ethereum/claim";
import type { ClaimStatus } from "@/services/ethereum/claim-status";
import { useWithdrawalReadinessStore } from "@/store/withdrawal-readiness-store";
import { getWalletClient } from "@wagmi/core";
import { freezeConnection } from "@/lib/wagmi/connection";
import { wagmiConfig } from "@/lib/wagmi/config";
import { clientToSigner } from "@/lib/wagmi/client-to-signer";

export interface ClaimableWithdrawal {
  // claimKey(destination chain, vault, payload hash)
  key: string;
  nonce: string;
  shares: string;
  l1VaultAddress: string;
  l1ReceiverAddress: string;
  payloadHash: string;
  viaWithdrawalTxHash: string;
  viaExplorerUrl: string;
  timestamp: number;
  symbol: string;
  status: ClaimStatus;
}

export function useEthereumClaim() {
  const { markAsClaimed, acquireClaim, releaseClaim, setReadiness } = useWithdrawalReadinessStore();

  // Claim happens on Ethereum L1 (withdraw destination)
  const route = useMemo(() => GetCurrentRoute("withdraw", "ethereum"), []);
  const ethereumNetwork = route.toNetwork;
  const ethereumChainId = ethereumNetwork.chainId!;

  const currentChainId = useChainId();
  const { mutateAsync: switchChainAsync } = useSwitchChain();
  const addEthereumChainParameter = useMemo(() => getAddChainParams(ethereumChainId), [ethereumChainId]);

  const ensureOnEthereumNetwork = useCallback(async (connector?: Connector) => {
    if (currentChainId === ethereumChainId) return;
    await switchChainAsync({
      connector,
      chainId: ethereumChainId,
      ...(addEthereumChainParameter ? { addEthereumChainParameter } : {}),
    });
  }, [addEthereumChainParameter, currentChainId, ethereumChainId, switchChainAsync]);

  const claim = useCallback(async (withdrawal: ClaimableWithdrawal) => {
    // Before any await: second call in same tick must not reach wallet.
    if (!acquireClaim(withdrawal.key)) throw new Error("A claim for this withdrawal is already in progress.");
    try {
      // Only chain switch may happen in between: signer keeps connector and account seen before it.
      const { address, connector, assertUnchanged } = freezeConnection(wagmiConfig);
      await ensureOnEthereumNetwork(connector);
      const walletClient = await getWalletClient(wagmiConfig, { chainId: ethereumChainId, connector, account: address });
      if (!walletClient) throw new Error("Wallet not ready. Connect your wallet first.");

      const result = await executeEthereumClaim({
        network: ethereumNetwork,
        l1VaultAddress: withdrawal.l1VaultAddress,
        nonce: withdrawal.nonce,
        shares: withdrawal.shares,
        l1Receiver: withdrawal.l1ReceiverAddress,
        payloadHash: withdrawal.payloadHash,
        signer: clientToSigner(walletClient),
        assertConnection: assertUnchanged,
      });

      if (result.claimed) markAsClaimed(withdrawal.key);
      else setReadiness(withdrawal.key, { kind: "UNKNOWN" });
      return result;
    } catch (error) {
      const fact = readinessAfterFailedClaim(error);
      if (fact) setReadiness(withdrawal.key, fact);
      throw error;
    } finally {
      releaseClaim(withdrawal.key);
    }
  }, [acquireClaim, ensureOnEthereumNetwork, ethereumChainId, ethereumNetwork, markAsClaimed, releaseClaim, setReadiness]);

  return { claim, ensureOnEthereumNetwork, ethereumChainId };
}
