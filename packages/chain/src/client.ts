import { createPublicClient, http, type PublicClient } from "viem";

import { robinhoodChain } from "./robinhoodChain.js";

/**
 * A payload-free, deterministic `eth_call` failure that source adapters may
 * classify as launch-local. Transport code must never retain provider bodies,
 * messages, or revert data when constructing it.
 */
export class DeterministicContractCallFailure extends Error {
  constructor(readonly kind: "revert" | "zero_data") {
    super("DETERMINISTIC_CONTRACT_CALL_FAILURE");
    this.name = "DeterministicContractCallFailure";
  }
}

export function createRobinhoodPublicClient(rpcUrl: string): PublicClient {
  return createPublicClient({
    chain: robinhoodChain,
    transport: http(rpcUrl),
  });
}
