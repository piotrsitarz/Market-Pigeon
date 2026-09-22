import { defineChain } from "viem";

export const ROBINHOOD_CHAIN_ID = 4663;

// Market Pigeon's reviewed ingestion safety policy. This is not a claim about
// protocol-level finality and must not be weakened through operator input.
export const robinhoodChainIngestionConfirmationPolicy = {
  version: "robinhood-confirmation-depth-1",
  confirmationDepth: 20n,
} as const;

export const robinhoodChain = defineChain({
  id: ROBINHOOD_CHAIN_ID,
  name: "Robinhood Chain",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [],
    },
  },
});
