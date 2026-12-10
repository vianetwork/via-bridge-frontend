import axios from "axios";
import { z } from "zod";
import type { Config } from "wagmi";
import { getGasPrice } from "wagmi/actions";
import { ViaTestnet } from "@/lib/networks";
import { FEE_ESTIMATION_URL } from "@/services/endpoints";

// Gas a Deposit executes with on Via: via-core `core/lib/types/src/l1/via_l1.rs`.
const DEPOSIT_GAS_LIMIT = 300_000n;
// Via prices gas in 18-decimal units, Bitcoin counts 8.
const WEI_PER_SAT = 10_000_000_000n;

/** Bridge fee of a Deposit in sats, rounded up. Same for every amount, so it is read without one. */
export function depositFee(gasPrice: bigint): bigint {
  const sats = (DEPOSIT_GAS_LIMIT * gasPrice + WEI_PER_SAT - 1n) / WEI_PER_SAT;
  // A fee past what a sat count holds is a misread gas price, never a quote.
  if (sats > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Could not read the fee");
  return sats;
}

const feeAnswer = z.object({ success: z.literal(true), data: z.int().nonnegative() });

/** Bridge fee of a Withdrawal of `sats`, from backend. Unreadable answer throws, never becomes a guess. */
export async function fetchWithdrawalFee(sats: bigint, signal?: AbortSignal): Promise<bigint> {
  if (sats <= 0n || sats > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Invalid amount");
  const { data } = await axios.get<unknown>(FEE_ESTIMATION_URL, {
    params: { amount: Number(sats) },
    signal,
    timeout: 15_000,
  });
  const parsed = feeAnswer.safeParse(data);
  if (!parsed.success) throw new Error("Could not read the fee");
  return BigInt(parsed.data.data);
}

/** Fee as it is now, read again at send time to compare with what was reviewed. */
export async function currentFee(
  config: Config,
  deposit: boolean,
  sats: bigint,
  signal?: AbortSignal,
): Promise<bigint> {
  return deposit
    ? depositFee(await getGasPrice(config, { chainId: ViaTestnet.id }))
    : fetchWithdrawalFee(sats, signal);
}
