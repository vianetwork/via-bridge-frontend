import { describe, it, expect } from "vitest";
import { btcToSats } from "./token-amount";

describe("btcToSats", () => {
  it("converts amounts that floating-point math rounds down", () => {
    expect(btcToSats("0.29")).toBe(29_000_000n);
    expect(btcToSats("0.57")).toBe(57_000_000n);
    expect(btcToSats("0.00024419")).toBe(24_419n);
  });

  it("handles whole, leading-dot and trailing-dot input", () => {
    expect(btcToSats("1")).toBe(100_000_000n);
    expect(btcToSats(".5")).toBe(50_000_000n);
    expect(btcToSats("2.")).toBe(200_000_000n);
  });

  it("cuts digits past 8 decimals instead of rounding up", () => {
    expect(btcToSats("1.123456789")).toBe(112_345_678n);
  });

  it("returns 0n for empty or invalid input", () => {
    expect(btcToSats("")).toBe(0n);
    expect(btcToSats(".")).toBe(0n);
    expect(btcToSats("abc")).toBe(0n);
    expect(btcToSats("-1")).toBe(0n);
  });
});
