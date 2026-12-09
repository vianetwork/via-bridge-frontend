import { parseAbi } from "viem";

// Fragments match calls and logs of deployed vault proxies. No compiler artifact is published for them.
export const VAULT_ABI = parseAbi([
  "function depositWithBridge(uint256 amount, address recipient)",
  "function withdraw(uint256 shares, address receiver) payable",
  "function claimWithdrawal(uint256 nonce, uint256 shares, address l1Receiver)",
  "function withdrawalInfo(bytes32 messageHash) view returns (bool isClaimed, uint256 batchNumber)",
  "event WithdrawalClaimed(address indexed receiver, uint256 shares, uint256 assets, uint256 exchangeRate, bytes32 indexed messageHash)",
]);
