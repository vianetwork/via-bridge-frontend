# VIA Bridge Frontend

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Overview

This application allows users to:

- Perform deposits from Bitcoin to VIA network:
  - Connect with Xverse wallet,
  - Initiate, sign and broadcast a deposit transaction on Bitcoin network, that will include 3 outputs:
    - Output 1: Required amount of BTC is sent from the user's account to the VIA bridge address,
    - Output 2: OP_RETURN output that contains l2 (EVM) address for receiving funds on VIA L2,
    - Output 3: Change amount sent back to the user's wallet.
- Perform withdrawals from VIA network to Bitcoin network:
  - Connect with MetaMask
  - Initiate withdrawal transaction on VIA network

## Getting Started

### Prerequisites

- Node.js 26 (`.nvmrc`)
- npm
- MetaMask browser extension (for VIA network interactions)
- Xverse wallet (for Bitcoin interactions)

### Environment Setup

1. Copy the environment template:

```bash
cp example.env .env.local
```

2. Set the required variables. The build fails without them:

```bash
# Set network: testnet4, or regtest for local development
NEXT_PUBLIC_NETWORK=testnet4
NEXT_PUBLIC_API_URL=https://bridge-api.testnet.vianetwork.xyz
NEXT_PUBLIC_WALLETCONNECT_ID=   # WalletConnect project id
```

### MetaMask Network Configuration

To use the VIA Bridge, you need to add the VIA network to your MetaMask wallet:

#### VIA Alpha Testnet (Development)

| Parameter          | Value                                   |
| ------------------ | --------------------------------------- |
| **Network Name**   | VIA Alpha Testnet                       |
| **Chain ID**       | 25223                                   |
| **RPC URL**        | https://rpc.testnet.vianetwork.xyz      |
| **Base Token**     | BTC                                     |
| **Decimals**       | 18                                      |
| **Block Explorer** | https://explorer.testnet.vianetwork.xyz |

#### How to Add Network to MetaMask

1. Open MetaMask and click on the network dropdown (top center)
2. Click "Add Network" or "Custom RPC"
3. Fill in the network details from the table above
4. Click "Save" to add the network
5. Switch to VIA network

### Development

Run the development server with Turbopack:

```bash
npm run dev
```

Or run without Turbopack if you encounter issues:

```bash
npm run dev:no-turbo
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.
May use a different port if port 3000 is not available.

You can start editing the page by modifying `src/app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Inter](https://fonts.google.com/specimen/Inter).

### Production Build

```bash
npm run build    # static export in out/, with out/_headers
npm run preview  # builds, then serves out/ locally with wrangler
```

## Architecture

### Key Components

- **Wallets** (`src/lib/wagmi/config.ts`, `src/hooks/use-bitcoin-wallet.ts`): wagmi finds browser wallets, Xverse is read through TanStack Query
- **Check before sending** (`src/lib/wallet/send-attempt.ts`): the wallet, account and network a transfer was reviewed with, checked at every signing or sending request
- **Transfers** (`src/hooks/use-transfer.ts`, `src/services/bridge/`, `src/services/ethereum/execute.ts`): one mutation per transfer, with named steps
- **Claims** (`src/hooks/use-claim.ts`, `src/services/ethereum/claim-status.ts`): claim status from the vault and the backend
- **Bridge Interface** (`src/components/bridge-interface.tsx`, `src/components/ethereum-bridge/`): the two bridge pages

### Security Features

- Wallet, account and network checked at the moment of sending
- Exact amounts: typed text is never rewritten
- Production-safe error handling
- Security headers in production

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for detailed deployment instructions including:

- Environment configuration
- Cloudflare Workers Static Assets
- Security considerations

## Troubleshooting

### Common Issues

1. **Multiple Wallet Providers**: The app automatically handles conflicts between MetaMask, Xverse, and other wallet extensions
2. **Network Mismatch**: Ensure your MetaMask is connected to VIA network. The app will prompt you to switch if needed.
3. **MetaMask Network Not Found**: If MetaMask can't find the VIA network, manually add it using the configuration table above
4. **Connection Issues**: Try refreshing the page or reconnecting your wallet
5. **Deposit/Withdrawal Failures**: Ensure you have sufficient BTC balance and are connected to the correct networks

## Learn More

- [Next.js Documentation](https://nextjs.org/docs)
- [VIA official website](https://www.vianetwork.xyz)
- [VIA Documentation](https://docs.vianetwork.xyz/)
- [MetaMask Documentation](https://docs.metamask.io)
- [Xverse Documentation](https://docs.xverse.app)
