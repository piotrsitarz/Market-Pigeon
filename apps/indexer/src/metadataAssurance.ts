import {
  canonicalInput,
  canonicalJson,
  contentIdentity,
  contract,
  freezeContract,
  hashValue,
  identifier,
  list,
  METADATA_LIMITS,
  record,
  requireContract,
  type ContractResult,
} from "./metadataContracts.js";

export const metadataFieldPolicies = freezeContract({
  name: { maxBytes: "128", text: "plain-no-controls" },
  symbol: { maxBytes: "64", text: "plain-no-controls" },
  description: { maxBytes: "2048", text: "plain-description-lf-tab" },
  logoReference: { maxBytes: "1024", text: "inert-reference" },
  twitter: { maxBytes: "1024", text: "inert-reference" },
  telegram: { maxBytes: "1024", text: "inert-reference" },
  discord: { maxBytes: "1024", text: "inert-reference" },
  website: { maxBytes: "1024", text: "inert-reference" },
  farcaster: { maxBytes: "1024", text: "inert-reference" },
} as const);
export type MetadataField = keyof typeof metadataFieldPolicies;
export const metadataFields = Object.freeze(Object.keys(metadataFieldPolicies) as MetadataField[]);

/** Contract semantics, not an implemented transaction protocol or approval. */
export const metadataB2Policy = freezeContract({
  eligibility: "exact-source-processing-abi-and-unique-launch-v1",
  incidentCoverage: "finite-atomic-state-holds-external-boundary-proof-required-v1",
  persistence: "metadata-historical-observation-v1",
  snapshotSchema: "metadata-snapshot-v1",
  stateFencing: "same-state-lock-serializable-generation-revision-ordinal-v1",
  reconciliation: "atomic-empty-slot-prior-confirmation-restoration-v1",
  reuse: "fresh-primary-confirmed-contributors-all-persisted-vetoes-v1",
  operationKey: "initial-v1",
  acquisitionPasses: "3",
  canonicality: "numeric-block-single-provider-opening-closing-all-contributors-v1",
  finalityPolicy: "robinhood-confirmation-depth-1",
  confirmationDepth: "20",
  closingAdmissionMs: "5000",
  leaseMaxMs: "215000",
  transactionAttempts: "6",
  sqlDispatches: "96",
  ordinaryReserveMs: "20000",
  terminalReserveMs: "5000",
} as const);

export const metadataDecoderContract = freezeContract({
  layout: "canonical-whole-layout-before-field-utf8-v1",
  deployer: "canonical-zero-or-wrong-deployer-blocks-all-new-token-values-v1",
  fieldIsolation: "only-after-valid-layout-and-expected-deployer-v1",
  trust: "creator-declared-no-ownership-or-url-fetch-v1",
  unicode: "fatal-utf8-preserve-bom-no-normalization-no-nul-controls-bidi-v1",
  failure: "deterministic-terminal-explicit-transient-only-v1",
  returnBytes: "16384",
  logicalOperations: "26",
  physicalAttempts: "52",
  requestTimeoutMs: "2900",
  responseBytes: "262144",
  runtimeMs: "210000",
  fieldPolicies: metadataFieldPolicies,
} as const);

export type MetadataAssurancePayload = Readonly<{
  version: "metadata-assurance-v1";
  serialization: "ascii-keys-utf8-decimal-strings-v1";
  purpose: "synthetic-test" | "reviewed-acquisition";
  capability: "token-metadata";
  runtime: {
    id: string;
    fingerprint: string;
    hashAlgorithm: "keccak256";
    serialization: "declared-property-order-json-v1";
    matcherVersion: string;
  };
  metadataAbi: { id: string; fingerprint: string; signatures: string[] };
  b2: typeof metadataB2Policy;
  b3: {
    decoderVersion: string;
    decoderImplementationHash: string;
    policy: typeof metadataDecoderContract;
  };
}>;

export type CanonicalMetadataAssurance = Readonly<{
  assuranceId: string;
  payload: MetadataAssurancePayload;
  payloadJson: string;
  authority: "supplied-content-only";
}>;

