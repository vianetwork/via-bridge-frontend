/**
 * @vitest-environment jsdom
 */
import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AddressFieldWithWallet from "./address-field-with-wallet";

const A = "0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa";
const B = "0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB";

const wallet = {
  isMetamaskConnected: true,
  isL1Connected: false,
  isCorrectViaNetwork: true,
  isCorrectL1Network: false,
  viaAddress: A as string | null,
  l1Address: null as string | null,
};
vi.mock("@/store/wallet-store", () => ({ useWalletStore: () => wallet }));
vi.mock("@/components/wallets/evm-wallet-selector-overlay", () => ({ EvmWalletSelectorOverlay: () => <div role="dialog" aria-label="EVM wallets" /> }));

let submitted = "";
function Harness() {
  const [value, setValue] = useState("");
  const record = (next: string) => {
    submitted = next;
    setValue(next);
  };
  return <AddressFieldWithWallet mode="via" value={value} onChange={record} />;
}

afterEach(() => {
  submitted = "";
  wallet.isMetamaskConnected = true;
  wallet.isCorrectViaNetwork = true;
  wallet.viaAddress = A;
});

describe("AddressFieldWithWallet recipient", () => {
  it("follows an account switch: the submitted address is the one the card shows", () => {
    const { rerender } = render(<Harness />);
    expect(submitted).toBe(A);

    wallet.viaAddress = B;
    act(() => rerender(<Harness />));
    expect(submitted).toBe(B);
  });

  it("clears the recipient when the wallet disconnects outside manual entry", () => {
    const { rerender } = render(<Harness />);
    wallet.isMetamaskConnected = false;
    wallet.viaAddress = null;
    act(() => rerender(<Harness />));
    expect(submitted).toBe("");
  });

  it("Use Different opens an empty, focused, labelled field and keeps the typed address", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Use Different" }));

    const field = screen.getByRole("textbox", { name: "Recipient Via Address" });
    expect(field).toHaveProperty("value", "");
    expect(field.getAttribute("placeholder")).toBe("0x...");
    expect(document.activeElement).toBe(field);
    expect(submitted).toBe("");

    await user.type(field, B);
    wallet.viaAddress = "0xcCcCCcCCcCcCcCcCCCcccCCCCCcCCcCcCcCcCcCc";
    act(() => rerender(<Harness />));
    expect(submitted).toBe(B);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });

  it("opens the EVM wallet selector from an Ethereum recipient field", async () => {
    const user = userEvent.setup();
    wallet.isMetamaskConnected = false;
    wallet.viaAddress = null;
    render(<AddressFieldWithWallet mode="ethereum" value="" onChange={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Connect Wallet" }));
    expect(screen.getByRole("dialog", { name: "EVM wallets" })).toBeTruthy();
  });

  it("a second Enter Manually Instead click keeps the draft", async () => {
    const user = userEvent.setup();
    wallet.isMetamaskConnected = false;
    wallet.viaAddress = null;
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Enter Manually Instead" }));
    await user.type(screen.getByRole("textbox"), B);
    await user.click(screen.getByRole("button", { name: "Enter Manually Instead" }));
    expect(submitted).toBe(B);
  });

  it("offers Use Wallet only for a wallet on the right network", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Use Different" }));
    expect(screen.getByRole("button", { name: "Use Wallet" })).toBeTruthy();

    wallet.isCorrectViaNetwork = false;
    await user.type(screen.getByRole("textbox"), B);
    expect(screen.queryByRole("button", { name: "Use Wallet" })).toBeNull();
    expect(submitted).toBe(B);
  });

  it("labels a typed address as manual even when it equals the account", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Use Different" }));
    await user.type(screen.getByRole("textbox"), A);
    expect(screen.getByText("Source: Manual")).toBeTruthy();
  });

  it("defaults to a 0x placeholder in Ethereum mode", async () => {
    const user = userEvent.setup();
    wallet.isMetamaskConnected = false;
    wallet.viaAddress = null;
    render(<AddressFieldWithWallet mode="ethereum" value="" onChange={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Enter Manually Instead" }));
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("0x...");
  });
});
