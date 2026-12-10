import type { Config } from "wagmi";
import { getBytecode, getPublicClient, readContract, simulateContract } from "wagmi/actions";
import {
  createWalletClient,
  custom,
  erc20Abi,
  isAddressEqual,
  TransactionReceiptNotFoundError,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type ReplacementReason,
  type Transaction,
  type TransactionReceipt,
} from "viem";
import {
  estimateContractGas,
  getBlock,
  getBlockNumber,
  getTransaction,
  getTransactionCount,
  getTransactionReceipt,
  waitForTransactionReceipt,
  writeContract,
} from "viem/actions";
import type { SendAttempt } from "@/lib/wallet/send-attempt";
import { TransferFailedError } from "@/services/bridge/sent-transfer";
import type { TransferStep } from "@/services/bridge/types";
import { VAULT_ABI } from "./abis";
import { hasClaimEvent, type WithdrawalKey } from "./claim-status";

const TRANSFER = { signing: "SigningTransfer", confirming: "ConfirmingOrigin" } as const;

/** Where one reviewed transfer is sent from, and how its progress is reported. */
export interface SendContext {
  config: Config;
  attempt: SendAttempt;
  chainId: number;
  report: (step: TransferStep) => void;
  /** Called with hash of transfer itself as soon as wallet returns it, before confirmation. */
  onSent?: (hash: `0x${string}`) => void;
  /** Called when wallet is handed request that sends transfer itself: from then on it may be sent without hash coming back. */
  onDispatch?: () => void;
  /** Called with that transaction once wallet's node gives it. It may never come. */
  onTransaction?: (hash: `0x${string}`, transaction: Transaction) => void;
}

/**
 * Sender, nonce and fields viem compares to tell speed-up from other transaction in same nonce.
 * With them, speed-up mined before wait started is found, where node offers lookup by sender and nonce.
 */
type Replacement = NonNullable<Parameters<typeof waitForTransactionReceipt>[1]["replacement"]>;

type Abi = typeof erc20Abi | typeof VAULT_ABI;
type Write<abi extends Abi> = ContractFunctionName<abi, "nonpayable" | "payable">;

function publicClient(config: Config, chainId: number) {
  const client = getPublicClient(config, { chainId });
  if (!client) throw new Error(`Chain ${chainId} is not configured`);
  return client;
}

/** Contract transfer calls must exist on chain: call to address without code succeeds and does nothing. */
async function assertContracts(
  { config, chainId }: SendContext,
  addresses: Address[],
): Promise<void> {
  const codes = await Promise.all(
    addresses.map((address) => getBytecode(config, { chainId, address })),
  );
  const missing = addresses.find((_, index) => !codes[index]);
  if (missing) throw new Error(`No contract at ${missing} on this network`);
}

/**
 * Waits for sent transaction and returns its receipt only when it is reviewed transaction, or one caller proves by events.
 * Adapted from dapp-portal: viem's wait kept, no retry wrapper or Vue refs, typed failure, abort signal, generic messages:
 * https://github.com/matter-labs/dapp-portal/blob/321753a21ab06f9ae3113e233a8c0304a6bbafa0/composables/zksync/useWithdrawalFinalization.ts#L160-L183
 */
export async function confirmTransfer(
  config: Config,
  chainId: number,
  hash: `0x${string}`,
  {
    signal,
    replacement,
    provenByEvents,
  }: {
    signal?: AbortSignal;
    replacement?: Replacement;
    /** Caller proves outcome by receipt's events: any replacement is returned, and caller must check those events. */
    provenByEvents?: boolean;
  } = {},
): Promise<TransactionReceipt> {
  let replacementReason: ReplacementReason | undefined;
  const receipt = await waitForTransactionReceipt(publicClient(config, chainId), {
    hash,
    signal,
    replacement,
    onReplaced: (replacement) => {
      replacementReason = replacement.reason;
    },
  });
  // Sped-up ("repriced") transaction has same target, value and calldata: it is same transfer.
  // Cancelled or otherwise replaced transaction is not, whatever its status, unless caller proves it by events.
  if (replacementReason && replacementReason !== "repriced" && !provenByEvents) {
    throw new TransferFailedError(
      "The transaction was cancelled or replaced in your wallet and was not sent as reviewed.",
    );
  }
  if (receipt.status === "reverted")
    throw new TransferFailedError("The transaction failed on the network.");
  // Status node did not state clearly is no outcome: transfer stays unknown.
  if (receipt.status !== "success")
    throw new Error("The network gave no readable result for the transaction.");
  return receipt;
}

/**
 * True when transaction can no longer land: sender's nonce was used by another mined transaction and this one has no receipt.
 * Unreadable answer is never proof: it throws.
 */
export async function isDropped(
  config: Config,
  chainId: number,
  { hash, from, nonce }: { hash: `0x${string}`; from: Address; nonce: number },
): Promise<boolean> {
  const client = publicClient(config, chainId);
  if ((await getTransactionCount(client, { address: from, blockTag: "latest" })) <= nonce)
    return false;
  return getTransactionReceipt(client, { hash }).then(
    () => false,
    (error: unknown) => {
      if (error instanceof TransactionReceiptNotFoundError) return true;
      throw error;
    },
  );
}

