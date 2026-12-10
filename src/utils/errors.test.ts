import { InternalRpcError, TransactionExecutionError } from "viem";
import { describe, expect, it } from "vitest";
import { errorMessage, isLedgerLockError } from "./errors";

const LOCKED = "Your Ledger is locked. Unlock it, open the app, and try again.";
// MetaMask's answer when Ledger slept during Withdrawal, as wallet sent it.
const walletError = {
  code: -32603,
  message:
    "Keyring Controller signTypedMessage: Error: Ledger: Device is locked. Unlock it to continue",
};
const payload = {
  id: 9,
  jsonrpc: "2.0",
  method: "eth_signTypedData_v4",
  params: ["0x0f9f99c219d501a1aac3d4d1cfed5205602075d6", '{"data":"0x5515"}'],
};
// Fields ethers' makeError sets for JSON-RPC error it cannot classify. ethers cannot be imported here.
const ethersError = (error: object) =>
  Object.assign(
    new Error(
      `could not coalesce error (error=${JSON.stringify(error)}, payload=${JSON.stringify(payload)}, code=UNKNOWN_ERROR, version=6.17.0)`,
    ),
    { code: "UNKNOWN_ERROR", shortMessage: "could not coalesce error", error, payload },
  );

describe("isLedgerLockError", () => {
  // Adapted from Rabby's tests (Jest to Vitest, lock cases only):
  // https://github.com/RabbyHub/Rabby/blob/0ed467e60e74e455a5d5148fae3d144ea5e8b0d8/__tests__/ui/ledgerStatusMessage.test.ts#L21-L26
  it("detects Ledger lock status words", () => {
    expect(isLedgerLockError("Ledger: Device is locked 0x5515")).toBe(true);
    expect(isLedgerLockError("DeviceLockedError")).toBe(true);
    expect(isLedgerLockError("Ledger: Device is locked")).toBe(true);
    expect(isLedgerLockError("Ledger: Device disconnected")).toBe(false);
  });

  it("does not read a hash that starts with a status code as a lock", () => {
    expect(isLedgerLockError(`Transaction 0x5515${"ab".repeat(30)} failed`)).toBe(false);
    expect(isLedgerLockError("Ledger device: UNKNOWN_ERROR (0x5515)")).toBe(true);
  });
});

describe("errorMessage", () => {
  it("asks to unlock the Ledger when an ethers request failed on a locked Ledger", () => {
    expect(errorMessage(ethersError(walletError))).toBe(LOCKED);
  });

  it("asks to unlock the Ledger when a viem request failed on a locked Ledger", () => {
    const internal = new InternalRpcError(
      Object.assign(new Error(walletError.message), walletError),
    );
    expect(errorMessage(internal)).toBe(LOCKED);
    expect(errorMessage(new TransactionExecutionError(internal, { account: null }))).toBe(LOCKED);
  });

  it("reads only the wallet's text, not a status code in the request payload", () => {
    expect(errorMessage(ethersError({ code: -32603, message: "Internal error" }))).toBe(
      "could not coalesce error",
    );
  });
});
