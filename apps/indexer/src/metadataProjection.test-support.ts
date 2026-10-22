// Synthetic offline fixtures, shared with the isolated PostgreSQL suite only.
import { keccak256, toHex } from "viem";
import { canonicalJson, METADATA_LIMITS } from "./metadataContracts.js";
import { metadataFields, metadataFieldPolicies } from "./metadataAssurance.js";
import {
  interpretationFixture,
  snapshotContext,
  snapshotFixture,
  stateFixture,
  seal,
} from "./metadataFixtures.test-support.js";
import type { PreparationRequest } from "./metadataPreparation.js";
import type { ProjectionRow } from "./metadataProjection.js";

export const preparationRequest = (): PreparationRequest => ({
  assets: [{ chainId: "4663", tokenAddress: interpretationFixture().asset.tokenAddress }],
  purpose: "synthetic-test",
  priorMutation: "none",
  incidentScope: "requested-assets-only",
});
export function snapshotRow(fixture = snapshotFixture()) {
  const p = fixture.payload;
  const o = p.observation;
  return {
    id: p.snapshotId,
    stateId: p.stateId,
    acquisitionOrdinal: p.acquisitionOrdinal,
    producingRunId: p.producingRunId,
    producingGeneration: p.producingGeneration,
    observationBlockNumber: o.blockNumber,
    observationBlockHash: o.blockHash,
    startupHeadNumber: o.startupHeadNumber,
    confirmationDepth: o.confirmationDepth,
    finalityPolicy: o.finalityPolicy,
    observedRuntimeHash: o.observedRuntimeHash,
    providerAlias: o.providerAlias,
    payloadJson: canonicalJson(p, METADATA_LIMITS.snapshotBytes),
    contentHash: fixture.contentHash,
    createdAt: "2026-10-22T10:00:00.000Z",
  };
}
export function historyFixture(ordinals = [1], confirmed = ordinals.at(-1) ?? 0, maximum = false) {
  const context = snapshotContext();
  const fixtures: ReturnType<typeof snapshotFixture>[] = [];
  for (const ordinal of ordinals) {
    const fixture = snapshotFixture({
      ...context,
      acquisitionOrdinal: String(ordinal),
      producingGeneration: String(ordinal),
    });
    const p = fixture.payload;
    p.snapshotId = `snapshot-${ordinal}`;
    for (const field of metadataFields) {
      const f = p.fields[field] as Record<string, unknown>;
      (f.provenance as Record<string, unknown>).snapshotId = p.snapshotId;
      if (maximum) {
        const value = "😀".repeat(Number(metadataFieldPolicies[field].maxBytes) / 4);
        Object.assign(f, {
          status: "valid",
          value,
          rawHash: keccak256(toHex(value)),
          rawBytes: metadataFieldPolicies[field].maxBytes,
          flags: { nfcDiffers: false, invisible: false, nonAscii: true },
        });
      }
    }
    if (maximum) {
      p.getters.name.returnBytes = "16384";
      p.getters.symbol.returnBytes = "16384";
      p.getters.getTokenInfo.returnBytes = "16384";
    }
    p.acquisition.historicalContributors = fixtures.map((f) => ({
      snapshotId: f.payload.snapshotId,
      acquisitionOrdinal: f.payload.acquisitionOrdinal,
      contentHash: f.contentHash,
      blockNumber: f.payload.observation.blockNumber,
      blockHash: f.payload.observation.blockHash,
    }));
    fixture.contentHash = seal("snapshot", p);
    fixtures.push(fixture);
  }
  const state = {
    ...stateFixture(),
    acquisitionCount: String(ordinals.at(-1) ?? 0),
    generation: String(ordinals.at(-1) ?? 0),
    revision: String(ordinals.at(-1) ?? 0),
    confirmedThroughOrdinal: confirmed ? String(confirmed) : null,
    confirmingGeneration: confirmed ? String(ordinals.at(-1)) : null,
    resolutionStatus: confirmed ? "complete" : "pending",
  };
  if (confirmed) {
    const first = fixtures[0];
    state.resolutionInputsJson = canonicalJson(
      {
        version: "metadata-resolution-inputs-v1",
        fields: metadataFields.map((field) => ({
          field,
          snapshotId: first.payload.snapshotId,
          acquisitionOrdinal: first.payload.acquisitionOrdinal,
          contentHash: first.contentHash,
          blockNumber: first.payload.observation.blockNumber,
          blockHash: first.payload.observation.blockHash,
          status: (first.payload.fields[field] as Record<string, unknown>).status,
        })),
      },
      8192,
    );
  }
  return { state, fixtures, snapshots: fixtures.map(snapshotRow), context };
}
export function projectionRows(states: unknown[] = [], snapshots: unknown[] = []): ProjectionRow[] {
  return [
    {
      tag: "summary",
      data: {
        overflow: false,
        oversized: false,
        bytes: "100000",
        databaseNow: "2026-10-22T10:00:00.000Z",
      },
    },
    {
      tag: "asset",
      data: {
        request: "1",
        requestedAsset: preparationRequest().assets[0],
        assetCount: "1",
        launchCount: "1",
        interpretation: interpretationFixture(),
        streamsInvalid: false,
        blocked: false,
        active: false,
      },
    },
    ...states.map((data) => ({ tag: "state", data })),
    ...snapshots.map((data) => ({ tag: "snapshot", data })),
  ];
}
