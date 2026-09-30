import "server-only";

import { findTokenXRay, type TokenXRayLookupResult } from "./tokenXRay";

/** Server-only Prisma entry point for the MP-004 token X-Ray read boundary. */
export async function getTokenXRay(input: {
  chainId: unknown;
  tokenAddress: unknown;
}): Promise<TokenXRayLookupResult> {
  const { prisma } = await import("@market-pigeon/db");

  return findTokenXRay(prisma, input);
}
