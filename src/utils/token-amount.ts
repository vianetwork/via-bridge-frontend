import { parseUnits } from "ethers";

export interface ParsedTokenAmount {
  raw: string;
  normalized: string;
  baseUnits?: bigint;
  error?: string;
}

/**
 * Parses a user-entered token amount string into a structured result.
 * @param value - The raw input string (e.g., "1.5", "100", ".5")
 * @param decimals - The token's decimal places (e.g., 6 for USDC, 18 for ETH)
 * @returns Parsed result with normalized value and optional baseUnits/error
 */
export function parseTokenAmount(value: string, decimals: number): ParsedTokenAmount {
  const raw = value.trim();
  if (!raw) {
    return { raw, normalized: "" };
  }

  if (raw === ".") {
    return { raw, normalized: "", error: "Invalid amount" };
  }

  if (!/^\d*\.?\d*$/.test(raw)) {
    return { raw, normalized: "", error: "Invalid amount" };
  }

  const [, decPart] = raw.split(".");
  if (decPart && decPart.length > decimals) {
    return { raw, normalized: "", error: `Max ${decimals} decimals` };
  }

  const normalized = raw.endsWith(".") ? raw.slice(0, -1) : raw;
  if (!normalized) {
    return { raw, normalized: "" };
  }

  try {
    const baseUnits = parseUnits(normalized, decimals);
    if (baseUnits === 0n) return { raw, normalized, baseUnits, error: "Enter an amount greater than 0" };
    return { raw, normalized, baseUnits };
  } catch {
    return { raw, normalized: "", error: "Invalid amount" };
  }
}

/**
 * toBaseUnits parses an amount exactly or throws: transactions must never sign a rounded or repaired value.
 */
export function toBaseUnits(value: string, decimals: number): bigint {
  const { baseUnits, error } = parseTokenAmount(value, decimals);
  if (error || baseUnits === undefined || baseUnits <= 0n) throw new Error(error ?? "Invalid amount");
  return baseUnits;
}

/**
 * btcToSats converts BTC decimal string to integer sats without floating-point math.
 * Float math lost satoshis: parseFloat("0.29") * 1e8 is 28999999.999…, floored to 28999999.
 * Digits past 8 decimals are cut off. Empty or invalid input gives 0n.
 */
export function btcToSats(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === "" || trimmed === ".") return 0n;
  const [whole, fraction = ""] = trimmed.split(".");
  return parseUnits(`${whole || "0"}.${fraction.slice(0, 8) || "0"}`, 8);
}
