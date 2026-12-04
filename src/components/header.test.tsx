/**
 * @vitest-environment jsdom
 */
import { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Header from "./header";

const wallet = {
  isXverseConnected: false,
  isMetamaskConnected: false,
  bitcoinAddress: null,
  viaAddress: null,
  isCorrectBitcoinNetwork: false,
  isCorrectViaNetwork: false,
  isCorrectL1Network: false,
  connectXverse: vi.fn(),
  disconnectXverse: vi.fn(),
  disconnectMetamask: vi.fn(),
  switchNetwork: vi.fn(),
};
// Counts mounted owners: each one attaches wallet listeners.
let walletOwners = 0;
vi.mock("@/hooks/use-wallet-state", () => ({
  useWalletState: () => {
    useEffect(() => {
      walletOwners++;
      return () => {
        walletOwners--;
      };
    }, []);
    return wallet;
  },
}));
vi.mock("@/components/wallets/evm-wallet-selector-overlay", () => ({
  EvmWalletSelectorOverlay: () => <div role="dialog" aria-label="EVM wallets" />,
}));

// jsdom loads no Tailwind and evaluates no media queries.
// These rules mirror Tailwind's hidden, md:flex and md:hidden on each side of md.
const MOBILE_CSS = ".hidden { display: none; }";
const DESKTOP_CSS = `${MOBILE_CSS} .md\\:flex { display: flex; } .md\\:hidden { display: none; }`;

function renderAt(css: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  return render(<Header />);
}

// jsdom has no matchMedia. This stub lets tests cross md breakpoint.
let crossBreakpoint: (matches: boolean) => void;
beforeEach(() => {
  const query = new EventTarget() as MediaQueryList & { matches: boolean };
  query.matches = false;
  crossBreakpoint = (matches) => {
    query.matches = matches;
    query.dispatchEvent(new Event("change"));
  };
  vi.stubGlobal("matchMedia", () => query);
});

afterEach(() => {
  document.head.querySelectorAll("style").forEach((s) => s.remove());
  vi.unstubAllGlobals();
  wallet.isMetamaskConnected = false;
});

describe("Header layouts", () => {
  it("desktop shows one accessible control per wallet, one owner, and one selector dialog", async () => {
    const user = userEvent.setup();
    renderAt(DESKTOP_CSS);

    expect(walletOwners).toBe(1);
    expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Connect Xverse" })).toHaveLength(1);
    const connectEvm = screen.getAllByRole("button", { name: "Connect EVM Wallet" });
    expect(connectEvm).toHaveLength(1);

    await user.click(connectEvm[0]);
    expect(screen.getAllByRole("dialog", { name: "EVM wallets" })).toHaveLength(1);
  });

  it("mobile hides the desktop row and opens the one selector from the menu", async () => {
    const user = userEvent.setup();
    renderAt(MOBILE_CSS);

    expect(walletOwners).toBe(1);
    expect(screen.queryByRole("button", { name: "Connect Xverse" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Connect EVM Wallet" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Connect EVM Wallet" }));

    // Header owns selector: closing menu keeps it mounted.
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getAllByRole("dialog", { name: "EVM wallets" })).toHaveLength(1);
  });

  it("closes the open mobile menu when the viewport reaches the desktop breakpoint", async () => {
    const user = userEvent.setup();
    renderAt(MOBILE_CSS);

    await user.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("menu")).toBeTruthy();

    act(() => crossBreakpoint(true));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes the open Bridge menu when the viewport drops below the desktop breakpoint", async () => {
    const user = userEvent.setup();
    crossBreakpoint(true);
    renderAt(DESKTOP_CSS);

    await user.click(screen.getByRole("button", { name: "Bridge" }));
    expect(screen.getByRole("menu")).toBeTruthy();

    act(() => crossBreakpoint(false));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps the selector closed after a wallet connects and then disconnects", async () => {
    const user = userEvent.setup();
    const { rerender } = renderAt(DESKTOP_CSS);

    await user.click(screen.getByRole("button", { name: "Connect EVM Wallet" }));
    expect(screen.getByRole("dialog", { name: "EVM wallets" })).toBeTruthy();

    wallet.isMetamaskConnected = true;
    rerender(<Header />);
    expect(screen.queryByRole("dialog", { name: "EVM wallets" })).toBeNull();

    wallet.isMetamaskConnected = false;
    rerender(<Header />);
    expect(screen.queryByRole("dialog", { name: "EVM wallets" })).toBeNull();
    expect(screen.getByRole("button", { name: "Connect EVM Wallet" })).toBeTruthy();
  });
});