/** Strict structural/content identity only. No production policy is approved. */
export function validateMetadataAssurance(
  input: unknown,
): ContractResult<CanonicalMetadataAssurance> {
  return contract(() => {
    const envelope = record(input, ["assuranceId", "payload"]);
    const { value, json } = canonicalInput(envelope.payload, METADATA_LIMITS.assuranceBytes);
    const p = record(value, [
      "version",
      "serialization",
      "purpose",
      "capability",
      "runtime",
      "metadataAbi",
      "b2",
      "b3",
    ]);
    requireContract(
      p.version === "metadata-assurance-v1" &&
        p.serialization === "ascii-keys-utf8-decimal-strings-v1" &&
        p.capability === "token-metadata" &&
        ["synthetic-test", "reviewed-acquisition"].includes(String(p.purpose)),
      "ASSURANCE_INVALID",
    );
    const runtime = record(p.runtime, [
      "id",
      "fingerprint",
      "hashAlgorithm",
      "serialization",
      "matcherVersion",
    ]);
    identifier(runtime.id);
    identifier(runtime.matcherVersion);
    hashValue(runtime.fingerprint);
    requireContract(
      runtime.hashAlgorithm === "keccak256" &&
        runtime.serialization === "declared-property-order-json-v1",
      "ASSURANCE_INVALID",
    );
    const abi = record(p.metadataAbi, ["id", "fingerprint", "signatures"]);
    identifier(abi.id);
    hashValue(abi.fingerprint);
    const signatures = list(abi.signatures, 3);
    requireContract(
      signatures.length === 3 &&
        signatures.every((s) => typeof s === "string" && s.length > 0 && s.length <= 1024),
      "ASSURANCE_INVALID",
    );
    requireContract(
      canonicalJson(p.b2, 8192) === canonicalJson(metadataB2Policy, 8192),
      "ASSURANCE_INVALID",
    );
    const b3 = record(p.b3, ["decoderVersion", "decoderImplementationHash", "policy"]);
    identifier(b3.decoderVersion);
    hashValue(b3.decoderImplementationHash);
    requireContract(
      canonicalJson(b3.policy, 8192) === canonicalJson(metadataDecoderContract, 8192),
      "ASSURANCE_INVALID",
    );
    if (p.purpose === "synthetic-test")
      requireContract(String(b3.decoderVersion).startsWith("synthetic-"), "ASSURANCE_INVALID");
    const assuranceId = hashValue(envelope.assuranceId);
    requireContract(assuranceId === contentIdentity("assurance", json), "ASSURANCE_HASH_MISMATCH");
    return freezeContract({
      assuranceId,
      payload: value as MetadataAssurancePayload,
      payloadJson: json,
      authority: "supplied-content-only" as const,
    });
  });
}

export function compareMetadataAssurance(
  persisted: unknown,
  expected: CanonicalMetadataAssurance,
): ContractResult<CanonicalMetadataAssurance> {
  return contract(() => {
    const envelope = record(persisted, ["assuranceId", "payload"]);
    const canonical = canonicalInput(envelope.payload, METADATA_LIMITS.assuranceBytes);
    // Compare full bytes even if supplied hashes agree.
    requireContract(
      envelope.assuranceId === expected.assuranceId && canonical.json === expected.payloadJson,
      "ASSURANCE_CONFLICT",
    );
    const actual = validateMetadataAssurance(persisted);
    requireContract(
      actual.kind === "valid",
      actual.kind === "rejected" ? actual.code : "ASSURANCE_INVALID",
    );
    return actual.value;
  });
}

/** Deliberately no production allowlist, injected approval flag or default test mode. */
export function requireAssurancePurpose(
  assurance: CanonicalMetadataAssurance,
  purpose: "production" | "synthetic-test",
): void {
  requireContract(
    purpose === "synthetic-test" && assurance.payload.purpose === "synthetic-test",
    "ASSURANCE_NOT_APPROVED",
  );
}
