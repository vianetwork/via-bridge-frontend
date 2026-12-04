/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TransactionHistory } from "./transaction-history";

describe("TransactionHistory", () => {
  it("names the Refresh button and refreshes without submitting a surrounding form", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <TransactionHistory transactions={[]} onRefresh={onRefresh} />
      </form>,
    );
    await user.click(screen.getByRole("button", { name: "Refresh transactions" }));
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows a relayed withdrawal as relayed with its claim not verified, in the row text", () => {
    render(
      <TransactionHistory
        transactions={[
          { id: "w", type: "withdraw", amount: "1", status: "Relayed", timestamp: Date.now(), txHash: "0x1", symbol: "USDC" },
        ]}
      />,
    );
    const row = screen.getByText("withdraw 1 USDC").closest("div.rounded-md") as HTMLElement;
    expect(within(row).getByText("Relayed, claim not verified")).toBeTruthy();
  });
});
