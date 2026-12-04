import { getConnection, type Config } from "@wagmi/core";

/**
 * Captures active wagmi connector and account for one submit attempt.
 * Signer built from one connector keeps sending to it after user moves to another.
 * `assertUnchanged` therefore throws once another connector or account is active, same address included.
 */
export function freezeConnection(config: Config) {
  const { address, connector } = getConnection(config);
  if (!address || !connector) throw new Error("Wallet not connected");

  const assertUnchanged = () => {
    const current = getConnection(config);
    if (current.connector?.uid !== connector.uid || current.address?.toLowerCase() !== address.toLowerCase()) {
      throw new Error(`Wallet connection changed from ${connector.name} ${address}.`);
    }
  };
  return { address, connector, assertUnchanged };
}
