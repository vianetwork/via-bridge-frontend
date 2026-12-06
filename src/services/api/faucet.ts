import axios, { isAxiosError } from "axios";
import { API_BASE_URL } from "../config";

interface FaucetResponse {
  success: boolean;
  error?: string;
  message?: string;
  data?: string;
}

/** What may be logged about failed request. Request itself carries captcha proof: it is never logged. */
const logged = (error: unknown) => (isAxiosError(error) ? { status: error.response?.status, code: error.code } : error);

/** Asks faucet to send test BTC to `address`. Rejects with faucet's reason when it says no. */
export async function requestFaucetFunds(address: string, altchaToken: string): Promise<void> {
  let answer: FaucetResponse;
  try {
    // Deployed backend reads both values from query string.
    ({ data: answer } = await axios.post<FaucetResponse>(`${API_BASE_URL}/faucet/request-tokens`, null, { params: { address, altchaToken } }));
  } catch (error) {
    console.error("Faucet request failed", logged(error));
    const refusal = isAxiosError<FaucetResponse>(error) ? error.response?.data : undefined;
    throw new Error(refusal?.error || refusal?.message || "The faucet could not be reached. Try again.");
  }
  if (!answer.success) throw new Error(answer.error || answer.message || "The faucet refused the request");
}

/** Faucet's transaction for `address`, or `null` while it has none yet. Rejects when faucet cannot answer. */
export async function getTransactionHash(address: string, signal?: AbortSignal): Promise<string | null> {
  const { data: answer } = await axios.get<FaucetResponse>(`${API_BASE_URL}/faucet/get-transaction-hash`, { params: { address }, signal, timeout: 10_000 });
  if (!answer.success) throw new Error(answer.error || "The faucet gave no status");
  return answer.data || null;
}
