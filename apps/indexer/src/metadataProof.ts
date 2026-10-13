import { randomUUID } from "node:crypto";
import {
  assertPonsV2FactoryRuntime,
  DeterministicContractCallFailure,
  MalformedProviderResultFailure,
  ponsV2Deployment,
  ponsV2Event,
  robinhoodChainIngestionConfirmationPolicy,
  ProofFailure,
  verifyPonsV2Launch,
  type PonsV2LaunchLog,
} from "@market-pigeon/chain";
import {
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  toEventSelector,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";

import { BackfillFailure } from "./backfillCore.js";
import {
  byteData,
  decodeMetadata,
  metadataCandidates,
  MetadataFailure,
  type Getter,
} from "./metadataAbi.js";
import { metadataLimits, type createMetadataRpc } from "./metadataRpc.js";
import { compareRuntime, inspectRuntime } from "./metadataRuntime.js";
export { inspectRuntime } from "./metadataRuntime.js";

/** Safe invocation identity, created before configuration or provider access. */
export function createMetadataDiagnosticContext() {
  return {
    runId: randomUUID(),
    proofVersion: "mp-007a-2",
    chainId: ponsV2Deployment.chainId,
    source: ponsV2Deployment.generation,
    factory: ponsV2Deployment.factory,
    adapterVersion: ponsV2Deployment.adapterVersion,
    providerAlias: "configured-rpc",
    sampleContext: { maxSamples: metadataLimits.maxSamples, startedSamples: 0 },
    rangeContext: {
      comparisonBlockNumber: null as string | null,
      comparisonBlockHash: null as string | null,
    },
  };
}

export type MetadataDiagnosticContext = ReturnType<typeof createMetadataDiagnosticContext>;

function metadataFailureStage(code: string): string {
  return [
    "RUN_DEADLINE_EXCEEDED",
    "RPC_ATTEMPT_LIMIT_EXCEEDED",
    "RPC_OPERATION_LIMIT_EXCEEDED",
    "RPC_METHOD_FORBIDDEN",
    "RPC_REQUEST_FAILED",
    "RPC_TIMEOUT",
    "RPC_RATE_LIMITED",
    "RPC_JSONRPC_DETERMINISTIC",
    "RPC_RESPONSE_TOO_LARGE",
    "RPC_CONTENT_ENCODING_UNSUPPORTED",
    "RPC_PROVENANCE_INVALID",
    "RETURN_HEX_INVALID",
    "ARCHIVE_STATE_UNAVAILABLE",
  ].includes(code)
    ? "rpc"
    : "metadata_proof";
}

// MP-002A immutable anchor + two specific MP-006C reviewed single-launch records.
// MP-006C supplied the block/log coordinates. The bounded 2026-10-11 proof
// resolved and reverified their complete identities; retained below for replay.
// Original token runtime hashes are observation pins, NOT source/semantic trust.
export const metadataSampleAnchors = [
  {
    ...ponsV2Deployment.knownLaunch,
    token: getAddress("0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B"),
    observedTokenRuntimeHash: "0x2974dcc959078eb17197774b50632dc14aa6ff7aaedb2c06eef8fecc9a5bfd52",
  },
  {
    blockNumber: 67_363_588n,
    logIndex: 4,
    blockHash: "0x13852472b7e071293a6b7026a5a371d76a32f06d66542ee59e3ceed2653c8966",
    transactionHash: "0xeba6d2b8d7a84412306e76f2639abeebf82f48666e4b350bb844f09c9fce7dc0",
    token: getAddress("0x1bD5077c02e378403FDeF0B4c98C5d32763bFb6B"),
    observedTokenRuntimeHash: "0xb400bfa948cb686666d40acd0994b2147197009679b31d3431fabe027595d0b3",
  },
  {
    blockNumber: 67_363_547n,
    logIndex: 6,
    blockHash: "0x61da2a0f5c68bbead25e6b429415a2eb98de67010ff21907c7e44d676d002376",
    transactionHash: "0xb74d40effb01ad4dccea69ab18d24eba5a5c5bb5c459291e218b3556ca8851b7",
    token: getAddress("0x66d98C41FA0c977dB9B947485a2FAF6bc542936a"),
    observedTokenRuntimeHash: "0xe0fb6cbbdf03162ca1f044bb4d294b20a122b75aca26107a09b081a16950e5d9",
  },
] as const;

export function metadataFailureCode(error: unknown): string {
  if (
    error instanceof MetadataFailure ||
    error instanceof BackfillFailure ||
    error instanceof ProofFailure
  )
    return error.code;
  if (error instanceof DeterministicContractCallFailure)
    return error.kind === "zero_data" ? "GETTER_ZERO_DATA" : "GETTER_REVERTED";
  if (error instanceof MalformedProviderResultFailure) return "RETURN_HEX_INVALID";
  // viem may wrap the payload-free transport failure. Never read provider text.
  if (error && typeof error === "object" && "cause" in error) {
    let current: unknown = error;
    for (let depth = 0; depth < 8 && current && typeof current === "object"; depth++) {
      if (
        current instanceof MetadataFailure ||
        current instanceof BackfillFailure ||
        current instanceof ProofFailure ||
        current instanceof DeterministicContractCallFailure ||
        current instanceof MalformedProviderResultFailure
      )
        return metadataFailureCode(current);
      current = (current as { cause?: unknown }).cause;
    }
  }
  return "PROOF_INTERNAL_FAILURE";
}

const hashPattern = /^0x[0-9a-fA-F]{64}$/;
const launchEventSignature = toEventSelector(ponsV2Event);
function quantity(value: unknown): bigint {
  if (
    typeof value !== "string" ||
    !/^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/.test(value) ||
    value.length > 18
  )
    throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  return BigInt(value);
}

type Rpc = ReturnType<typeof createMetadataRpc>;
type Anchor = {
  blockNumber: bigint;
  logIndex: number;
  blockHash?: string;
  transactionHash?: string;
  token?: Address;
};
type GetterObservation = {
  getter: Getter;
  status: string;
  code?: string;
  decoded?: ReturnType<typeof decodeMetadata>;
};
type Snapshot = {
  blockNumber: string;
  blockHash: string;
  canonicality: string;
  tokenRuntimeHash?: Hex;
  runtimeAnalysis?: ReturnType<typeof inspectRuntime>;
  getters: GetterObservation[];
  consistency: string[];
};

async function header(rpc: Rpc, blockNumber: bigint, expected?: string): Promise<string> {
  if (expected !== undefined && (typeof expected !== "string" || !hashPattern.test(expected)))
    throw new MetadataFailure("CANONICAL_ANCHOR_INVALID");
  const value = await rpc.request("eth_getBlockByNumber", [toHex(blockNumber), false]);
  if (!value || typeof value !== "object") throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  const item = value as { number?: unknown; hash?: unknown };
  if (
    quantity(item.number) !== blockNumber ||
    typeof item.hash !== "string" ||
    !hashPattern.test(item.hash)
  )
    throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  if (expected && item.hash.toLowerCase() !== expected.toLowerCase())
    throw new MetadataFailure("CANONICALITY_MISMATCH");
  return item.hash.toLowerCase();
}

async function resolveLaunch(
  rpc: Rpc,
  anchor: Anchor,
  blockHash: string,
): Promise<PonsV2LaunchLog> {
  if (
    anchor.transactionHash !== undefined &&
    (typeof anchor.transactionHash !== "string" || !hashPattern.test(anchor.transactionHash))
  )
    throw new MetadataFailure("CANONICAL_ANCHOR_INVALID");
  const logs = await rpc.request("eth_getLogs", [
    {
      address: ponsV2Deployment.factory,
      fromBlock: toHex(anchor.blockNumber),
      toBlock: toHex(anchor.blockNumber),
      topics: [launchEventSignature],
    },
  ]);
  if (!Array.isArray(logs)) throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  if (logs.length !== 1 || logs.length > rpc.limits.maxLogsPerBlock)
    throw new MetadataFailure("REVIEWED_SAMPLE_UNAVAILABLE");
  const value: unknown = logs[0];
  if (!value || typeof value !== "object") throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  const log = value as Record<string, unknown>;
  if (
    quantity(log.blockNumber) !== anchor.blockNumber ||
    typeof log.blockHash !== "string" ||
    !hashPattern.test(log.blockHash) ||
    log.blockHash.toLowerCase() !== blockHash ||
    typeof log.transactionHash !== "string" ||
    !hashPattern.test(log.transactionHash) ||
    quantity(log.logIndex) !== BigInt(anchor.logIndex) ||
    log.removed !== false ||
    typeof log.address !== "string" ||
    !/^0x[0-9a-fA-F]{40}$/.test(log.address) ||
    log.address.toLowerCase() !== ponsV2Deployment.factory.toLowerCase() ||
    !Array.isArray(log.topics) ||
    log.topics.length !== 4 ||
    log.topics.some((topic: unknown) => typeof topic !== "string" || !hashPattern.test(topic)) ||
    log.topics[0].toLowerCase() !== launchEventSignature ||
    typeof log.data !== "string" ||
    !/^0x[0-9a-fA-F]{192}$/.test(log.data)
  )
    throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  if (
    anchor.transactionHash &&
    log.transactionHash.toLowerCase() !== anchor.transactionHash.toLowerCase()
  )
    throw new MetadataFailure("RPC_PROVENANCE_INVALID");
  return {
    address: ponsV2Deployment.factory,
    blockNumber: anchor.blockNumber,
    blockHash: blockHash as Hex,
    transactionHash: log.transactionHash.toLowerCase() as Hex,
    logIndex: anchor.logIndex,
    topics: log.topics.map((topic: string) => topic.toLowerCase() as Hex),
    data: log.data as Hex,
  };
}

const terminalCodes = new Set([
  "RUN_DEADLINE_EXCEEDED",
  "RPC_ATTEMPT_LIMIT_EXCEEDED",
  "RPC_OPERATION_LIMIT_EXCEEDED",
  "RPC_RESPONSE_TOO_LARGE",
  "RPC_CONTENT_ENCODING_UNSUPPORTED",
]);
async function snapshot(
  rpc: Rpc,
  token: Address,
  blockNumber: bigint,
  blockHash: string,
  relationships: Record<string, Address>,
  observedTokenRuntimeHash: string,
  retainRuntime?: (code: Hex) => void,
): Promise<Snapshot> {
  const result: Snapshot = {
    blockNumber: blockNumber.toString(),
    blockHash,
    canonicality: "pending",
    getters: [],
    consistency: [],
  };
  try {
    await header(rpc, blockNumber, blockHash);
    const factoryCode = await rpc.client.getCode({
      address: ponsV2Deployment.factory,
      blockNumber,
    });
    assertPonsV2FactoryRuntime(factoryCode, blockNumber);
    const returnedTokenCode = await rpc.client.getCode({ address: token, blockNumber });
    if (returnedTokenCode === undefined) throw new MetadataFailure("CONTRACT_CODE_MISSING");
    const tokenCode = byteData(returnedTokenCode, 32_768);
    if (tokenCode === "0x") throw new MetadataFailure("CONTRACT_CODE_MISSING");
    result.tokenRuntimeHash = keccak256(tokenCode);
    if (result.tokenRuntimeHash !== observedTokenRuntimeHash)
      throw new MetadataFailure("TOKEN_RUNTIME_OBSERVATION_MISMATCH");
    result.runtimeAnalysis = inspectRuntime(tokenCode, relationships);
    for (const getter of Object.keys(metadataCandidates) as Getter[]) {
      try {
        const raw = await rpc.request("eth_call", [
          {
            to: token,
            data: encodeFunctionData({
              abi: parseAbi([metadataCandidates[getter]]),
              functionName: getter,
            }),
          },
          toHex(blockNumber),
        ]);
        const decoded = decodeMetadata(getter, raw);
        if (
          getter in relationships &&
          (typeof decoded.value !== "string" ||
            decoded.value.toLowerCase() !== relationships[getter]!.toLowerCase() ||
            decoded.value === zeroAddress)
        )
          throw new MetadataFailure("TOKEN_RELATIONSHIP_MISMATCH");
        if (getter === "getTokenInfo") {
          const info = decoded.value as readonly unknown[];
          if (
            typeof info[0] !== "string" ||
            info[0].toLowerCase() !== relationships.deployer!.toLowerCase()
          )
            throw new MetadataFailure("TOKEN_RELATIONSHIP_MISMATCH");
        }
        result.getters.push({ getter, status: "observed_live_candidate_shape", decoded });
      } catch (error) {
        const code = metadataFailureCode(error);
        result.getters.push({ getter, status: "failed_or_unavailable", code });
        if (code === "TOKEN_RELATIONSHIP_MISMATCH" || terminalCodes.has(code)) throw error;
      }
    }
    const values = Object.fromEntries(
      result.getters
        .filter((item) => item.decoded)
        .map((item) => [item.getter, item.decoded!.value]),
    );
    const info = values.getTokenInfo as readonly unknown[] | undefined;
    if (info) {
      for (const [getter, value] of [
        ["logo", info[1]],
        ["description", info[2]],
        ["socials", Object.values(info[3] as object)],
      ] as const) {
        if (!(getter in values)) result.consistency.push(`${getter}:unavailable`);
        else if (JSON.stringify(values[getter]) !== JSON.stringify(value))
          result.consistency.push(`${getter}:mismatch`);
        else result.consistency.push(`${getter}:equal`);
      }
    } else result.consistency.push("getTokenInfo:unavailable");
    await header(rpc, blockNumber, blockHash);
    result.canonicality = "header_verified_before_and_after";
    retainRuntime?.(tokenCode);
  } catch (error) {
    result.canonicality = metadataFailureCode(error);
    if (terminalCodes.has(result.canonicality))
      throw Object.assign(error as object, { partialSnapshot: result });
  }
  return result;
}

export async function runMetadataProof(
  rpc: Rpc,
  comparisonAnchor?: { blockNumber: bigint; blockHash: string },
  context: MetadataDiagnosticContext = createMetadataDiagnosticContext(),
) {
  const samples: {
    anchor: { blockNumber: string; logIndex: number };
    token?: Address;
    curve?: Address;
    deployer?: Address;
    transactionHash?: Hex;
    launchBlockHash?: string;
    sourceStatus: string;
    code?: string;
    snapshots: Snapshot[];
    runtimeMs: number;
    immutability: string;
    comparison?: string;
    logicalOperations: number;
  }[] = [];
  const runtimes = new Map<Address, { code: Hex; relationships: Record<string, Address> }>();
  const report = {
    ...context,
    executionStatus: "failed",
    executionCode: "LIVE_EVIDENCE_INCOMPLETE",
    interfaceEvidenceStatus: "incomplete_required_observations",
    stage: "metadata_proof",
    retryable: false,
    trustClasses: [
      "canonical_onchain_fact",
      "protocol_source_fact",
      "creator_declared_onchain_metadata",
    ],
    limits: rpc.limits,
    selectedSamples: metadataSampleAnchors.length,
    successfullyProcessed: 0,
    completeCandidateInterfaceObservations: 0,
    metadataFailures: 0,
    sourceOrCanonicalityFailures: 0,
    liveRecommendation: "NO-GO",
    code: "TOKEN_RUNTIME_SOURCE_UNREVIEWED",
    samples,
    metrics: rpc.metrics,
    runtimeComparison: "unavailable",
    runtimeDifferences: [] as ReturnType<typeof compareRuntime>[],
    relationshipMaskedRuntimeComparison: "unavailable",
    estimatedLogicalOperationsPerCompleteCandidateToken: null as number | null,
    estimateIncludesSourceVerification: true,
    billingStatement: "Provider billing consumption: not measurable from available evidence.",
    archiveSupport: "not_assessed_no_latest_substitution",
  };
  try {
    if (quantity(await rpc.request("eth_chainId")) !== 4663n)
      throw new MetadataFailure("CHAIN_ID_MISMATCH");
    const height = quantity(await rpc.request("eth_blockNumber"));
    const confirmedBlock = height - robinhoodChainIngestionConfirmationPolicy.confirmationDepth;
    const laterBlock = comparisonAnchor?.blockNumber ?? confirmedBlock;
    if (laterBlock > confirmedBlock) throw new MetadataFailure("RANGE_NOT_CONFIRMED");
    if (laterBlock <= ponsV2Deployment.knownLaunch.blockNumber)
      throw new MetadataFailure("RANGE_NOT_CONFIRMED");
    report.rangeContext.comparisonBlockNumber = laterBlock.toString();
    const laterHash = await header(rpc, laterBlock, comparisonAnchor?.blockHash);
    report.rangeContext.comparisonBlockHash = laterHash;
    const tokens = new Set<string>();
    for (const anchor of metadataSampleAnchors) {
      const startedAt = rpc.now();
      const operationsBefore = rpc.metrics.logicalOperations;
      const sample: (typeof samples)[number] = {
        anchor: { blockNumber: anchor.blockNumber.toString(), logIndex: anchor.logIndex },
        sourceStatus: "blocked",
        snapshots: [],
        runtimeMs: 0,
        immutability: "unsupported_implementation",
        logicalOperations: 0,
      };
      samples.push(sample);
      report.sampleContext.startedSamples = samples.length;
      try {
        const launchHash = await header(
          rpc,
          anchor.blockNumber,
          "blockHash" in anchor ? anchor.blockHash : undefined,
        );
        const log = await resolveLaunch(rpc, anchor, launchHash);
        const verified = await verifyPonsV2Launch(rpc.client, log, anchor.blockNumber);
        if ("token" in anchor && verified.token !== anchor.token)
          throw new MetadataFailure("TOKEN_RELATIONSHIP_MISMATCH");
        if (tokens.has(verified.token.toLowerCase()))
          throw new MetadataFailure("SAMPLE_IDENTITY_DUPLICATE");
        tokens.add(verified.token.toLowerCase());
        sample.token = verified.token;
        sample.curve = verified.curve;
        sample.deployer = verified.deployer;
        sample.transactionHash = log.transactionHash;
        sample.launchBlockHash = launchHash;
        await header(rpc, anchor.blockNumber, launchHash);
        sample.sourceStatus = "canonical_launch_reverified_metadata_independent";
        const relationships = {
          deployer: verified.deployer,
          curve: verified.curve,
          launchFactory: ponsV2Deployment.factory,
        };
        sample.snapshots.push(
          await snapshot(
            rpc,
            verified.token,
            anchor.blockNumber,
            launchHash,
            relationships,
            anchor.observedTokenRuntimeHash,
            (code) => runtimes.set(verified.token, { code, relationships }),
          ),
        );
        // Revalidate reviewed factory/curve relationships at the later observation.
        await verifyPonsV2Launch(rpc.client, log, laterBlock);
        sample.snapshots.push(
          await snapshot(
            rpc,
            verified.token,
            laterBlock,
            laterHash,
            relationships,
            anchor.observedTokenRuntimeHash,
          ),
        );
        const [historical, later] = sample.snapshots;
        if (
          historical?.canonicality === "header_verified_before_and_after" &&
          later?.canonicality === "header_verified_before_and_after"
        ) {
          sample.comparison =
            JSON.stringify(historical.getters.map((item) => item.decoded?.rawHash ?? item.code)) ===
            JSON.stringify(later.getters.map((item) => item.decoded?.rawHash ?? item.code))
              ? "equal_sampled_observations_not_immutability"
              : "sampled_observations_differ";
          report.successfullyProcessed++;
          if (
            sample.snapshots.every(
              (item) =>
                item.getters.every((getter) => getter.decoded) &&
                !item.consistency.some((check) => check.endsWith(":mismatch")),
            )
          )
            report.completeCandidateInterfaceObservations++;
          if (historical.tokenRuntimeHash !== later.tokenRuntimeHash) {
            sample.code = "TOKEN_RUNTIME_CHANGED";
            sample.immutability = "unsupported_implementation";
          }
        } else
          sample.code =
            sample.snapshots.find(
              (item) => item.canonicality !== "header_verified_before_and_after",
            )?.canonicality ?? "OBSERVATION_SOURCE_OR_CANONICALITY_BLOCKED";
        if (!sample.code) sample.immutability = "inconclusive";
      } catch (error) {
        sample.code = metadataFailureCode(error);
        if (error && typeof error === "object" && "partialSnapshot" in error)
          sample.snapshots.push(error.partialSnapshot as Snapshot);
        if (terminalCodes.has(sample.code)) throw error;
      } finally {
        sample.runtimeMs = rpc.now() - startedAt;
        sample.logicalOperations = rpc.metrics.logicalOperations - operationsBefore;
      }
    }
    const getterSuccess = samples.some(
      (sample) =>
        sample.snapshots[0]?.blockNumber === sample.anchor.blockNumber &&
        sample.snapshots[0].getters.some((getter) => getter.decoded),
    );
    report.archiveSupport = getterSuccess
      ? "historical_observations_available_see_individual_failures"
      : "unavailable_or_inconclusive_no_latest_substitution";
    if (!report.successfullyProcessed) report.code = "LIVE_EVIDENCE_INSUFFICIENT";
    const complete = samples.filter(
      (sample) =>
        sample.comparison &&
        sample.snapshots.every(
          (item) =>
            item.getters.every((getter) => getter.decoded) &&
            !item.consistency.some((check) => check.endsWith(":mismatch")),
        ),
    );
    if (complete.length)
      report.estimatedLogicalOperationsPerCompleteCandidateToken =
        complete.reduce((total, sample) => total + sample.logicalOperations, 0) / complete.length;
  } catch (error) {
    report.code = metadataFailureCode(error);
    report.executionCode = report.code;
  }
  rpc.metrics.wallClockMs = rpc.now() - rpc.startedAt;
  report.metadataFailures = samples.reduce(
    (total, sample) =>
      total +
      sample.snapshots.reduce(
        (count, item) => count + item.getters.filter((getter) => getter.code).length,
        0,
      ),
    0,
  );
  report.sourceOrCanonicalityFailures = samples.filter(
    (sample) =>
      sample.code ||
      sample.snapshots.some((item) => item.canonicality !== "header_verified_before_and_after"),
  ).length;
  // Expected negative getter findings are valid proof outcomes. Missing source,
  // canonicality, transport/archive failures, or incomplete observations are not.
  const expectedNegativeGetterCodes = new Set([
    "GETTER_ZERO_DATA",
    "GETTER_REVERTED",
    "RETURN_TOO_LARGE",
    "STRING_TOO_LARGE",
    "ABI_LAYOUT_INVALID",
    "STRING_UTF8_INVALID",
  ]);
  const failure =
    samples.find((sample) => sample.code)?.code ??
    samples
      .flatMap((sample) => sample.snapshots.flatMap((item) => item.getters))
      .find((getter) => getter.code && !expectedNegativeGetterCodes.has(getter.code))?.code;
  const structurallyComplete =
    samples.length === metadataSampleAnchors.length &&
    samples.every(
      (sample) =>
        sample.sourceStatus === "canonical_launch_reverified_metadata_independent" &&
        sample.snapshots.length === 2 &&
        sample.snapshots.every(
          (item) =>
            item.canonicality === "header_verified_before_and_after" &&
            item.getters.length === Object.keys(metadataCandidates).length &&
            new Set(item.getters.map((getter) => getter.getter)).size ===
              Object.keys(metadataCandidates).length,
        ),
    );
  if (report.executionCode === "LIVE_EVIDENCE_INCOMPLETE") {
    report.executionCode =
      failure ?? (structurallyComplete ? "PROOF_COMPLETED" : "LIVE_EVIDENCE_INCOMPLETE");
    if (!failure && structurallyComplete) report.executionStatus = "succeeded";
  }
  if (report.executionStatus === "succeeded")
    report.interfaceEvidenceStatus =
      report.completeCandidateInterfaceObservations === metadataSampleAnchors.length
        ? "complete_candidate_observations"
        : "complete_with_negative_interface_findings";
  else {
    report.liveRecommendation = "BLOCKED";
    report.stage = metadataFailureStage(report.executionCode);
  }
  // Compare one launch-block runtime per reviewed token, only after the entire
  // canonical population is complete. Partial evidence remains in snapshots.
  if (
    report.executionStatus === "succeeded" &&
    structurallyComplete &&
    new Set(samples.map((sample) => sample.token)).size === metadataSampleAnchors.length &&
    new Set(
      samples.map(
        (sample) => `${sample.launchBlockHash}:${sample.transactionHash}:${sample.anchor.logIndex}`,
      ),
    ).size === metadataSampleAnchors.length &&
    samples.every((sample, index) => {
      const anchor = metadataSampleAnchors[index]!;
      const historical = sample.snapshots[0]!;
      return (
        sample.token === anchor.token &&
        sample.transactionHash === anchor.transactionHash &&
        sample.launchBlockHash === anchor.blockHash &&
        sample.anchor.blockNumber === anchor.blockNumber.toString() &&
        sample.anchor.logIndex === anchor.logIndex &&
        historical.blockNumber === sample.anchor.blockNumber &&
        historical.blockHash === sample.launchBlockHash &&
        typeof historical.tokenRuntimeHash === "string" &&
        hashPattern.test(historical.tokenRuntimeHash) &&
        historical.runtimeAnalysis?.originalRuntimeHash === historical.tokenRuntimeHash &&
        runtimes.has(sample.token)
      );
    })
  ) {
    const historical = samples.map((sample) => sample.snapshots[0]!);
    report.runtimeComparison =
      new Set(historical.map((item) => item.tokenRuntimeHash)).size === 1
        ? "equal_observed_bytes_semantics_unreviewed"
        : "different_observed_bytes_requires_implementation_or_immutable_reference_review";
    if (
      historical.every(
        (item) =>
          typeof item.runtimeAnalysis?.relationshipMaskedHash === "string" &&
          hashPattern.test(item.runtimeAnalysis.relationshipMaskedHash) &&
          Array.isArray(item.runtimeAnalysis.relationshipPush32References),
      )
    ) {
      report.relationshipMaskedRuntimeComparison =
        new Set(historical.map((item) => item.runtimeAnalysis!.relationshipMaskedHash)).size === 1
          ? "equal_after_masking_only_verified_relationship_push32_words_not_source_equivalence"
          : "differences_beyond_verified_relationship_words_require_review";
      const layouts = historical.map((item) =>
        JSON.stringify(item.runtimeAnalysis!.relationshipPush32References),
      );
      if (new Set(layouts).size > 1)
        report.relationshipMaskedRuntimeComparison = "relationship_layout_differs_not_comparable";
      const population = samples.map((sample) => runtimes.get(sample.token!)!);
      const baseline = population[0]!;
      report.runtimeDifferences = population
        .slice(1)
        .map((item) =>
          compareRuntime(baseline.code, baseline.relationships, item.code, item.relationships),
        );
    }
  }
  return report;
}

export function formatMetadataReport(
  report: Record<string, unknown>,
  maxBytes: number = metadataLimits.maxOutputBytes,
): string {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 128 || maxBytes > metadataLimits.maxOutputBytes)
    throw new MetadataFailure("CONFIG_INVALID");
  const json = JSON.stringify({ ...report, outputStatus: report.outputStatus ?? "complete" });
  // Escape display controls, bidi and all non-ASCII without changing evidence.
  const escaped = json.replace(
    /[\u007f-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  if (Buffer.byteLength(escaped) > maxBytes) {
    // Keep per-getter hashes, sizes, errors and provenance when decoded values
    // exceed the diagnostic cap. Original evidence is never normalized.
    const compact = JSON.stringify(
      { ...report, outputStatus: "decoded_values_omitted" },
      (key, value: unknown) => (key === "value" ? { omittedForOutputBound: true } : value),
    );
    const bounded = compact.replace(
      /[\u007f-\uffff]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
    if (Buffer.byteLength(bounded) <= maxBytes) return bounded;
    return JSON.stringify({
      executionStatus: "failed",
      executionCode: "DIAGNOSTIC_LIMIT_EXCEEDED",
      outputStatus: "failed",
      liveRecommendation: "NO-GO",
    });
  }
  return escaped;
}
