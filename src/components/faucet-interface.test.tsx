// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTransactionHash, requestFaucetFunds } from "@/services/api/faucet";
import FaucetInterface from "./faucet-interface";

const { wallet } = vi.hoisted(() => {
  // Services read build's settings when they load.
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: "testnet4",
    NEXT_PUBLIC_API_URL: "https://api.test.vianetwork.xyz",
    NEXT_PUBLIC_WALLETCONNECT_ID: "test",
  });
  return { wallet: { address: "" } };
});
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useConnection: () => ({ address: wallet.address }),
}));
vi.mock("@/services/api/faucet", () => ({
  requestFaucetFunds: vi.fn(),
  getTransactionHash: vi.fn(),
}));
// Captcha solved: every request carries proof.
vi.mock("@/components/altcha-widget", () => ({ default: () => null }));
vi.mock("@/hooks/use-altcha", () => ({
  useAltcha: () => ({
    altchaState: { token: "proof", isVerified: true },
    handleVerify: vi.fn(),
    handleError: vi.fn(),
    resetAltcha: vi.fn(),
  }),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const A = `0x${"aa".repeat(20)}`;
const B = `0x${"bb".repeat(20)}`;
const TYPED = `0x${"cc".repeat(20)}`;
const HASH = `0x${"12".repeat(32)}` as const;

let root: Root;
let client: QueryClient;
const render = () =>
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <FaucetInterface />
      </QueryClientProvider>,
    ),
  );
const field = () => document.querySelector("input")!;
const button = () => document.querySelector("button")!;
const text = () => document.body.textContent ?? "";
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const switchAccount = (address: string) => {
  wallet.address = address;
  return render();
};
/** Faucet request that stays open until test answers it. */
function pendingRequest() {
  let answer!: () => void;
  vi.mocked(requestFaucetFunds).mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
  return () => act(async () => answer());
}

beforeEach(() => {
  wallet.address = A;
  client = new QueryClient();
  vi.mocked(requestFaucetFunds).mockReset();
  vi.mocked(getTransactionHash).mockReset().mockResolvedValue(HASH);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe("Faucet request", () => {
  it("keeps a running request and its result, with the address it was sent to, when the address is edited", async () => {
    await render();
    const answer = pendingRequest();
    act(() => button().click());
    await type(TYPED);
    await answer();
    await vi.waitFor(() => expect(text()).toContain(`Funds are sent to ${A}`));
    expect(field().value).toBe(TYPED);
  });

  it("starts no second request while one runs, also after the address is edited", async () => {
    await render();
    const answer = pendingRequest();
    act(() => {
      button().click();
      button().click();
    });
    await type(TYPED);
    act(() => button().click());
    expect(requestFaucetFunds).toHaveBeenCalledTimes(1);
    await answer();
  });

  it("shows a request of an earlier visit to the page as running, and starts no second one", async () => {
    await render();
    const answer = pendingRequest();
    act(() => button().click());
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await render();
    expect(button().disabled).toBe(true);
    await answer();
  });

  it("reads the result while the tab is in the background", async () => {
    // Only poll's interval is faked: TanStack Query's notifications keep their real timers.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.mocked(getTransactionHash).mockResolvedValueOnce(null);
    vi.mocked(requestFaucetFunds).mockResolvedValue();
    await render();
    act(() => button().click());
    await vi.waitFor(() => expect(getTransactionHash).toHaveBeenCalledTimes(1));
    focusManager.setFocused(false);
    await act(async () => void vi.advanceTimersByTime(10_000));
    await vi.waitFor(() => expect(text()).toContain(`Funds are sent to ${A}`));
  });
});

describe("Address field after a wallet account change", () => {
  it("follows the wallet when nothing was typed", async () => {
    await render();
    await switchAccount(B);
    expect(field().value).toBe(B);
  });

  it("keeps an address the person typed", async () => {
    await render();
    await type(TYPED);
    await switchAccount(B);
    expect(field().value).toBe(TYPED);
  });

  it("follows the wallet when the typed address is the wallet's own", async () => {
    await render();
    await type(A.toUpperCase().replace("0X", "0x"));
    await switchAccount(B);
    expect(field().value).toBe(B);
  });
});
