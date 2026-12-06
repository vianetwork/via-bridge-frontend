export interface UTXO {
  txid: string;
  vout: number;
  value: number;
}

export enum BitcoinNetwork {
  MAINNET = "mainnet",
  TESTNET = "testnet4",
  REGTEST = "regtest",
}