/** Transaction mined in sender's used nonce slot, for node without lookup by sender and nonce (Via). */
export async function transactionByNonce(
  config: Config,
  chainId: number,
  sender: Address,
  nonce: number,
) {
  // Adapted from aurora's getTransactionByNonce (viem instead of ethers v5, search from block 0 instead of saved height,
  // Via's priority transactions skipped: they name receiver as sender, with nonce 0):
  // https://github.com/aurora-is-near/rainbow-bridge-client/blob/de0c26437c62291e7aeeb3d4e64bcadc74c81ecc/packages/find-replacement-tx/src/index.ts#L13-L52
  const client = publicClient(config, chainId);
  let low = 0n;
  let high = await getBlockNumber(client, { cacheTime: 0 });
  // First block after which sender's count passes nonce: block that holds it.
  while (low < high) {
    const middle = (low + high) / 2n;
    if ((await getTransactionCount(client, { address: sender, blockNumber: middle })) <= nonce)
      low = middle + 1n;
    else high = middle;
  }
  const { transactions } = await getBlock(client, { blockNumber: low, includeTransactions: true });
  const found = transactions.find(
    (transaction) =>
      transaction.typeHex !== "0xff" &&
      isAddressEqual(transaction.from, sender) &&
      transaction.nonce === nonce,
  );
  // Search that names nothing proves nothing: row stays on its way.
  if (!found) throw new Error("The transaction in this nonce slot was not found");
  return found;
}

/**
 * One contract write: checked by simulation on chain's RPC, sent through attempt's wallet, then confirmed.
 * `signing` is reported when request is handed to wallet, never earlier.
 */
async function send<const abi extends Abi, name extends Write<abi>>(
  context: SendContext,
  call: {
    abi: abi;
    address: Address;
    functionName: name;
    args: ContractFunctionArgs<abi, "nonpayable" | "payable", name>;
  },
  steps: { signing: TransferStep; confirming: TransferStep },
  provenByEvents = false,
): Promise<TransactionReceipt> {
  const { config, attempt, chainId, report } = context;
  const chain = config.chains.find((candidate) => candidate.id === chainId);
  if (!chain) throw new Error(`Chain ${chainId} is not configured`);
  const parameters = { ...call, chainId, account: attempt.address } as Parameters<
    typeof simulateContract
  >[1];
  const { request } = await simulateContract(config, parameters);
  const gas = await estimateContractGas(
    publicClient(config, chainId),
    request as Parameters<typeof estimateContractGas>[1],
  );

  const wallet = createWalletClient({
    account: attempt.address,
    chain,
    transport: custom(attempt.wallet, { retryCount: 0 }),
  });
  attempt.onPrompt = () => {
    report(steps.signing);
    if (steps === TRANSFER) context.onDispatch?.();
  };
  const hash = await writeContract(wallet, { ...request, gas } as Parameters<
    typeof writeContract
  >[1]).catch((error: unknown) => {
    throw attempt.stopped ?? error;
  });
  if (steps === TRANSFER) {
    context.onSent?.(hash);
    // Asked of wallet's own node, which just took transaction. Not awaited: confirmation does not wait for it.
    if (context.onTransaction)
      void getTransaction(wallet, { hash })
        .then((transaction) => context.onTransaction?.(hash, transaction))
        .catch(() => undefined);
  }
  report(steps.confirming);
  return confirmTransfer(config, chainId, hash, { provenByEvents });
}

/** USDC Deposit from Ethereum: approves vault for amount when needed, then deposits to Recipient on Via. */
export async function executeEthereumDeposit(
  context: SendContext,
  {
    token,
    vault,
    amount,
    recipient,
  }: {
    token: Address;
    vault: Address;
    amount: bigint;
    recipient: Address;
  },
): Promise<TransactionReceipt> {
  const { config, attempt, chainId } = context;
  await assertContracts(context, [token, vault]);
  const allowance = await readContract(config, {
    chainId,
    abi: erc20Abi,
    address: token,
    functionName: "allowance",
    args: [attempt.address, vault],
  });
  if (allowance < amount) {
    await send(
      context,
      { abi: erc20Abi, address: token, functionName: "approve", args: [vault, amount] },
      {
        signing: "SigningApprove",
        confirming: "ConfirmingApprove",
      },
    );
  }
  return send(
    context,
    {
      abi: VAULT_ABI,
      address: vault,
      functionName: "depositWithBridge",
      args: [amount, recipient],
    },
    TRANSFER,
  );
}

/** USDC Withdrawal from Via: `vault` is vault on Via, `recipient` address that will claim on Ethereum. */
export async function executeEthereumWithdrawal(
  context: SendContext,
  {
    vault,
    shares,
    recipient,
  }: {
    vault: Address;
    shares: bigint;
    recipient: Address;
  },
): Promise<TransactionReceipt> {
  await assertContracts(context, [vault]);
  return send(
    context,
    { abi: VAULT_ABI, address: vault, functionName: "withdraw", args: [shares, recipient] },
    TRANSFER,
  );
}

/**
 * Claim on Ethereum vault. It counts only when receipt holds vault's claim event for this Withdrawal:
 * transaction that succeeded without it paid nothing out.
 */
export async function executeEthereumClaim(
  context: SendContext,
  {
    key,
    nonce,
    shares,
    receiver,
  }: {
    key: WithdrawalKey;
    nonce: bigint;
    shares: bigint;
    receiver: Address;
  },
): Promise<TransactionReceipt> {
  await assertContracts(context, [key.vault]);
  // Replacement with other calldata whose receipt holds vault's event paid out too.
  const receipt = await send(
    context,
    {
      abi: VAULT_ABI,
      address: key.vault,
      functionName: "claimWithdrawal",
      args: [nonce, shares, receiver],
    },
    TRANSFER,
    true,
  );
  assertClaimed(receipt, { key, receiver, shares });
  return receipt;
}

/** Mined Claim without vault's event paid nothing and cannot pay later: it is known failure, on live path and after reload alike. */
export function assertClaimed(
  receipt: TransactionReceipt,
  expected: Parameters<typeof hasClaimEvent>[1],
): void {
  if (!hasClaimEvent(receipt.logs, expected)) {
    throw new TransferFailedError(
      "The transaction succeeded but the vault did not record a claim for this withdrawal.",
    );
  }
}
