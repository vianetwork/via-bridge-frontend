import axios from "axios";
import { endpoints } from "./esplora";
import type { BitcoinNetwork, UTXO } from "./types";

/** Spendable coins of address, from first endpoint that answers. */
export async function getUTXOs(
  address: string,
  network: BitcoinNetwork,
  signal?: AbortSignal,
): Promise<UTXO[]> {
  for (const api of endpoints(network)) {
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
