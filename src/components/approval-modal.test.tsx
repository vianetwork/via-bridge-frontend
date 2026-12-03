/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { GetCurrentRoute } from "@/services/bridge/routes";
import ApprovalModal from "./approval-modal";
import { TransactionSummaryCard } from "./bridge/transaction-summary-card";

const withdraw = GetCurrentRoute("withdraw");

// Row text of summary label: label and value share one row
const row = (label: string) => screen.getByText(label).closest(".justify-between") as HTMLElement;

describe("unknown fee", () => {
  it("shows the form summary's fee and receive amount as unknown, not zero", () => {
    render(<TransactionSummaryCard amount="0.001" feeKind="viaVerifier" unit="BTC" />);

    expect(within(row("Network fee")).getByText("—")).toBeTruthy();
    expect(within(row("You Will Receive")).getByText("—")).toBeTruthy();
    expect(screen.queryByText(/0 sats/)).toBeNull();
  });

  it("shows neither a zero fee nor the full amount as received in the approval modal", () => {
    render(
      <ApprovalModal
        open
        onOpenChange={() => {}}
        direction="withdraw"
        transactionData={{
          fromAmount: "0.001",
          fromToken: withdraw.token,
          toToken: withdraw.token,
          fromNetwork: withdraw.fromNetwork,
          toNetwork: withdraw.toNetwork,
          networkFeeKind: "viaVerifier",
        }}
      />,
    );

    expect(screen.queryByText(/0 sats/)).toBeNull();
    expect(within(row("Network fee")).getByText("—")).toBeTruthy();
    expect(within(row("You Will Receive")).getByText("—")).toBeTruthy();
    // Only sent amount shows 0.001: receive side stays unknown
    expect(screen.getAllByText(/0\.001/)).toHaveLength(2);
  });

  it("shows a known fee and receive amount", () => {
    render(<TransactionSummaryCard amount="0.001" fee="1,000 sats" netReceive="0.00099000" unit="BTC" />);

    expect(within(row("Network fee")).getByText("1,000 sats")).toBeTruthy();
    expect(within(row("You Will Receive")).getByText("0.00099000 BTC")).toBeTruthy();
  });
});
