"use client";

import { formatUnits } from "viem";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, Loader2 } from "lucide-react";
import { useConnection } from "wagmi";
import { useSwitchNetwork } from "@/hooks/use-switch-network";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClaim, type ClaimableWithdrawal, type useClaimStatuses } from "@/hooks/use-claim";
import { EthereumSepolia } from "@/lib/networks";
import { USDC_DECIMALS } from "@/services/ethereum/config";
import type { ClaimStatus } from "@/services/ethereum/claim-status";
import { maskAddress } from "@/utils/mask-address";
import { errorMessage, isCancelled } from "@/utils/errors";

interface ClaimSectionProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  claims: ReturnType<typeof useClaimStatuses>;
  /** History could not be read: empty list would claim there is nothing to claim. */
  isUnavailable: boolean;
}

export const UNAVAILABLE =
  "Withdrawals could not be loaded, so Claim is not available right now. Trying again.";

const WAITING_TEXT: Partial<Record<ClaimStatus, string>> = {
  not_ready: "Waiting for the bridge",
  unknown: "Status unavailable, checking again",
};

/** Only the Vault’s event proves a Claim. Its flag alone prevents a second Claim. */
const claimedText = (proven: boolean) => (proven ? "Claimed" : "Vault reports claimed");

/** USDC Withdrawals with their status and available Claims. */
export function ClaimSection({ isOpen, onOpenChange, claims, isUnavailable }: ClaimSectionProps) {
  const { address, chainId } = useConnection();
  const { mutate: switchChain, isPending: isSwitching } = useSwitchNetwork();
  // Claimed rows stay listed, after open ones: vault's record hides Claim button, not withdrawal.
  const isClaimed = (withdrawal: ClaimableWithdrawal) => claims.statusOf(withdrawal) === "claimed";
  const open = [
    ...claims.withdrawals.filter((withdrawal) => !isClaimed(withdrawal)),
    ...claims.withdrawals.filter(isClaimed),
  ];
  const canClaim = address !== undefined && chainId === EthereumSepolia.id;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-1 sm:max-w-[600px] max-h-[80dvh] overflow-y-auto max-sm:p-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            Withdrawals
            {claims.isChecking && (
              <Loader2
                className="h-4 w-4 animate-spin text-muted-foreground"
                aria-label="Checking"
              />
            )}
          </DialogTitle>
          <DialogDescription>
            Claim on {EthereumSepolia.name}. The Vault converts your shares to USDC. The amount can
            round down to zero.
          </DialogDescription>
        </DialogHeader>

        {!canClaim && (
          <div className="flex flex-wrap items-center gap-3 p-4 bg-amber-50 border border-amber-200 rounded-lg">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
            <p className="flex-1 text-sm text-amber-900">
              Connect to {EthereumSepolia.name} to claim.
            </p>
            {address !== undefined && (
              <Button
                variant="outline"
                size="sm"
                disabled={isSwitching}
                onClick={() => switchChain({ chainId: EthereumSepolia.id })}
              >
                {isSwitching ? "Switching..." : `Switch to ${EthereumSepolia.name}`}
              </Button>
            )}
          </div>
        )}

        {open.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {isUnavailable
              ? UNAVAILABLE
              : "No withdrawals yet. After you withdraw, it appears here."}
          </p>
        ) : (
          <div className="space-y-3 mt-4">
            {open.map((withdrawal) => (
              <WithdrawalRow
                key={`${withdrawal.key.vault}:${withdrawal.key.payloadHash}`}
                withdrawal={withdrawal}
                status={claims.statusOf(withdrawal)}
                claimProven={claims.isClaimProven(withdrawal)}
                canClaim={canClaim}
              />
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function WithdrawalRow({
  withdrawal,
  status,
  claimProven,
  canClaim,
}: {
  withdrawal: ClaimableWithdrawal;
  status: ClaimStatus;
  claimProven: boolean;
  canClaim: boolean;
}) {
  const { claim, error } = useClaim(withdrawal);
  const failure = error && !isCancelled(error) ? errorMessage(error) : null;

  return (
    <div className="p-4 border rounded-lg bg-muted/50">
      <div role="group" className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-base">
              {formatUnits(withdrawal.shares, USDC_DECIMALS)} {withdrawal.symbol} shares
            </span>
            {status === "claimable" && (
              <Badge variant="outline" className="text-xs">
                Ready to Claim
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {withdrawal.viaExplorerUrl && (
              <a
                href={withdrawal.viaExplorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 hover:text-primary transition-colors"
              >
                View L2 Transaction <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <span>{new Date(withdrawal.timestamp).toLocaleDateString()}</span>
            <span>to {maskAddress(withdrawal.receiver)}</span>
          </div>
        </div>
        {status === "claimable" || status === "claiming" ? (
          <Button onClick={claim} disabled={status === "claiming" || !canClaim} size="sm">
            {status === "claiming" ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Claiming...
              </>
            ) : (
              <>
                <CheckCircle2 className="mr-2 h-4 w-4" />
                Claim
              </>
            )}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">
            {status === "claimed" ? claimedText(claimProven) : WAITING_TEXT[status]}
          </span>
        )}
      </div>
      {failure && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {failure}
        </p>
      )}
    </div>
  );
}
