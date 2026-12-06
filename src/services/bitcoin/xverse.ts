import { AddressPurpose, BitcoinNetworkType, DefaultAdaptersInfo, isProviderInstalled, request, RpcErrorCode } from "sats-connect";

/** Wallet every Bitcoin request is addressed to: another installed Bitcoin wallet never answers. */
export const XVERSE = DefaultAdaptersInfo.xverse.id;

export interface BitcoinAccount {
  address: string;
  publicKey: string;
  network: BitcoinNetworkType;
}

/** Person declined in wallet. It is their answer, not failure to report. */
export class WalletRejectedError extends Error {
  constructor() {
    super("Rejected in the wallet");
    this.name = "WalletRejectedError";
  }
}

type Method = Parameters<typeof request>[0];

/** One request to Xverse. Resolves with result, rejects with wallet's message. */
export async function askXverse<M extends Method>(method: M, params: Parameters<typeof request<M>>[1]) {
  const response = await request(method, params, XVERSE);
  if (response.status === "success") return response.result;
  if (response.error.code === RpcErrorCode.USER_REJECTION) throw new WalletRejectedError();
  throw new Error(response.error.message);
}

/**
 * Reads connected account without prompting. `null` means not installed or not connected.
 * Address and network come from one answer: they always belong together.
 */
export async function readBitcoinAccount(): Promise<BitcoinAccount | null> {
  if (!isProviderInstalled(XVERSE)) return null;
  const response = await request("wallet_getAccount", null, XVERSE);
  if (response.status === "error") {
    if (response.error.code === RpcErrorCode.ACCESS_DENIED) return null;
    throw new Error(response.error.message);
  }
  const payment = response.result.addresses.find((address) => address.purpose === AddressPurpose.Payment);
  if (!payment) return null;
  return { address: payment.address, publicKey: payment.publicKey, network: response.result.network.bitcoin.name };
}
