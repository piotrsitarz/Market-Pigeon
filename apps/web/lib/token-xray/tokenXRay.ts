import { ponsV2Deployment } from "@market-pigeon/chain";
import { getAddress, isAddress, zeroAddress } from "viem";

export const TOKEN_XRAY_CHAIN_ID = 4663;

export type TokenXRayDto = {
  schemaVersion: 1;
  identity: {
    chainId: number;
    address: string;
  };
  source: {
    protocol: string;
    generation: string;
    factoryAddress: string;
  };
  launch: {
    deployerAddress: string;
    curveAddress: string;
    quoteAsset: { kind: "native" } | { kind: "erc20"; chainId: number; address: string };
  };
  verification: {
    disposition: "verified";
    canonicality: "canonical_at_verification";
    finalityPolicy: string;
    adapterVersion: string;
    abiVersion: string;
    derivationVersion: string;
  };
  evidence: {
    blockNumber: string;
    blockHash: string;
    transactionHash: string;
    logIndex: number;
    emitterAddress: string;
  };
};

export type TokenXRayLookupResult =
  | { kind: "found"; token: TokenXRayDto }
  | {
      kind: "invalid_input";
      reason: "invalid_chain" | "unsupported_chain" | "invalid_address";
    }
  | { kind: "not_found" }
  | { kind: "ambiguous" };

export type EligiblePonsV2LaunchFact = {
  curveAddress: string;
  deployerAddress: string;
  quoteKind: string;
  finalityPolicy: string;
  adapterVersion: string;
  abiVersion: string;
  derivationVersion: string;
  tokenAsset: {
    chainId: number;
    tokenAddress: string;
  };
  quoteAsset: {
    chainId: number;
    tokenAddress: string;
  } | null;
  sourceDeployment: {
    protocol: string;
    generation: string;
    factoryAddress: string;
  };
  processingOutcome: {
    disposition: string;
    rawLogEvidence: {
      chainId: number;
      canonicalStatus: string;
      blockNumber: bigint;
      blockHash: string;
      transactionHash: string;
      logIndex: number;
      emitterAddress: string;
    };
  };
};

export type TokenXRayQueryClient = {
  ponsV2LaunchFact: {
    findMany(args: EligibleLaunchFactQuery): Promise<EligiblePonsV2LaunchFact[]>;
  };
};

type EligibleLaunchFactQuery = {
  where: {
    tokenAsset: {
      is: {
        chainId: number;
        tokenAddress: string;
      };
    };
    sourceDeployment: {
      is: {
        chainId: number;
        factoryAddress: string;
        generation: typeof ponsV2Deployment.generation;
      };
    };
    processingOutcome: {
      is: {
        disposition: "verified";
        rawLogEvidence: {
          is: {
            chainId: number;
            canonicalStatus: "canonical_at_verification";
          };
        };
      };
    };
    OR: (
      | {
          quoteKind: "native";
          quoteAsset: {
            is: null;
          };
        }
      | {
          quoteKind: "erc20";
          quoteAsset: {
            is: {
              chainId: number;
            };
          };
        }
    )[];
  };
  select: typeof eligibleLaunchFactSelect;
  take: 2;
};

type NormalizedIdentity = {
  chainId: number;
  tokenAddress: string;
};

type NormalizedIdentityResult =
  | { kind: "valid"; identity: NormalizedIdentity }
  | Extract<TokenXRayLookupResult, { kind: "invalid_input" }>;

export const eligibleLaunchFactSelect = {
  curveAddress: true,
  deployerAddress: true,
  quoteKind: true,
  finalityPolicy: true,
  adapterVersion: true,
  abiVersion: true,
  derivationVersion: true,
  tokenAsset: {
    select: {
      chainId: true,
      tokenAddress: true,
    },
  },
  quoteAsset: {
    select: {
      chainId: true,
      tokenAddress: true,
    },
  },
  sourceDeployment: {
    select: {
      protocol: true,
      generation: true,
      factoryAddress: true,
    },
  },
  processingOutcome: {
    select: {
      disposition: true,
      rawLogEvidence: {
        select: {
          chainId: true,
          canonicalStatus: true,
          blockNumber: true,
          blockHash: true,
          transactionHash: true,
          logIndex: true,
          emitterAddress: true,
        },
      },
    },
  },
} as const;

export function normalizeTokenXRayIdentity(input: {
  chainId: unknown;
  tokenAddress: unknown;
}): NormalizedIdentityResult {
  if (
    typeof input.chainId !== "number" ||
    !Number.isSafeInteger(input.chainId) ||
    input.chainId <= 0
  ) {
    return { kind: "invalid_input", reason: "invalid_chain" };
  }

  if (input.chainId !== TOKEN_XRAY_CHAIN_ID) {
    return { kind: "invalid_input", reason: "unsupported_chain" };
  }

  if (typeof input.tokenAddress !== "string" || !isAddress(input.tokenAddress)) {
    return { kind: "invalid_input", reason: "invalid_address" };
  }

  const tokenAddress = getAddress(input.tokenAddress);
  if (tokenAddress === zeroAddress) return { kind: "invalid_input", reason: "invalid_address" };

  return { kind: "valid", identity: { chainId: input.chainId, tokenAddress } };
}

