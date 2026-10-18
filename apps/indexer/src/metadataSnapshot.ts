import { keccak256, toHex } from "viem";
import {
  addressValue,
  canonicalInput,
  canonicalJson,
  contentIdentity,
  contract,
  decimal,
  freezeContract,
  hashValue,
  identifier,
  list,
  METADATA_LIMITS,
  record,
  requireContract,
  textValue,
  timestamp,
  uuid,
  type ContractResult,
} from "./metadataContracts.js";
import {
  metadataFieldPolicies,
  metadataFields,
  requireAssurancePurpose,
  validateMetadataAssurance,
  type CanonicalMetadataAssurance,
  type MetadataField,
} from "./metadataAssurance.js";
import type { ValidatedLaunchInterpretation } from "./ponsV2MetadataEligibility.js";

export type SnapshotValidationContext = Readonly<{
  purpose: "production" | "synthetic-test";
  stateId: string;
  acquisitionOrdinal: string;
  producingRunId: string;
  producingGeneration: string;
  assurance: CanonicalMetadataAssurance;
  launch: ValidatedLaunchInterpretation;
  expectedRuntimeHash: string;
  historicalSnapshots: readonly CanonicalMetadataSnapshot[];
}>;

export type CanonicalMetadataSnapshot = Readonly<{
  contentHash: string;
  payloadJson: string;
  authority: "supplied-content-only";
}>;

const getterKeys = ["name", "symbol", "getTokenInfo"] as const;
const transientReasons = ["transport_timeout", "transport_rate_limited", "transport_unavailable"];
const fieldReasons = ["field_utf8_invalid", "field_too_large", "field_text_invalid"];

function getterFor(field: MetadataField): (typeof getterKeys)[number] {
  return field === "name" || field === "symbol" ? field : "getTokenInfo";
}

function observedBytes(value: unknown, max: bigint, allowNull: boolean): bigint | null {
  if (allowNull && value === null) return null;
  return decimal(value, max);
}

function validateHeader(input: unknown, number: string, hash: string): string {
  const h = record(input, ["blockNumber", "blockHash", "parentHash", "stateRoot"]);
  requireContract(h.blockNumber === number && h.blockHash === hash, "ANCHOR_CONTRADICTION");
  hashValue(h.blockHash);
  hashValue(h.parentHash);
  hashValue(h.stateRoot);
  return canonicalJson(h, 1024);
}

