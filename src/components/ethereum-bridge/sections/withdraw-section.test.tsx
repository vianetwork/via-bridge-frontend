/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { WithdrawSection } from "./withdraw-section";

vi.mock("@/components/address-field-with-wallet", () => ({ default: () => null }));

describe("WithdrawSection", () => {
  it("shows a failed withdrawal as an alert", () => {
    render(<WithdrawSection amount="1" recipient="0x1" onRecipientChange={() => {}} onSubmit={async () => {}} isSubmitting={false} error="Withdraw failed: user rejected" />);
    expect(screen.getByRole("alert").textContent).toBe("Withdraw failed: user rejected");
  });
});