function eligibleLaunchFactWhere(identity: NormalizedIdentity): EligibleLaunchFactQuery["where"] {
  return {
    tokenAsset: {
      is: {
        chainId: identity.chainId,
        tokenAddress: identity.tokenAddress,
      },
    },
    sourceDeployment: {
      is: {
        chainId: identity.chainId,
        factoryAddress: ponsV2Deployment.factory,
        generation: ponsV2Deployment.generation,
      },
    },
    processingOutcome: {
      is: {
        disposition: "verified",
        rawLogEvidence: {
          is: {
            chainId: identity.chainId,
            canonicalStatus: "canonical_at_verification",
          },
        },
      },
    },
    OR: [
      {
        quoteKind: "native",
        quoteAsset: {
          is: null,
        },
      },
      {
        quoteKind: "erc20",
        quoteAsset: {
          is: {
            chainId: identity.chainId,
          },
        },
      },
    ],
  };
}

function isEligibleLaunchFact(fact: EligiblePonsV2LaunchFact): boolean {
  return (
    fact.processingOutcome.disposition === "verified" &&
    fact.processingOutcome.rawLogEvidence.chainId === fact.tokenAsset.chainId &&
    fact.processingOutcome.rawLogEvidence.canonicalStatus === "canonical_at_verification" &&
    ((fact.quoteKind === "native" && fact.quoteAsset === null) ||
      (fact.quoteKind === "erc20" &&
        fact.quoteAsset !== null &&
        fact.quoteAsset.chainId === fact.tokenAsset.chainId))
  );
}

function requiredAddress(value: string): string {
  if (!isAddress(value)) throw new Error("Persisted launch fact contains an invalid address");
  const address = getAddress(value);
  if (address === zeroAddress) throw new Error("Persisted launch fact contains a zero address");
  return address;
}

export function mapTokenXRayDto(fact: EligiblePonsV2LaunchFact): TokenXRayDto {
  if (!isEligibleLaunchFact(fact)) throw new Error("Cannot map an ineligible launch fact");

  const quoteAsset =
    fact.quoteKind === "native"
      ? { kind: "native" as const }
      : {
          kind: "erc20" as const,
          chainId: fact.quoteAsset!.chainId,
          address: requiredAddress(fact.quoteAsset!.tokenAddress),
        };

  return {
    schemaVersion: 1,
    identity: {
      chainId: fact.tokenAsset.chainId,
      address: requiredAddress(fact.tokenAsset.tokenAddress),
    },
    source: {
      protocol: fact.sourceDeployment.protocol,
      generation: fact.sourceDeployment.generation,
      factoryAddress: requiredAddress(fact.sourceDeployment.factoryAddress),
    },
    launch: {
      deployerAddress: requiredAddress(fact.deployerAddress),
      curveAddress: requiredAddress(fact.curveAddress),
      quoteAsset,
    },
    verification: {
      disposition: "verified",
      canonicality: "canonical_at_verification",
      finalityPolicy: fact.finalityPolicy,
      adapterVersion: fact.adapterVersion,
      abiVersion: fact.abiVersion,
      derivationVersion: fact.derivationVersion,
    },
    evidence: {
      blockNumber: fact.processingOutcome.rawLogEvidence.blockNumber.toString(),
      blockHash: fact.processingOutcome.rawLogEvidence.blockHash,
      transactionHash: fact.processingOutcome.rawLogEvidence.transactionHash,
      logIndex: fact.processingOutcome.rawLogEvidence.logIndex,
      emitterAddress: requiredAddress(fact.processingOutcome.rawLogEvidence.emitterAddress),
    },
  };
}

export async function findTokenXRay(
  client: TokenXRayQueryClient,
  input: { chainId: unknown; tokenAddress: unknown },
): Promise<TokenXRayLookupResult> {
  const normalized = normalizeTokenXRayIdentity(input);
  if (normalized.kind !== "valid") return normalized;

  const facts = (
    await client.ponsV2LaunchFact.findMany({
      where: eligibleLaunchFactWhere(normalized.identity),
      select: eligibleLaunchFactSelect,
      take: 2,
    })
  ).filter(isEligibleLaunchFact);

  if (facts.length === 0) return { kind: "not_found" };
  if (facts.length > 1) return { kind: "ambiguous" };

  return { kind: "found", token: mapTokenXRayDto(facts[0]) };
}
