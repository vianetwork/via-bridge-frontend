import { describe, expect, it } from "vitest";
import { parseAmountDraft } from "./token-amount";

const units = (draft: string, decimals = 8) => {
  const parsed = parseAmountDraft(draft, decimals);
  return parsed.status === "valid" ? parsed.units : parsed.status;
};
const error = (draft: string, decimals = 8) => {
  const parsed = parseAmountDraft(draft, decimals);
  return parsed.status === "invalid" ? parsed.error : parsed.status;
};

describe("parseAmountDraft", () => {
  it("gives exact base units where float math loses a satoshi", () => {
    expect(units("0.29")).toBe(29_000_000n);
    expect(units("0.57")).toBe(57_000_000n);
    expect(units("0.00024419")).toBe(24_419n);
    expect(units("1.5", 6)).toBe(1_500_000n);
  });

  it("accepts a leading or trailing dot and surrounding spaces", () => {
    expect(units(".5")).toBe(50_000_000n);
    expect(units("2.")).toBe(200_000_000n);
    expect(units(" 1 ")).toBe(100_000_000n);
  });

  it("reads a single comma that can only be a decimal point as one", () => {
    expect(units("0,5")).toBe(50_000_000n);
    expect(units("1,5")).toBe(150_000_000n);
    expect(units("0,234")).toBe(23_400_000n);
    expect(units("1234,567")).toBe(123_456_700_000n);
  });

  it.each(["1,234", "12,345", "999,000", "01,234"])(
    "refuses %j, which could be a thousand times more or less",
    (draft) => {
      expect(error(draft)).toBe("Write this amount with a dot, or without a separator");
    },
  );

  it.each(["1.2.3", "1,234.5", "1,234,567", "1.234,5"])(
    "refuses %j with more than one separator",
    (draft) => {
      expect(error(draft)).toBe("Use one decimal separator");
    },
  );

  it("refuses digits the token cannot hold, and accepts extra zeros", () => {
    expect(error("1.000000001")).toBe("Max 8 decimals");
    expect(error("0.0000001", 6)).toBe("Max 6 decimals");
    expect(units("1.000000000")).toBe(100_000_000n);
  });

  it.each(["0", "0.0", ".0", "0,0"])("refuses zero %j", (draft) => {
    expect(error(draft)).toBe("Enter an amount greater than 0");
  });

  it("refuses an amount beyond the bound it is given", () => {
    const parsed = parseAmountDraft("21000000.00000001", 8, 2_100_000_000_000_000n);
    expect(parsed).toEqual({ status: "invalid", error: "Amount is too large" });
    expect(parseAmountDraft("21000000", 8, 2_100_000_000_000_000n)).toEqual({
      status: "valid",
      units: 2_100_000_000_000_000n,
    });
  });

  it.each([".", ",", "abc", "-1", "-0", "+1", "1e3", "0x10", "1 000", "١", "1.abcdefghij"])(
    "refuses %j",
    (draft) => {
      expect(error(draft)).toBe("Invalid amount");
    },
  );

  it("reports an empty draft as empty, not as an error", () => {
    expect(parseAmountDraft("", 8)).toEqual({ status: "empty" });
    expect(parseAmountDraft("   ", 8)).toEqual({ status: "empty" });
  });
});
