import axios, { isAxiosError } from "axios";
import type { Hash } from "viem";
import { z } from "zod";
import { API_BASE_URL } from "@/services/endpoints";

interface FaucetResponse {
  success: boolean;
  error?: string;
  message?: string;
  data?: string;
}

/** What may be logged about failed request. Request itself carries captcha proof: it is never logged. */
const logged = (error: unknown) =>
  isAxiosError(error) ? { status: error.response?.status, code: error.code } : error;

/** Asks faucet to send test BTC to `address`. Rejects with faucet's reason when it says no. */
export async function requestFaucetFunds(address: string, altchaToken: string): Promise<void> {
  let answer: FaucetResponse;
  try {
    // Deployed backend reads both values from query string.
    // Deadline ends POST that never answers: its pending state would lock faucet button on every later visit.
    const signal = AbortSignal.timeout(30_000);
    ({ data: answer } = await axios.post<FaucetResponse>(
      `${API_BASE_URL}/faucet/request-tokens`,
      null,
      { params: { address, altchaToken }, signal },
    ));
  } catch (error) {
    console.error("Faucet request failed", logged(error));
    const refusal = isAxiosError<FaucetResponse>(error) ? error.response?.data : undefined;
    throw new Error(
      refusal?.error || refusal?.message || "The faucet could not be reached. Try again.",
    );
  }
  if (!answer.success)
    throw new Error(answer.error || answer.message || "The faucet refused the request");
}

/** Faucet's transaction for `address`, or `null` while it has none yet. Rejects when faucet cannot answer. */
export async function getTransactionHash(
  address: string,
  signal?: AbortSignal,
): Promise<Hash | null> {
  const { data: answer } = await axios.get<FaucetResponse>(
    `${API_BASE_URL}/faucet/get-transaction-hash`,
    { params: { address }, signal, timeout: 10_000 },
  );
  if (!answer.success) throw new Error(answer.error || "The faucet gave no status");
  if (!answer.data) return null;
  // Faucet names its Via transaction by 64 hex characters without "0x".
  const parsed = z.hash("sha256").safeParse(answer.data);
  if (!parsed.success) throw new Error("The faucet gave an unreadable transaction hash");
  return `0x${parsed.data}`;
}
