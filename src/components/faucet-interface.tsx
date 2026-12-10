"use client";

import { useRef, useState } from "react";
import {
  skipToken,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { CheckCircle, Droplets, Shield } from "lucide-react";
import { isAddress } from "viem";
import { useConnection } from "wagmi";
import AltchaWidget, { type AltchaWidgetRef } from "@/components/altcha-widget";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConnectDialog } from "@/components/wallets/connect-dialog";
import { useAltcha } from "@/hooks/use-altcha";
import { getTransactionHash, requestFaucetFunds } from "@/services/api/faucet";
import { NETWORK } from "@/services/config";
import { API_BASE_URL } from "@/services/endpoints";
import { transactionExplorerUrl } from "@/lib/networks";

const POLL_MS = 10_000;
// Six reads, ten seconds apart: about minute. Read that fails counts as one and does not end wait.
const MAX_READS = 6;
const ALTCHA_CHALLENGE_URL = `${API_BASE_URL}/faucet/altcha-challenge`;
const MUTATION_KEY = ["faucet"];

export default function FaucetInterface() {
  const { address: walletAddress } = useConnection();
  const openConnect = useConnectDialog((state) => state.setOpen);
  const queryClient = useQueryClient();
  const altchaRef = useRef<AltchaWidgetRef>(null);
  const { altchaState, handleVerify, handleError, resetAltcha } = useAltcha();
  const [typedAddress, setTypedAddress] = useState<string | null>(null);
  const address = typedAddress ?? walletAddress ?? "";

  const request = useMutation({
    mutationKey: MUTATION_KEY,
    mutationFn: ({ address, token }: { address: string; token: string }) =>
      requestFaucetFunds(address, token),
    // Captcha proof is good for one request.
    onSettled: () => {
      resetAltcha();
      altchaRef.current?.reset();
    },
  });

  const statusKey = ["faucet-status", request.variables?.address, request.submittedAt];
  const requested = request.isSuccess ? request.variables.address : undefined;
  const status = useQuery({
    queryKey: statusKey,
    queryFn: requested ? ({ signal }) => getTransactionHash(requested, signal) : skipToken,
    retry: false,
    refetchOnWindowFocus: false,
    // Result also arrives while tab is in background.
    refetchIntervalInBackground: true,
    refetchInterval: (query) =>
      query.state.data || query.state.dataUpdateCount + query.state.errorUpdateCount >= MAX_READS
        ? false
        : POLL_MS,
  });
  const reads = queryClient.getQueryState(statusKey);
  const gaveUp =
    requested !== undefined &&
    !status.data &&
    !status.isFetching &&
    (reads?.dataUpdateCount ?? 0) + (reads?.errorUpdateCount ?? 0) >= MAX_READS;

  // Result stays on screen, whatever field says now: it names address it was requested for.
  const txHash = requested ? status.data : undefined;
  // Request of earlier mount runs in shared cache: button shows it, as click is refused.
  const running = useIsMutating({ mutationKey: MUTATION_KEY, exact: true }) > 0;
  const isLoading = running || (requested !== undefined && !status.data && !gaveUp);
  const error =
    request.error?.message ??
    (gaveUp
      ? "Transaction not found after 1 minute. Please check your wallet for balance updates."
      : undefined);
  const isValid = isAddress(address);

  const handleRequestFunds = () => {
    // Cache, not render state: second click before next render, or request of earlier mount, counts too.
    if (
      !altchaState.token ||
      queryClient.isMutating({ mutationKey: MUTATION_KEY, exact: true }) > 0
    )
      return;
    request.mutate({ address, token: altchaState.token });
  };

  return (
    <div className="w-full max-w-md">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Droplets className="h-5 w-5 text-blue-500" />
            Request VIA Testnet BTC
          </CardTitle>
          <CardDescription>
            Enter your EVM wallet address to receive VIA Testnet BTC for development and testing.
          </CardDescription>
        </CardHeader>
        {walletAddress === undefined ? (
          <CardContent className="flex justify-center py-6">
            <Button variant="outline" size="sm" onClick={() => openConnect(true)}>
              Connect EVM Wallet
            </Button>
          </CardContent>
        ) : (
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="address">VIA Address</Label>
              <div className="flex gap-2">
                <Input
                  id="address"
                  placeholder="0x..."
                  value={address}
                  onChange={(e) => {
                    // Wallet's address counts as not typed: field then follows wallet to its next account.
                    setTypedAddress(
                      e.target.value.toLowerCase() === walletAddress.toLowerCase()
                        ? null
                        : e.target.value,
                    );
                  }}
                  className={address && !isValid ? "border-red-500" : ""}
                />
              </div>
              {address && !isValid && (
                <p className="text-sm text-red-500">Please enter a valid VIA address (0x...)</p>
              )}
            </div>

            {txHash && (
              <Alert>
                <CheckCircle className="h-4 w-4 shrink-0" />
                <AlertDescription className="flex-1">
                  <div className="space-y-2">
                    <p className="break-all">
                      Funds are sent to {requested} with{" "}
                      <a
                        href={transactionExplorerUrl(NETWORK.via, txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:text-blue-800 underline"
                      >
                        transaction
                      </a>
                      !
                    </p>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {error && (
              <Alert className="border-red-200 bg-red-50">
                <AlertDescription className="text-red-800">
                  <div className="space-y-2">
                    <p className="font-medium break-all">
                      Request for {request.variables?.address} failed
                    </p>
                    <p className="text-sm">{error}</p>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Shield className="h-4 w-4" />
                Security Verification
              </Label>
              <div className="flex items-center justify-center">
                <AltchaWidget
                  ref={altchaRef}
                  challengeUrl={ALTCHA_CHALLENGE_URL}
                  onVerify={handleVerify}
                  onError={handleError}
                  debug={false}
                  test={false}
                />
              </div>
            </div>

            <Button
              onClick={handleRequestFunds}
              disabled={isLoading || !isValid || !altchaState.isVerified}
              className="w-full"
            >
              {isLoading ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Requesting Funds...
                </>
              ) : (
                <>Request VIA Testnet BTC</>
              )}
            </Button>

            <div className="text-xs text-slate-500 space-y-1">
              <p>• Funds are distributed on VIA testnet</p>
              <p>• Use responsibly for testing purposes only</p>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
