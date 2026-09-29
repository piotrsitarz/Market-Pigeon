import "server-only";

import { prisma } from "@market-pigeon/db";

import { findTokenXRay, type TokenXRayLookupResult } from "./tokenXRay";

/** Server-only Prisma entry point for the MP-004 token X-Ray read boundary. */
export function getTokenXRay(input: {
  chainId: unknown;
  tokenAddress: unknown;
}): Promise<TokenXRayLookupResult> {
  return findTokenXRay(prisma, input);
}
