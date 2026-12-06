import { BrowserProvider, JsonRpcSigner, type FetchGetUrlFunc } from "ethers";
import { Provider, Signer, types } from "via-ethers";
import type { SendAttempt } from "@/lib/wallet/send-attempt";
import { L1_BTC_DECIMALS, L2_BTC_DECIMALS } from "@/services/constants";
import type { TransferStep } from "./types";

const SATS_TO_VIA_UNITS = 10n ** BigInt(L2_BTC_DECIMALS - L1_BTC_DECIMALS);

/**
 * Sends Bitcoin Withdrawal from Via.
 * Both go through attempt: signature request through its wallet, broadcast through its RPC connection.
 * Wallet signs typed data, then via-ethers broadcasts signed transaction on Via RPC, which wallet never sees.
 */
export async function executeViaWithdrawal({ attempt, chainId, rpcUrl, sats, recipient, report, onSent, send }: {
  attempt: SendAttempt;
  report: (step: TransferStep) => void;
  chainId: number;
  rpcUrl: string;
  sats: bigint;
  recipient: string;
  /** Called with transaction hash when signed transaction leaves for Via RPC: hash stays known when answer is lost. */
  onSent: (txHash: string) => void;
  /** Replaces HTTP transport in tests. */
  send?: FetchGetUrlFunc;
}): Promise<{ txHash: string }> {
  const via = new Provider(
    attempt.viaRpc(rpcUrl, send, (raw) => {
      const { hash } = types.Transaction.from(raw);
      if (hash) onSent(hash);
    }),
    chainId,
  );
  attempt.onPrompt = () => report("SigningTransfer");
  const wallet = new BrowserProvider(
    {
      request: async (args) => {
        const answer = await attempt.wallet.request(args);
        // Signature is wallet's last part. What follows is bridge's send.
        if (args.method === "eth_signTypedData_v4") report("Broadcasting");
        return answer;
      },
    },
    chainId,
  );
  // via-ethers types its first argument as signer on Via provider. Its third argument is provider it uses.
  const walletSigner = new JsonRpcSigner(wallet, attempt.address) as unknown as Parameters<typeof Signer.from>[0];
  const signer = Signer.from(walletSigner, chainId, via);
  const amount = sats * SATS_TO_VIA_UNITS;
  try {
    // Early check reports changed wallet as WalletChangedError. Without it ethers reports network or unknown error.
    attempt.assertUnchanged(await attempt.readWallet());
    if ((await via.getBalance(attempt.address)) < amount) throw new Error("Not enough balance for this withdrawal");
    const transaction = await signer.withdraw({ to: recipient, amount });
    return { txHash: transaction.hash };
  } catch (error) {
    throw attempt.stopped ?? error;
  } finally {
    wallet.destroy();
    via.destroy();
  }
}
