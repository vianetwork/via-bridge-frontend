/**
 * Wallet-specific error types
 */
class WalletError extends Error {
  constructor(
    message: string,
    public code: string,
    public WalletType?: string,
    public userMessage?: string,
  ) {
    super(message);
    this.name = 'WalletError';
  }
}

export class WalletNotFoundError extends WalletError {
  constructor(walletType: string) {
    super(
      `${walletType} wallet not found`,
      `WALLET_NOT_FOUND`,
      walletType,
      `${walletType} is not installed. Please install ${walletType} wallet extension`
    );
    this.name = 'WalletNotFoundError';
  }
}
