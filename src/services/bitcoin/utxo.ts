import axios from "axios";
import { BTC_API } from "@/services/endpoints";
import type { BitcoinNetwork, UTXO } from "./types";

/** Spendable coins of address, from first endpoint that answers. */
export async function getUTXOs(
  address: string,
  network: BitcoinNetwork,
  signal?: AbortSignal,
): Promise<UTXO[]> {
  for (const api of new Set([BTC_API.primary[network], BTC_API.fallback[network]])) {
    try {
      const response = await axios.get<UTXO[]>(`${api}/address/${address}/utxo`, {
        timeout: 30_000,
        signal,
      });
      return response.data;
    } catch {
      signal?.throwIfAborted();
    }
  }
  throw new Error("Could not read this wallet's Bitcoin. Try again.");
}