/** Validates supplied observation content. Does not decode return bytes or persist. */
export function validateMetadataSnapshot(
  input: unknown,
  context: SnapshotValidationContext,
): ContractResult<CanonicalMetadataSnapshot> {
  return contract(() => {
    const envelope = record(input, ["contentHash", "payload"]);
    const { value, json } = canonicalInput(envelope.payload, METADATA_LIMITS.snapshotBytes);
    const p = record(value, [
      "version",
      "snapshotId",
      "stateId",
      "assetId",
      "eligibilityOutcomeId",
      "assuranceId",
      "acquisitionOrdinal",
      "producingRunId",
      "producingGeneration",
      "eligibilityReceiptHash",
      "observation",
      "acquisition",
      "getters",
      "fields",
    ]);
    identifier(p.snapshotId);
    identifier(p.stateId);
    identifier(p.assetId);
    identifier(p.eligibilityOutcomeId);
    const ordinal = decimal(p.acquisitionOrdinal, 3n);
    const generation = decimal(p.producingGeneration);
    requireContract(ordinal >= 1n && generation >= ordinal, "SNAPSHOT_INVALID");
    uuid(p.producingRunId);
    requireContract(
      p.version === "metadata-snapshot-v1" &&
        p.stateId === context.stateId &&
        p.acquisitionOrdinal === context.acquisitionOrdinal &&
        p.producingRunId === context.producingRunId &&
        p.producingGeneration === context.producingGeneration,
      "SNAPSHOT_INVALID",
    );
    const checkedAssurance = validateMetadataAssurance({
      assuranceId: context.assurance.assuranceId,
      payload: context.assurance.payloadJson,
    });
    requireContract(checkedAssurance.kind === "valid", "ASSURANCE_INVALID");
    const assurance = checkedAssurance.value;
    requireAssurancePurpose(assurance, context.purpose);
    const launch = context.launch.receipt;
    requireContract(
      canonicalJson(launch, 8192) === context.launch.receiptJson &&
        contentIdentity("eligibility", context.launch.receiptJson) === context.launch.receiptHash,
      "PROVENANCE_INVALID",
    );
    requireContract(
      p.assetId === launch.assetId &&
        p.eligibilityOutcomeId === launch.outcomeId &&
        p.assuranceId === assurance.assuranceId &&
        p.eligibilityReceiptHash === context.launch.receiptHash,
      "PROVENANCE_INVALID",
    );
    const o = record(p.observation, [
      "chainId",
      "blockNumber",
      "blockHash",
      "startupHeadNumber",
      "confirmationDepth",
      "finalityPolicy",
      "observedRuntimeHash",
      "providerAlias",
    ]);
    const block = decimal(o.blockNumber);
    const head = decimal(o.startupHeadNumber);
    requireContract(
      o.chainId === launch.chainId &&
        o.confirmationDepth === assurance.payload.b2.confirmationDepth &&
        head - block === decimal(o.confirmationDepth) &&
        BigInt(launch.blockNumber) <= block &&
        o.finalityPolicy === assurance.payload.b2.finalityPolicy,
      "SNAPSHOT_INVALID",
    );
    const observationHash = hashValue(o.blockHash);
    requireContract(
      hashValue(o.observedRuntimeHash) === hashValue(context.expectedRuntimeHash),
      "SNAPSHOT_INVALID",
    );
    requireContract(
      typeof o.providerAlias === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(o.providerAlias),
      "SNAPSHOT_INVALID",
    );

    const a = record(p.acquisition, [
      "startedAt",
      "finishedAt",
      "closingStartedAt",
      "closingFinishedAt",
      "closingAgeAtAdmissionMs",
      "runtimeFamilyId",
      "runtimeDescriptorFingerprint",
      "historicalContributors",
      "headers",
    ]);
    const start = timestamp(a.startedAt);
    const end = timestamp(a.finishedAt);
    const closingStart = timestamp(a.closingStartedAt);
    const closingEnd = timestamp(a.closingFinishedAt);
    requireContract(
      start <= closingStart &&
        closingStart <= closingEnd &&
        closingEnd <= end &&
        new Date(end).getTime() - new Date(start).getTime() <= 210_000,
      "SNAPSHOT_INVALID",
    );
    decimal(a.closingAgeAtAdmissionMs, 5000n);
    requireContract(
      a.runtimeFamilyId === assurance.payload.runtime.id &&
        a.runtimeDescriptorFingerprint === assurance.payload.runtime.fingerprint,
      "ASSURANCE_INVALID",
    );
    const anchors = new Map<string, string>();
    const addAnchor = (number: string, hash: string) => {
      requireContract(!anchors.has(number) || anchors.get(number) === hash, "ANCHOR_CONTRADICTION");
      anchors.set(number, hash);
    };
    addAnchor(launch.blockNumber, launch.blockHash);
    addAnchor(o.blockNumber as string, observationHash);
    const previous = list(a.historicalContributors, 2);
    requireContract(
      Array.isArray(context.historicalSnapshots) &&
        context.historicalSnapshots.length <= 2 &&
        previous.length === context.historicalSnapshots.length,
      "PROVENANCE_INVALID",
    );
    const seen = new Set<string>();
    const seenOrdinals = new Set<bigint>();
    const historicalFields: Record<string, unknown>[] = [];
    for (const value of previous) {
      const prior = record(value, [
        "snapshotId",
        "acquisitionOrdinal",
        "contentHash",
        "blockNumber",
        "blockHash",
      ]);
      const priorId = identifier(prior.snapshotId);
      const priorOrdinal = decimal(prior.acquisitionOrdinal, 3n);
      requireContract(
        priorOrdinal > 0n &&
          priorOrdinal < ordinal &&
          priorId !== p.snapshotId &&
          !seen.has(priorId) &&
          !seenOrdinals.has(priorOrdinal),
        "SNAPSHOT_INVALID",
      );
      seen.add(priorId);
      seenOrdinals.add(priorOrdinal);
      hashValue(prior.contentHash);
      requireContract(decimal(prior.blockNumber) <= block, "SNAPSHOT_INVALID");
      addAnchor(prior.blockNumber as string, hashValue(prior.blockHash));
      const supplied = context.historicalSnapshots.find(
        (snapshot) => snapshot.contentHash === prior.contentHash,
      );
      requireContract(supplied !== undefined, "PROVENANCE_INVALID");
      const priorPayload = canonicalInput(supplied.payloadJson, METADATA_LIMITS.snapshotBytes)
        .value as Record<string, unknown>;
      const priorObservation = priorPayload.observation as Record<string, unknown>;
      requireContract(
        priorPayload.snapshotId === priorId &&
          priorPayload.acquisitionOrdinal === prior.acquisitionOrdinal &&
          priorObservation.blockNumber === prior.blockNumber &&
          priorObservation.blockHash === prior.blockHash,
        "PROVENANCE_INVALID",
      );
      const earlier = context.historicalSnapshots.filter((snapshot) => {
        const payload = canonicalInput(snapshot.payloadJson, METADATA_LIMITS.snapshotBytes)
          .value as Record<string, unknown>;
        return decimal(payload.acquisitionOrdinal, 3n) < priorOrdinal;
      });
      const checked = validateMetadataSnapshot(
        { contentHash: supplied.contentHash, payload: supplied.payloadJson },
        {
          ...context,
          acquisitionOrdinal: priorPayload.acquisitionOrdinal as string,
          producingRunId: priorPayload.producingRunId as string,
          producingGeneration: priorPayload.producingGeneration as string,
          historicalSnapshots: earlier,
        },
      );
      requireContract(checked.kind === "valid", "PROVENANCE_INVALID");
      historicalFields.push(record(priorPayload.fields, metadataFields));
    }
    const headers = list(a.headers, 4);
    requireContract(headers.length === anchors.size, "PROVENANCE_INVALID");
    const headerNumbers = new Set<string>();
    for (const value of headers) {
      const h = record(value, ["chainId", "blockNumber", "expectedHash", "opening", "closing"]);
      decimal(h.blockNumber);
      const number = h.blockNumber as string;
      requireContract(
        h.chainId === o.chainId &&
          !headerNumbers.has(number) &&
          anchors.get(number) === h.expectedHash,
        "ANCHOR_CONTRADICTION",
      );
      headerNumbers.add(number);
      requireContract(
        validateHeader(h.opening, number, h.expectedHash as string) ===
          validateHeader(h.closing, number, h.expectedHash as string),
        "ANCHOR_CONTRADICTION",
      );
    }

    const getters = record(p.getters, getterKeys);
    const fields = record(p.fields, metadataFields);
    let requestedGetters = 0;
    for (const key of getterKeys) {
      const g = record(getters[key], [
        "status",
        "returnHash",
        "returnBytes",
        "reason",
        "retryable",
        "tokenDeployer",
        "blockNumber",
        "targetAddress",
        "signature",
      ]);
      requireContract(
        g.signature === assurance.payload.metadataAbi.signatures[getterKeys.indexOf(key)],
        "ASSURANCE_INVALID",
      );
      if (g.status === "not_requested")
        requireContract(g.blockNumber === null && g.targetAddress === null, "PROVENANCE_INVALID");
      else {
        requestedGetters++;
        requireContract(
          g.blockNumber === o.blockNumber && g.targetAddress === launch.tokenAddress,
          "PROVENANCE_INVALID",
        );
      }
      requireContract(typeof g.retryable === "boolean", "SNAPSHOT_INVALID");
      const bytes = observedBytes(g.returnBytes, 16384n, true);
      if (g.returnHash !== null) hashValue(g.returnHash);
      requireContract((g.returnHash === null) === (bytes === null), "SNAPSHOT_INVALID");
      if (g.status === "returned") {
        requireContract(
          bytes !== null && bytes > 0n && g.reason === null && g.retryable === false,
          "SNAPSHOT_INVALID",
        );
        if (key === "getTokenInfo")
          requireContract(
            addressValue(g.tokenDeployer, true) === launch.deployer,
            "RELATIONSHIP_CONTRADICTION",
          );
        else requireContract(g.tokenDeployer === null, "SNAPSHOT_INVALID");
      } else {
        requireContract(g.tokenDeployer === null, "SNAPSHOT_INVALID");
        if (g.status === "invalid")
          requireContract(
            g.reason === "abi_layout_invalid" && g.retryable === false,
            "SNAPSHOT_INVALID",
          );
        else if (g.status === "unavailable")
          requireContract(
            g.returnHash === null &&
              (g.reason === "getter_reverted"
                ? g.retryable === false
                : transientReasons.includes(String(g.reason)) && g.retryable === true),
            "SNAPSHOT_INVALID",
          );
        else
          requireContract(
            g.status === "not_requested" &&
              g.returnHash === null &&
              ["prior_success", "plan"].includes(String(g.reason)) &&
              g.retryable === false &&
              ordinal > 1n,
            "SNAPSHOT_INVALID",
          );
      }
      for (const field of metadataFields.filter((f) => getterFor(f) === key)) {
        const f = record(fields[field], [
          "getter",
          "status",
          "value",
          "reason",
          "retryable",
          "rawHash",
          "rawBytes",
          "flags",
          "provenance",
        ]);
        requireContract(f.getter === key && typeof f.retryable === "boolean", "SNAPSHOT_INVALID");
        const rawBytes = observedBytes(f.rawBytes, 16384n, true);
        requireContract(
          rawBytes === null || (bytes !== null && rawBytes <= bytes),
          "SNAPSHOT_INVALID",
        );
        if (f.rawHash !== null) hashValue(f.rawHash);
        requireContract((rawBytes === null) === (f.rawHash === null), "SNAPSHOT_INVALID");
        if (g.status === "not_requested") {
          requireContract(
            f.status === "not_requested" &&
              f.provenance === null &&
              f.value === null &&
              f.rawHash === null &&
              f.flags === null &&
              f.reason === g.reason &&
              f.retryable === false,
            "SNAPSHOT_INVALID",
          );
          requireContract(
            g.reason !== "prior_success" ||
              historicalFields.some((fields) => {
                const prior = fields[field] as Record<string, unknown>;
                return prior.status === "valid" || prior.status === "empty";
              }),
            "PROVENANCE_INVALID",
          );
          continue;
        }
        const provenance = record(f.provenance, [
          "snapshotId",
          "acquisitionOrdinal",
          "blockNumber",
          "blockHash",
        ]);
        requireContract(
          provenance.snapshotId === p.snapshotId &&
            provenance.acquisitionOrdinal === p.acquisitionOrdinal &&
            provenance.blockNumber === o.blockNumber &&
            provenance.blockHash === o.blockHash,
          "PROVENANCE_INVALID",
        );
        if (g.status === "returned" && (f.status === "valid" || f.status === "empty")) {
          const text = textValue(f.value, Number(metadataFieldPolicies[field].maxBytes));
          const allowedControls =
            field === "description"
              ? /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u
              : /[\u0000-\u001f\u007f-\u009f]/u;
          requireContract(
            !allowedControls.test(text) &&
              !/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(text),
            "SNAPSHOT_INVALID",
          );
          requireContract(
            (f.status === "empty") === (text.length === 0) &&
              f.reason === null &&
              f.retryable === false &&
              rawBytes === BigInt(Buffer.byteLength(text, "utf8")) &&
              f.rawHash === keccak256(toHex(text)),
            "SNAPSHOT_INVALID",
          );
          for (const fields of historicalFields) {
            const prior = fields[field] as Record<string, unknown>;
            if (prior.status === "valid" || prior.status === "empty")
              requireContract(prior.value === text, "RELATIONSHIP_CONTRADICTION");
          }
          const flags = record(f.flags, ["nfcDiffers", "invisible", "nonAscii"]);
          requireContract(
            flags.nfcDiffers === (text.normalize("NFC") !== text) &&
              flags.invisible === /\p{Cf}/u.test(text) &&
              flags.nonAscii === /[^\u0000-\u007f]/u.test(text),
            "SNAPSHOT_INVALID",
          );
        } else {
          requireContract(f.value === null && f.flags === null, "SNAPSHOT_INVALID");
          if (g.status === "returned")
            requireContract(
              f.status === "invalid" &&
                fieldReasons.includes(String(f.reason)) &&
                f.retryable === false,
              "SNAPSHOT_INVALID",
            );
          else
            requireContract(
              f.status === g.status &&
                f.reason === g.reason &&
                f.retryable === g.retryable &&
                f.rawHash === null,
              "SNAPSHOT_INVALID",
            );
        }
      }
    }
    requireContract(requestedGetters > 0, "SNAPSHOT_INVALID");
    const contentHash = hashValue(envelope.contentHash);
    requireContract(contentHash === contentIdentity("snapshot", json), "SNAPSHOT_HASH_MISMATCH");
    return freezeContract({
      contentHash,
      payloadJson: json,
      authority: "supplied-content-only" as const,
    });
  });
}

