import { createPublicClient, http, type PublicClient } from "viem";

import { robinhoodChain } from "./robinhoodChain.js";

export function createRobinhoodPublicClient(rpcUrl: string): PublicClient {
  return createPublicClient({
    chain: robinhoodChain,
    transport: http(rpcUrl),
  });
}
