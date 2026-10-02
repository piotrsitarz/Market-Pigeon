import "server-only";

import { ponsV2Deployment } from "@market-pigeon/chain";

import {
  DISCOVERY_PAGE_SIZE,
  mapDiscoveryPage,
  parseDiscoveryCursor,
  type DiscoveryResult,
  type PersistedDiscoveryCandidate,
} from "./discovery";

export type DiscoveryQueryClient = {
  $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
};

/** One statement gives ambiguity resolution and pagination the same database snapshot. */
export async function findDiscovery(
  client: DiscoveryQueryClient,
  input: { cursor?: unknown } = {},
): Promise<DiscoveryResult> {
  const cursor = parseDiscoveryCursor(input.cursor);
  if (cursor.kind !== "valid") return cursor;
  const position = cursor.position;

  try {
    // Window cardinality is for ambiguity, never for total-pages/count presentation.
    // Resolve across the entire eligible set BEFORE applying the keyset predicate.
    const candidates = await client.$queryRaw<PersistedDiscoveryCandidate[]>`
      WITH eligible AS (
        SELECT
          token."chainId", token."tokenAddress",
          lower(token."tokenAddress") COLLATE "C" AS "tokenOrderAddress",
          source."chainId" AS "sourceChainId", source.protocol, source.generation,
          source."factoryAddress", fact."deployerAddress", fact."curveAddress",
          fact."rawPairToken", fact."quoteKind",
          quote."chainId" AS "quoteChainId", quote."tokenAddress" AS "quoteAddress",
          outcome.disposition, evidence."chainId" AS "evidenceChainId",
          evidence."canonicalStatus", evidence."blockNumber", evidence."blockHash",
          evidence."transactionHash", evidence."logIndex", evidence."emitterAddress",
          COUNT(*) OVER (PARTITION BY token."chainId", lower(token."tokenAddress"))
            AS interpretations
        FROM "PonsV2LaunchFact" fact
        JOIN "Asset" token ON token.id = fact."tokenAssetId"
        LEFT JOIN "Asset" quote ON quote.id = fact."quoteAssetId"
        JOIN "SourceDeployment" source ON source.id = fact."sourceDeploymentId"
        JOIN "ProcessingOutcome" outcome ON outcome.id = fact."processingOutcomeId"
        JOIN "ProcessingIdentity" processing ON processing.id = outcome."processingIdentityId"
          AND processing."sourceDeploymentId" = source.id
        JOIN "AbiFragmentSet" abi ON abi.id = processing."abiFragmentSetId"
          AND abi."sourceDeploymentId" = source.id
        JOIN "RawLogEvidence" evidence ON evidence.id = outcome."rawLogEvidenceId"
        WHERE token."chainId" = ${ponsV2Deployment.chainId}
          AND source."chainId" = token."chainId"
          AND source.protocol = ${"pons"}
          AND source.generation = ${ponsV2Deployment.generation}
          AND source."factoryAddress" = ${ponsV2Deployment.factory}
          AND source."descriptorVersion" = ${ponsV2Deployment.adapterVersion}
          AND source."runtimeHash" = ${ponsV2Deployment.runtimeCodeHash}
          AND source."runtimeHashAlgorithm" = ${"keccak256"}
          AND source."runtimeVerifiedBlock" = ${ponsV2Deployment.runtimeVerifiedBlock}
          AND source."runtimeVerifiedHash" = ${ponsV2Deployment.knownLaunch.blockHash}
          AND source."proxyImplementation" IS NULL
          AND source."proxyImplementationHash" IS NULL
          AND abi."liveVerified" = true
          AND fact."adapterVersion" = source."descriptorVersion"
          AND fact."abiVersion" = abi.version
          AND fact."finalityPolicy" = processing."finalityPolicy"
          AND fact."derivationVersion" = processing."derivationSchema"
          AND outcome.disposition = 'verified'
          AND evidence."chainId" = token."chainId"
          AND evidence."canonicalStatus" = 'canonical_at_verification'
          AND evidence."emitterAddress" = source."factoryAddress"
          AND (
            (fact."quoteKind" = 'native' AND fact."quoteAssetId" IS NULL
              AND fact."rawPairToken" = '0x0000000000000000000000000000000000000000')
            OR (fact."quoteKind" = 'erc20' AND quote."chainId" = token."chainId"
              AND lower(quote."tokenAddress") = lower(fact."rawPairToken")
              AND lower(quote."tokenAddress") <> '0x0000000000000000000000000000000000000000')
          )
      )
      SELECT "chainId", "tokenAddress", "sourceChainId", protocol, generation,
        "factoryAddress", "deployerAddress", "curveAddress", "rawPairToken", "quoteKind",
        "quoteChainId", "quoteAddress", disposition, "evidenceChainId", "canonicalStatus",
        "blockNumber", "blockHash", "transactionHash", "logIndex", "emitterAddress"
      FROM eligible
      WHERE interpretations = 1
        AND "tokenOrderAddress" ~ '^0x[0-9a-f]{40}$'
        AND "tokenOrderAddress" <> '0x0000000000000000000000000000000000000000'
        AND "blockNumber" >= 0 AND "logIndex" >= 0
        AND char_length("deployerAddress") <= 42 AND char_length("curveAddress") <= 42
        AND char_length("rawPairToken") <= 42
        AND ("quoteAddress" IS NULL OR char_length("quoteAddress") <= 42)
        AND char_length("blockHash") <= 66 AND char_length("transactionHash") <= 66
        AND (
          ${position === null}
          OR "blockNumber" < ${position?.blockNumber ?? 0n}
          OR ("blockNumber" = ${position?.blockNumber ?? 0n}
            AND "logIndex" < ${position?.logIndex ?? 0})
          OR ("blockNumber" = ${position?.blockNumber ?? 0n}
            AND "logIndex" = ${position?.logIndex ?? 0}
            AND "tokenOrderAddress" > ${position?.tokenAddress ?? ""})
        )
      ORDER BY "blockNumber" DESC, "logIndex" DESC, "tokenOrderAddress" ASC
      LIMIT ${DISCOVERY_PAGE_SIZE + 1}
    `;
    return mapDiscoveryPage(candidates);
  } catch {
    // Never propagate database errors containing private connection details.
    return { kind: "unavailable" };
  }
}

/** Presentation entry point; no Prisma client or persisted record is exported to UI. */
export async function getDiscovery(input: { cursor?: unknown } = {}): Promise<DiscoveryResult> {
  const cursor = parseDiscoveryCursor(input.cursor);
  if (cursor.kind !== "valid") return cursor;
  try {
    const { prisma } = await import("@market-pigeon/db");
    return await findDiscovery(prisma, input);
  } catch {
    return { kind: "unavailable" };
  }
}