export function compareMetadataSnapshot(
  persisted: unknown,
  expected: CanonicalMetadataSnapshot,
  context: SnapshotValidationContext,
): ContractResult<CanonicalMetadataSnapshot> {
  return contract(() => {
    const envelope = record(persisted, ["contentHash", "payload"]);
    const canonical = canonicalInput(envelope.payload, METADATA_LIMITS.snapshotBytes);
    requireContract(
      envelope.contentHash === expected.contentHash && canonical.json === expected.payloadJson,
      "METADATA_SNAPSHOT_CONFLICT",
    );
    const actual = validateMetadataSnapshot(persisted, context);
    requireContract(
      actual.kind === "valid",
      actual.kind === "rejected" ? actual.code : "SNAPSHOT_INVALID",
    );
    return actual.value;
  });
}

/** A future bounded query must serialize BigInt/Date scalars explicitly first. */
export function validateMetadataSnapshotProjection(
  input: unknown,
  context: SnapshotValidationContext,
): ContractResult<CanonicalMetadataSnapshot> {
  return contract(() => {
    const row = record(input, [
      "id",
      "stateId",
      "acquisitionOrdinal",
      "producingRunId",
      "producingGeneration",
      "observationBlockNumber",
      "observationBlockHash",
      "startupHeadNumber",
      "confirmationDepth",
      "finalityPolicy",
      "observedRuntimeHash",
      "providerAlias",
      "payloadJson",
      "contentHash",
      "createdAt",
    ]);
    timestamp(row.createdAt);
    const checked = validateMetadataSnapshot(
      { contentHash: row.contentHash, payload: row.payloadJson },
      context,
    );
    requireContract(
      checked.kind === "valid",
      checked.kind === "rejected" ? checked.code : "SNAPSHOT_INVALID",
    );
    const payload = JSON.parse(checked.value.payloadJson) as Record<string, unknown>;
    const observation = payload.observation as Record<string, unknown>;
    const columns = {
      id: payload.snapshotId,
      stateId: payload.stateId,
      acquisitionOrdinal: payload.acquisitionOrdinal,
      producingRunId: payload.producingRunId,
      producingGeneration: payload.producingGeneration,
      observationBlockNumber: observation.blockNumber,
      observationBlockHash: observation.blockHash,
      startupHeadNumber: observation.startupHeadNumber,
      confirmationDepth: observation.confirmationDepth,
      finalityPolicy: observation.finalityPolicy,
      observedRuntimeHash: observation.observedRuntimeHash,
      providerAlias: observation.providerAlias,
    };
    requireContract(
      Object.entries(columns).every(([key, value]) => row[key] === value),
      "PROVENANCE_INVALID",
    );
    return checked.value;
  });
}
