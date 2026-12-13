"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, ChevronDown, Droplet, LogOut, Menu } from "lucide-react";
import { useConfig, useConnection, useDisconnect } from "wagmi";
import { useSwitchNetwork } from "@/hooks/use-switch-network";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { connectXverse, useConnectDialog } from "@/components/wallets/connect-dialog";
import { useBitcoinWallet } from "@/hooks/use-bitcoin-wallet";
import { env } from "@/lib/env";
import { EthereumSepolia, ViaTestnet } from "@/lib/networks";
import { maskAddress } from "@/utils/mask-address";

const EVM_LABELS: Record<number, string> = { [ViaTestnet.id]: "VIA", [EthereumSepolia.id]: "SEP" };

const Dot = ({ ok }: { ok: boolean }) => (
  <span className={`h-2 w-2 rounded-full ${ok ? "bg-green-500" : "bg-amber-500"}`} />
);

export default function Header() {
  const enableFaucet = env().NEXT_PUBLIC_ENABLE_FAUCET;
  const openConnect = useConnectDialog((state) => state.setOpen);
  const evm = useConnection();
  const { mutate: disconnectEvm } = useDisconnect();
  const { mutate: switchChain } = useSwitchNetwork();
  const bitcoin = useBitcoinWallet();
  const [bridgeMenuOpen, setBridgeMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Each menu exists on one side of `md` breakpoint only: crossing it closes both.
  // Adapted from Radix website mobile menu: Tailwind `md` query, both menus close on any crossing, no check on mount.
  // https://github.com/radix-ui/website/blob/26c0217b0bf2d5eda6ed841496dcd7a346c7a4c2/components/MobileMenu.tsx#L41-L50
  useEffect(() => {
    const mediaQueryList = window.matchMedia("(min-width: 48rem)");
    const handleChange = () => {
      setBridgeMenuOpen(false);
      setMobileMenuOpen(false);
    };
    mediaQueryList.addEventListener("change", handleChange);
    return () => mediaQueryList.removeEventListener("change", handleChange);
  }, []);

  const evmLabel = (evm.chainId && EVM_LABELS[evm.chainId]) || "EVM";
  const evmOnKnownChain = useConfig().chains.some((chain) => chain.id === evm.chainId);
  const bitcoinText = bitcoin.account && `BTC: ${maskAddress(bitcoin.account.address)}`;
  const evmText = evm.address && `${evmLabel}: ${maskAddress(evm.address)}`;

  return (
    <header className="w-full border-b border-slate-200 bg-white px-1 py-3 md:px-6 md:py-4">
      <div className="container mx-auto max-md:px-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/" className="flex items-center gap-2">
            <Image
              src="/logos/via/via-logo-white.svg"
              alt="Via Bridge"
              width={28}
              height={28}
              priority
              className="md:h-8 md:w-8"
            />
            <span className="md:text-l text-lg font-bold">Via Bridge</span>
          </Link>
          <span className="rounded-md border border-orange-200 bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800 md:px-2 md:text-xs">
            Alpha Testnet
          </span>
        </div>

        <div className="flex items-center gap-2">
          <DropdownMenu open={bridgeMenuOpen} onOpenChange={setBridgeMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="hidden items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 md:flex"
              >
                Bridge
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem asChild>
                <Link href="/bitcoin-bridge">Bitcoin Bridge</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/ethereum-bridge">Ethereum Bridge</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {enableFaucet && (
            <Link
              href="/faucet"
              className="text hidden md:flex items-center gap-1 rounded-md border-2 border-blue-600 px-2 py-1 font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              <Droplet className="h-4 w-4 text-blue-400" />
              VIA Testnet Faucet
            </Link>
          )}

          {/* Both layouts are in the HTML and CSS shows one, so the first paint is right at any width. */}
          <div className="hidden items-center gap-2 md:flex">
            {bitcoinText ? (
              <Button
                variant="outline"
                size="sm"
                className="flex items-center gap-2"
                onClick={() => bitcoin.disconnect.mutate()}
              >
                <Dot ok={bitcoin.isCorrectNetwork} />
                <span>{bitcoinText}</span>
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={bitcoin.connect.isPending}
                onClick={() => connectXverse(bitcoin.connect.mutate)}
              >
                {bitcoin.connect.isPending ? "Connecting..." : "Connect Xverse"}
              </Button>
            )}
            {evmText ? (
              <Button
                variant="outline"
                size="sm"
                className="flex items-center gap-2"
                onClick={() => disconnectEvm()}
              >
                <Dot ok={evmOnKnownChain} />
                <span>{evmText}</span>
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => openConnect(true)}>
                Connect EVM Wallet
              </Button>
            )}
          </div>

          <div className="md:hidden">
            <DropdownMenu open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <DropdownMenuTrigger asChild>
                <Button ref={menuButton} variant="outline" size="sm" className="gap-1.5">
                  <Menu className="h-3.5 w-3.5" />
                  <span>Menu</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Navigation</DropdownMenuLabel>
                <DropdownMenuItem asChild>
                  <Link href="/bitcoin-bridge">Bitcoin Bridge</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/ethereum-bridge">Ethereum Bridge</Link>
                </DropdownMenuItem>
                {enableFaucet && (
                  <DropdownMenuItem asChild>
                    <Link href="/faucet">Faucet</Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />

                <DropdownMenuLabel>Bitcoin Wallet</DropdownMenuLabel>
                {bitcoinText ? (
                  <>
                    <DropdownMenuItem
                      onClick={() => bitcoin.disconnect.mutate()}
                      className="flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <Dot ok={bitcoin.isCorrectNetwork} />
                        {bitcoinText}
                      </span>
                      <LogOut className="h-3.5 w-3.5 text-slate-500" aria-label="Disconnect" />
                    </DropdownMenuItem>
                    {!bitcoin.isCorrectNetwork && (
                      <DropdownMenuItem
                        onClick={() => bitcoin.switchNetwork.mutate()}
                        className="text-amber-600"
                      >
                        <AlertCircle className="mr-2 h-4 w-4" />
                        Switch to correct Bitcoin network
                      </DropdownMenuItem>
                    )}
                  </>
                ) : (
                  <DropdownMenuItem
                    disabled={bitcoin.connect.isPending}
                    onClick={() => connectXverse(bitcoin.connect.mutate, menuButton.current)}
                  >
                    {bitcoin.connect.isPending ? "Connecting..." : "Connect Xverse"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />

                <DropdownMenuLabel>EVM Wallet</DropdownMenuLabel>
                {evmText ? (
                  <>
                    <DropdownMenuItem
                      onClick={() => disconnectEvm()}
                      className="flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <Dot ok={evmOnKnownChain} />
                        {evmText}
                      </span>
                      <LogOut className="h-3.5 w-3.5 text-slate-500" aria-label="Disconnect" />
                    </DropdownMenuItem>
                    {!evmOnKnownChain && (
                      <DropdownMenuItem
                        onClick={() => switchChain({ chainId: ViaTestnet.id })}
                        className="text-amber-600"
                      >
                        <AlertCircle className="mr-2 h-4 w-4" />
                        Switch to Via Network
                      </DropdownMenuItem>
                    )}
                  </>
                ) : (
                  <DropdownMenuItem onClick={() => openConnect(true, menuButton.current)}>
                    Connect EVM Wallet
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </header>
  );
}
