/** Vault addresses for a supported asset on each network */
interface AssetVaultAddresses {
  /** Vault addresses on Ethereum L1 (Sepolia for testnet) */
  ethereum: {
    /** Standard vault without yield generation */
    standard: string;
    /** Yield-bearing vault (Aave integration) */
    yieldBearing: string;
  };
  /** Vault addresses on VIA Network L2 */
  via: {
    /** Standard vault without yield generation */
    standard: string;
    /** Yield-bearing vault (Aave integration) */
    yieldBearing: string;
  };
}

/** Network-specific token addresses */
interface AssetAddresses {
  /** Token address on Sepolia testnet */
  sepolia: string;
}

/** Supported asset configuration */
export interface SupportedAsset {
  symbol: string;
  name: string;
  l2ValueSymbol: string;
  icon: string;
  decimals: number;
  minAmount: string;
  active: boolean;
  addresses: AssetAddresses;
  vaultAddresses: AssetVaultAddresses;
}

/**
 * Every vault deployed on Ethereum, also of asset closed to new transfers (`active: false`).
 * Keep retired vault here while withdrawals to it may exist: history lists them, and Claim goes only to one of these.
 */
export const KNOWN_VAULTS = {
  usdcStandard: "0xDfA2De059b80DD48c6f51E1ee791241f144a7F54",
  usdcYield: "0x15Cc81D136277b5D38f75151dD5D0DB0571526Fc",
} as const;

export const USDC_DECIMALS = 6;

/** Assets of form. `active` opens asset for new transfers. */
export const SUPPORTED_ASSETS: SupportedAsset[] = [
  {
    symbol: "USDC",
    name: "USD Coin",
    l2ValueSymbol: "vUSDC", // L2 yield token symbol
    icon: "/logos/tokens/usdc.png",
    decimals: USDC_DECIMALS,
    minAmount: "0.000001", // Minimum amount to deposit/withdraw (0.000001 USDC)
    active: true,
    addresses: {
      sepolia: "0x94a9d9ac8a22534e3faca9f4e7f2e2cf85d5e4c8", // Custom Sepolia USDC
    },
    vaultAddresses: {
      ethereum: {
        standard: KNOWN_VAULTS.usdcStandard,
        yieldBearing: KNOWN_VAULTS.usdcYield,
      },
      via: {
        standard: "0x59bc242EBB43e05707B05fBE04682C6E35EfB056",
        yieldBearing: "0x327d741E500E11Ab69F9D1A496A0ab4F934fA463",
      },
    },
  },
];

/** Asset's token address on Ethereum Sepolia, only Ethereum chain builds target. */
export function getAssetAddress(asset: SupportedAsset): string {
  return asset.addresses.sepolia;
}
