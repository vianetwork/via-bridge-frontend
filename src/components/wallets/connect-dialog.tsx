"use client";

import Image from "next/image";
import { ExternalLink } from "lucide-react";
import { create } from "zustand";
import { isProviderInstalled } from "sats-connect";
import { XVERSE } from "@/services/bitcoin/xverse";
import { useConnect, useConnectors } from "wagmi";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";
import { walletConnectConnector } from "@/lib/wagmi/config";
import { errorMessage, isCancelled } from "@/utils/errors";

export const useConnectDialog = create<{
  open: boolean;
  trigger?: Element | null;
  setOpen: (open: boolean, trigger?: HTMLElement | null) => void;
}>((set) => ({
  open: false,
  setOpen: (open, trigger) =>
    set(open ? { open, trigger: trigger ?? document.activeElement } : { open }),
}));

export function connectXverse(connect: () => void, menu?: HTMLElement | null) {
  if (isProviderInstalled(XVERSE)) connect();
  else useConnectDialog.getState().setOpen(true, menu);
}

const ROW =
  "flex w-full items-center gap-4 rounded-lg border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50 disabled:opacity-60";

/** Lists wallets wagmi found in browser, WalletConnect, and Xverse for Bitcoin. Mounted once, in provider. */
export function ConnectDialog() {
  const { open, trigger, setOpen } = useConnectDialog();
  // WalletConnect has separate row below. Configured at startup after earlier use, its connector is reused there.
  const all = useConnectors();
  const connectors = all.filter((connector) => connector.type !== "walletConnect");
  const walletConnect = all.find((connector) => connector.type === "walletConnect");
  const { mutate: connect, isPending, error, reset } = useConnect();
  const bitcoin = useBitcoinWallet();
  const installed = open && isProviderInstalled(XVERSE);
  const connected = { onSuccess: () => setOpen(false) };

  const failure = error && !isCancelled(error) ? error : null;
  const onOpenChange = (next: boolean) => {
    if (!next) reset();
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-6 max-h-[80dvh] overflow-y-auto sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (trigger instanceof HTMLElement) trigger.focus();
          useConnectDialog.setState({ trigger: null });
        }}
      >
        <DialogHeader>
          <DialogTitle>Connect wallet</DialogTitle>
          <DialogDescription>
            Choose a wallet for Via and Ethereum, or Xverse for Bitcoin.
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-slate-600">VIA AND ETHEREUM</h3>
          {connectors.map((connector) => (
            <button
              key={connector.uid}
              type="button"
              className={ROW}
              disabled={isPending}
              onClick={() => connect({ connector }, connected)}
            >
              {connector.icon && (
                <Image
                  src={connector.icon}
                  alt=""
                  width={32}
                  height={32}
                  unoptimized
                  className="h-8 w-8 rounded-md"
                />
              )}
              <span className="font-semibold text-slate-900">{connector.name}</span>
            </button>
          ))}
          <button
            type="button"
            className={ROW}
            disabled={isPending}
            onClick={() =>
              connect({ connector: walletConnect ?? walletConnectConnector() }, connected)
            }
          >
            <Image
              src="/logos/wallets/walletconnect.svg"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 rounded-md"
            />
            <span>
              <span className="block font-semibold text-slate-900">WalletConnect</span>
              <span className="block text-sm text-slate-600">Scan with a mobile wallet</span>
            </span>
          </button>
          {connectors.every((connector) => connector.type !== "injected") && (
            <p className="text-xs text-slate-600">
              No browser wallet found.{" "}
              <a
                href="https://ethereum.org/en/wallets/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 hover:underline"
              >
                Find one <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-slate-600">BITCOIN</h3>
          {bitcoin.account && <p className="text-sm text-slate-700">Xverse is connected.</p>}
          {!bitcoin.account && !installed && (
            <a
              className={ROW}
              href="https://www.xverse.app/download"
              target="_blank"
              rel="noopener noreferrer"
            >
              Install Xverse <ExternalLink className="size-4" />
            </a>
          )}
          {!bitcoin.account && (
            <button
              type="button"
              className={ROW}
              disabled={bitcoin.connect.isPending}
              onClick={() => bitcoin.connect.mutate(undefined, connected)}
            >
              <span className="font-semibold text-slate-900">
                {installed ? "Xverse" : "Check for Xverse"}
              </span>
            </button>
          )}
        </section>

        {failure && (
          <p role="alert" className="text-sm text-red-600">
            {errorMessage(failure)}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
