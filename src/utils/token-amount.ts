import { maxUint256, parseUnits } from "viem";

export type AmountDraft =
  | { status: "empty" }
  | { status: "invalid"; error: string }
  | { status: "valid"; units: bigint };

// Adapted from viem's decimal grammar (sign dropped: typed amount is never negative).
// https://github.com/wevm/viem/blob/419c43c4b6a892894698ec8bdd8d642422515f20/src/utils/unit/Value.ts#L121-L125
const DECIMAL = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

// Up to three digits, comma, exactly three digits: `1,234` reads as 1.234 or as 1234.
const LOOKS_GROUPED = /^0*[1-9]\d{0,2},\d{3}$/;

/**
 * Reads draft as exact base units, or says why it cannot.
 * It never repairs text: wrong guess moves thousand times too much or too little.
 */
export function parseAmountDraft(draft: string, decimals: number, max = maxUint256): AmountDraft {
  const text = draft.trim();
  if (!text) return { status: "empty" };
  if ((text.match(/[.,]/g)?.length ?? 0) > 1)
    return { status: "invalid", error: "Use one decimal separator" };
  if (LOOKS_GROUPED.test(text)) {
    return { status: "invalid", error: "Write this amount with a dot, or without a separator" };
  }

  const decimal = text.replace(",", ".");
  if (!DECIMAL.test(decimal)) return { status: "invalid", error: "Invalid amount" };
  // viem rounds digits past `decimals`: nonzero ones are refused first, extra zeros change nothing.
  if (/[1-9]/.test(decimal.split(".")[1]?.slice(decimals) ?? ""))
    return { status: "invalid", error: `Max ${decimals} decimals` };
  const units = parseUnits(decimal, decimals);
  if (units > max) return { status: "invalid", error: "Amount is too large" };
  if (units === 0n) return { status: "invalid", error: "Enter an amount greater than 0" };
  return { status: "valid", units };
}
