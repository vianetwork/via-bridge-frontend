import { isError, parseUnits } from "ethers";

export type AmountDraft =
  | { status: "empty" }
  | { status: "invalid"; error: string }
  | { status: "valid"; units: bigint };

// Up to three digits, comma, exactly three digits: `1,234` reads as 1.234 or as 1234.
const LOOKS_GROUPED = /^0*[1-9]\d{0,2},\d{3}$/;

/**
 * Reads draft as exact base units, or says why it cannot.
 * It never repairs text: wrong guess moves thousand times too much or too little.
 */
export function parseAmountDraft(draft: string, decimals: number): AmountDraft {
  const text = draft.trim();
  if (!text) return { status: "empty" };
  if ((text.match(/[.,]/g)?.length ?? 0) > 1) return { status: "invalid", error: "Use one decimal separator" };
  if (LOOKS_GROUPED.test(text)) {
    return { status: "invalid", error: "Write this amount with a dot, or without a separator" };
  }

  let units: bigint;
  try {
    units = parseUnits(text.replace(",", "."), decimals);
  } catch (error) {
    // ethers reports nonzero digits past `decimals` as NUMERIC_FAULT and accepts extra zeros.
    const tooPrecise = isError(error, "NUMERIC_FAULT");
    return { status: "invalid", error: tooPrecise ? `Max ${decimals} decimals` : "Invalid amount" };
  }
  if (units < 0n) return { status: "invalid", error: "Invalid amount" };
  if (units === 0n) return { status: "invalid", error: "Enter an amount greater than 0" };
  return { status: "valid", units };
}
