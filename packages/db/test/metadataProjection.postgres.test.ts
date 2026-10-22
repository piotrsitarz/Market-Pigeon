import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { readMetadataPreparation } from "../../../apps/indexer/src/metadataProjection.js";
import { preparationFromOutcome } from "../../../apps/indexer/src/metadataPreparation.js";
import { preparationRequest } from "../../../apps/indexer/src/metadataProjection.test-support.js";
import {
  fixtureAddress,
  fixtureHash,
  interpretationFixture,
  stateFixture,
} from "../../../apps/indexer/src/metadataFixtures.test-support.js";
import { createHarness, type Harness } from "./postgresHarness.js";
import { config, owners, queryFault } from "./metadataOperatorTestSupport.js";
import { gate, bounded } from "./driverFaults.js";
import {
  clearProjection,
  insertProjectionFixture,
  seedHistory,
  seedStream,
  seedAdditionalLaunch,
} from "./metadataProjectionTestSupport.js";

describe("B2C-A persisted projection on isolated PostgreSQL", () => {
  let h: Harness;
  const owned = owners();
  beforeAll(async () => {
    h = await createHarness();
  });
  beforeEach(async () => {
    await clearProjection(h);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await owned.close();
  });
  afterAll(async () => {
    await h?.close();
  });
  async function owner(sql = 5, windowMs = 3000) {
    const a = owned.create(
      config(h, [{ phase: "claim", sql, windowMs, poolWaitMs: Math.min(500, windowMs - 11) }]),
    );
    await a.acquire();
    return a;
  }
  async function read(request = preparationRequest()) {
    const a = await owner();
    const outcome = await readMetadataPreparation(a, 0, request);
    const result = preparationFromOutcome(outcome);
    await a.close();
    return { a, outcome, result };
  }
  async function change(table: string, key: string, value: unknown) {
    // Fixed table/column pairs in the test matrix only.
    await h.observer.query(
      `UPDATE ${pg.escapeIdentifier(table)} SET ${pg.escapeIdentifier(key)}=$1`,
      [value],
    );
  }
  async function checkpointCursor(id: string, committed: string | null, cursor: string | null) {
    // Keep every paired coordinate and schema CHECK valid; vary ordering alone.
    await h.observer.query(
      `UPDATE "CheckpointStream" SET
      "highestCommittedBlock"=$2::bigint,
      "highestCommittedHash"=CASE WHEN $2::bigint IS NULL THEN NULL ELSE $4::text END,
      "inProgressBlockNumber"=$3::bigint,
      "inProgressBlockHash"=CASE WHEN $3::bigint IS NULL THEN NULL ELSE $4::text END,
      "inProgressLogIndex"=CASE WHEN $3::bigint IS NULL THEN NULL ELSE 0 END,
      "inProgressRemainderJson"=CASE WHEN $3::bigint IS NULL THEN NULL ELSE '{}' END
      WHERE id=$1`,
      [id, committed, cursor, fixtureHash()],
    );
  }
  const cursorOrderCases: Array<[string, string, string, string | null, string | null, boolean]> = [
    ["pristine null coordinates", "10", "14", null, null, true],
    ["null checkpoint starts at fromBlock", "10", "14", null, "10", true],
    ["null checkpoint cannot skip fromBlock", "10", "14", null, "11", false],
    ["cursor equals checkpoint", "10", "14", "10", "10", false],
    ["cursor precedes checkpoint", "10", "14", "11", "10", false],
    ["cursor skips the next block", "10", "14", "10", "12", false],
    ["cursor is exactly next", "10", "14", "10", "11", true],
    ["cursor reaches inclusive range end", "10", "14", "13", "14", true],
    ["completed range cannot retain cursor", "10", "14", "14", "14", false],
    ["completed range has no cursor", "10", "14", "14", null, true],
    ["initial block zero", "0", "0", null, "0", true],
    ["committed block zero cannot retain cursor", "0", "0", "0", "0", false],
    [
      "initial maximum BIGINT",
      "9223372036854775807",
      "9223372036854775807",
      null,
      "9223372036854775807",
      true,
    ],
    [
      "maximum BIGINT successor",
      "9223372036854775806",
      "9223372036854775807",
      "9223372036854775806",
      "9223372036854775807",
      true,
    ],
    [
      "maximum BIGINT committed with cursor",
      "9223372036854775807",
      "9223372036854775807",
      "9223372036854775807",
      "9223372036854775807",
      false,
    ],
    [
      "maximum BIGINT completed without cursor",
      "9223372036854775807",
      "9223372036854775807",
      "9223372036854775807",
      null,
      true,
    ],
  ];
  it.each(cursorOrderCases)(
    "enforces authoritative checkpoint cursor order: %s",
    async (_label, from, to, committed, cursor, allowed) => {
      await seedStream(h, "ordered", { status: "active", from, to });
      await checkpointCursor("ordered", committed, cursor);
      const { result, outcome } = await read();
      expect(outcome.outcome).toBe("committed");
      expect(result.kind).toBe(allowed ? "prepared" : "ineligible");
      expect(result.code).toBe(allowed ? "PREPARATION_ONLY" : "STREAM_INVALID");
    },
  );
  it("rejects an otherwise valid but misordered thirty-third stream outside the launch range", async () => {
    for (let i = 0; i < 32; i++)
      await seedStream(h, `valid-${i}`, { from: String(i), to: String(i) });
    await seedStream(h, "misordered-thirty-third", { status: "active", from: "100", to: "110" });
    await checkpointCursor("misordered-thirty-third", "105", "105");
    expect((await read()).result.code).toBe("STREAM_INVALID");
  });
  it.each([null, "3", "4"])(
    "validates matching-hash persisted confirmation generation %s",
    async (confirmingGeneration) => {
      // Snapshot generations 2/3/4 are genuinely sealed into their payloads and
      // the retained basis is rehashed too. Current generation remains 4.
      await seedHistory(h, 1, false, 1);
      await change("MetadataEnrichmentState", "confirmingGeneration", confirmingGeneration);
      const { result, outcome } = await read();
      expect(outcome.outcome).toBe("committed");
      if (confirmingGeneration === "4") {
        expect(result.kind).toBe("prepared");
        expect(
          result.observations![0].states[0].history.confirmedBasis.contributors.map(
            (s) => JSON.parse(s.payloadJson).producingGeneration,
          ),
        ).toEqual(["2", "3", "4"]);
      } else {
        expect(result.kind).toBe("excluded");
        expect(result.code).toBe("PROVENANCE_INVALID");
      }
    },
  );
  it("measures seven delegated/eight reserved SQL, one projection SELECT, and no DML or row lock", async () => {
    let selects = 0;
    queryFault(async (sql, _client, delegate) => {
      expect(sql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b|FOR\s+(?:UPDATE|SHARE)/i);
      if (sql.includes("WITH requested AS MATERIALIZED")) {
        selects++;
        expect(sql).toContain("LEFT JOIN");
      }
      return delegate();
    });
    const { a, outcome, result } = await read();
    expect(outcome.outcome).toBe("committed");
    expect(result.kind).toBe("prepared");
    expect(selects).toBe(1);
    expect(a.budgetSnapshot()).toMatchObject({
      delegated: 7,
      reservedSql: 8,
      attempts: 1,
      denied: 0,
    });
    console.info(
      JSON.stringify({
        event: "b2ca_projection_measurement",
        profile: "absent-state",
        budget: a.budgetSnapshot(),
        projectedBytes: result.projectedBytes,
      }),
    );
  });
  it("rejects case-equivalent duplicate assets even when the alternative has no fact", async () => {
    const p = interpretationFixture();
    const address = `0x${"ab".repeat(20)}`;
    await change("Asset", "tokenAddress", address);
    await insertProjectionFixture(h, "Asset", {
      ...p.asset,
      id: "duplicate",
      tokenAddress: address.toUpperCase().replace("0X", "0x"),
    });
    const { result } = await read({
      ...preparationRequest(),
      assets: [{ chainId: "4663", tokenAddress: address }],
    });
    expect(result.kind).toBe("ambiguous");
  });
  it("does not choose a valid launch over a broken/unsupported alternative", async () => {
    const p = interpretationFixture();
    await insertProjectionFixture(h, "ProcessingIdentity", {
      ...p.processing,
      id: "alternative",
      fingerprint: "unsupported",
    });
    await insertProjectionFixture(h, "ProcessingOutcome", {
      ...p.outcome,
      id: "alternative",
      processingIdentityId: "alternative",
      disposition: "quarantined",
      quarantineCode: "bad",
    });
    await insertProjectionFixture(h, "PonsV2LaunchFact", {
      ...p.fact,
      id: "alternative",
      processingOutcomeId: "alternative",
      curveAddress: "broken",
    });
    expect((await read()).result.kind).toBe("ambiguous");
  });
  it("rejects zero launch interpretations", async () => {
    await h.observer.query(`DELETE FROM "PonsV2LaunchFact"`);
    expect((await read()).result.kind).toBe("ineligible");
  });
  const mismatches: Array<[string, string, unknown]> = [
    ...[
      "chainId",
      "protocol",
      "generation",
      "factoryAddress",
      "descriptorVersion",
      "runtimeHash",
      "runtimeHashAlgorithm",
      "runtimeVerifiedBlock",
      "runtimeVerifiedHash",
      "proxyImplementation",
      "proxyImplementationHash",
      "deploymentProvenance",
      "deploymentSourceCommit",
      "deploymentReviewedAt",
    ].map((k): [string, string, unknown] => [
      "SourceDeployment",
      k,
      k === "chainId"
        ? 1
        : k === "runtimeVerifiedBlock"
          ? "1"
          : k === "deploymentReviewedAt"
            ? "2026-01-01T00:00:00Z"
            : k.includes("Address") || k === "proxyImplementation"
              ? fixtureAddress("9")
              : "wrong",
    ]),
    ...[
      "fingerprint",
      "adapterVersion",
      "verificationPolicy",
      "finalityPolicy",
      "normalizationVersion",
      "derivationSchema",
    ].map((k): [string, string, unknown] => ["ProcessingIdentity", k, "wrong"]),
    ...["version", "signatures", "sourceReference", "verifiedAt", "liveVerified"].map(
      (k): [string, string, unknown] => [
        "AbiFragmentSet",
        k,
        k === "verifiedAt" ? "2026-01-01T00:00:00Z" : k === "liveVerified" ? false : "wrong",
      ],
    ),
    ...[
      "deployerAddress",
      "curveAddress",
      "rawPairToken",
      "launchConfigId",
      "graduationThreshold",
      "finalityPolicy",
      "adapterVersion",
      "abiVersion",
      "derivationVersion",
    ].map((k): [string, string, unknown] => [
      "PonsV2LaunchFact",
      k,
      k.endsWith("Address") || k === "rawPairToken" ? fixtureAddress("0") : "wrong",
    ]),
    ["RawLogEvidence", "canonicalStatus", "orphaned"],
    ["RawLogEvidence", "emitterAddress", fixtureAddress("9")],
    ["RawLogEvidence", "blockHash", "wrong"],
    ["RawLogEvidence", "transactionHash", "wrong"],
    ["RawLogEvidence", "blockNumber", "-1"],
    ["RawLogEvidence", "logIndex", -1],
    ["RawLogEvidence", "contentHash", "wrong"],
    ["RawLogEvidence", "chainId", 1],
    ["ProcessingOutcome", "disposition", "quarantined"],
    ["ProcessingOutcome", "quarantineCode", "bad"],
    ["ProcessingOutcome", "quarantineJson", "{}"],
  ];
  it.each(mismatches)("fails closed on %s.%s mismatch", async (table, key, value) => {
    // The native zero sentinel is correct; a nonzero pair is the contradiction.
    if (key === "rawPairToken") value = fixtureAddress("8");
    await change(table, key, value);
    expect((await read()).result.kind).not.toBe("prepared");
  });
  it("does not lose a missing ABI through an inner join", async () => {
    // Deliberately corrupt only a disposable fixture, restoring session behavior
    // at COMMIT. Production constraints and validators are unchanged.
    await h.observer.query("BEGIN");
    try {
      await h.observer.query("SET LOCAL session_replication_role = replica");
      await h.observer.query(`DELETE FROM "AbiFragmentSet"`);
      await h.observer.query("COMMIT");
    } catch (error) {
      await h.observer.query("ROLLBACK");
      throw error;
    }
    expect((await read()).result.kind).not.toBe("prepared");
  });
  it("checks processing/source and ABI/source relationships", async () => {
    const p = interpretationFixture();
    await insertProjectionFixture(h, "SourceDeployment", {
      ...p.source,
      id: "other",
      descriptorVersion: "other",
    });
    await change("ProcessingIdentity", "sourceDeploymentId", "other");
    expect((await read()).result.kind).toBe("ineligible");
  });
  it("checks the ABI deployment relationship independently of processing", async () => {
    const p = interpretationFixture();
    await insertProjectionFixture(h, "SourceDeployment", {
      ...p.source,
      id: "other",
      descriptorVersion: "other",
    });
    await change("AbiFragmentSet", "sourceDeploymentId", "other");
    expect((await read()).result.kind).toBe("ineligible");
  });
  it.each(["valid", "wrong-chain", "wrong-address", "zero-address"])(
    "verifies ERC-20 quote identity: %s",
    async (variant) => {
      const p = interpretationFixture();
      const address = fixtureAddress("8");
      await insertProjectionFixture(h, "Asset", {
        ...p.asset,
        id: "quote",
        chainId: variant === "wrong-chain" ? "1" : "4663",
        tokenAddress:
          variant === "wrong-address"
            ? fixtureAddress("9")
            : variant === "zero-address"
              ? fixtureAddress("0")
              : address,
      });
      await h.observer.query(
        `UPDATE "PonsV2LaunchFact" SET "quoteKind"='erc20',"rawPairToken"=$1,"quoteAssetId"='quote'`,
        [address],
      );
      expect((await read()).result.kind === "prepared").toBe(variant === "valid");
    },
  );
  it("does not hide a revoked alternate assurance behind the preferred state's completion", async () => {
    await seedHistory(h, 3);
    await h.observer
      .query(`UPDATE "MetadataEnrichmentState" SET phase='blocked',generation=generation+1,
      revision=revision+1,"confirmingGeneration"=NULL,"holdCode"='assurance_revoked',"heldAt"=clock_timestamp(),
      "holdContextJson"='{"anchor":null,"assuranceId":"'||"assuranceId"||'","code":"assurance_revoked","version":"metadata-hold-v1"}' WHERE id='state-3'`);
    expect((await read()).result.code).toBe("METADATA_HELD");
  });
  it.each([0, 1])("detects a blocked inclusive boundary (%s)", async (edge) => {
    const block = BigInt(interpretationFixture().evidence.blockNumber);
    await seedStream(h, "blocked", {
      status: "blocked",
      from: String(block - BigInt(edge)),
      to: String(block + BigInt(1 - edge)),
    });
    expect((await read()).result).toMatchObject({
      kind: "excluded",
      code: "SOURCE_STREAM_BLOCKED",
    });
  });
  it("detects the relevant thirty-third stream without truncated arrays", async () => {
    for (let i = 0; i < 32; i++)
      await seedStream(h, `irrelevant-${i}`, { from: String(i), to: String(i) });
    await seedStream(h, "thirty-third", { status: "blocked" });
    expect((await read()).result.code).toBe("SOURCE_STREAM_BLOCKED");
  });
  it.each([10000, -10000])(
    "checks deployment-wide alternative-processing writer lease %s",
    async (leaseMs) => {
      const p = interpretationFixture();
      await insertProjectionFixture(h, "ProcessingIdentity", {
        ...p.processing,
        id: "other",
        fingerprint: "other",
      });
      await seedStream(h, "writer", {
        processing: "other",
        status: "active",
        from: "1",
        to: "2",
        leaseMs,
      });
      expect((await read()).result.kind).toBe(leaseMs > 0 ? "deferred" : "prepared");
    },
  );
  it.each([
    ["fromBlock", "-1"],
    ["toBlock", "1"],
    ["leaseExpiresAt", "2026-10-22T00:00:00Z"],
    ["highestCommittedBlock", "1"],
    ["inProgressBlockNumber", "1"],
    ["inProgressLogIndex", 0],
    ["inProgressBlockHash", fixtureHash()],
  ])("fails closed on malformed stream %s", async (key, value) => {
    await seedStream(h, "bad");
    if (key.startsWith("inProgress")) {
      // Populate the entire schema-required cursor before changing the selected
      // malformed semantic coordinate. Keep existing CHECKs enabled.
      await h.observer.query(
        `UPDATE "CheckpointStream" SET
        "inProgressBlockNumber"=67363698,"inProgressBlockHash"=$1,
        "inProgressLogIndex"=0,"inProgressRemainderJson"='{}'`,
        [fixtureHash()],
      );
      if (key === "inProgressLogIndex") {
        await change("CheckpointStream", "inProgressBlockHash", "bad");
      } else if (key === "inProgressBlockHash") value = "bad";
    }
    await change("CheckpointStream", key, value);
    expect((await read()).result).toMatchObject({ code: "STREAM_INVALID" });
  });
  it("suppresses oversized launch data in SQL before transfer", async () => {
    await change("SourceDeployment", "deploymentProvenance", "x".repeat(65537));
    let rows: pg.QueryResult["rows"] | undefined;
    queryFault(async (sql, _client, delegate) => {
      const r = await delegate();
      if (sql.includes("WITH requested AS MATERIALIZED")) rows = r.rows;
      return r;
    });
    expect((await read()).result).toMatchObject({ kind: "deferred", code: "PROJECTION_TOO_LARGE" });
    expect(rows).toHaveLength(1);
    expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThan(8192);
  });
  it("returns complete three-state/nine-snapshot history with alternate assurances", async () => {
    await seedHistory(h, 3);
    const { result, a } = await read();
    expect(result.kind).toBe("prepared");
    expect(result.observations![0].states).toHaveLength(3);
    expect(
      result.observations![0].states.every(
        (s) => s.history.confirmedBasis.contributors.length === 3,
      ),
    ).toBe(true);
    console.info(
      JSON.stringify({
        event: "b2ca_projection_measurement",
        profile: "three-states-nine-snapshots",
        budget: a.budgetSnapshot(),
        projectedBytes: result.projectedBytes,
      }),
    );
  });
  it("defers the fourth state without returning truncated data", async () => {
    await seedHistory(h, 3);
    // Alternate outcome identity belongs to the same requested asset; it must
    // enter the census even though it is not the chosen launch.
    const p = interpretationFixture();
    await insertProjectionFixture(h, "ProcessingIdentity", {
      ...p.processing,
      id: "other",
      fingerprint: "other",
    });
    await insertProjectionFixture(h, "ProcessingOutcome", {
      ...p.outcome,
      id: "other",
      processingIdentityId: "other",
    });
    await insertProjectionFixture(h, "MetadataEnrichmentState", {
      ...stateFixture(),
      id: "fourth",
      eligibilityOutcomeId: "other",
      updatedAt: "2026-10-22T00:00:00Z",
    });
    expect((await read()).result).toMatchObject({
      kind: "deferred",
      code: "PROJECTION_SCOPE_OVERFLOW",
    });
  });
  it("accepts maximum semantic UTF-8 field contents in all nine snapshots", async () => {
    await seedHistory(h, 3, true);
    const { result, a } = await read();
    expect(result.kind).toBe("prepared");
    expect(Number(result.projectedBytes)).toBeLessThanOrEqual(1740800);
    console.info(
      JSON.stringify({
        event: "b2ca_projection_measurement",
        profile: "maximum-semantic-utf8",
        budget: a.budgetSnapshot(),
        projectedBytes: result.projectedBytes,
      }),
    );
  });
  it("retains a statement snapshot during concurrent exclusion, then sees exclusion on a fresh invocation", async () => {
    const entered = gate();
    const release = gate();
    let once = true;
    queryFault(async (sql, _client, delegate) => {
      const r = await delegate();
      if (once && sql.includes("WITH requested AS MATERIALIZED")) {
        once = false;
        entered.release();
        await bounded(release.promise, "projection_release");
      }
      return r;
    });
    const a = await owner();
    const pending = readMetadataPreparation(a, 0, preparationRequest());
    try {
      await bounded(entered.promise, "projection_entered");
      await change("RawLogEvidence", "canonicalStatus", "orphaned");
    } finally {
      release.release();
    }
    expect(preparationFromOutcome(await pending).kind).toBe("prepared");
    await a.close();
    expect((await read()).result.kind).toBe("excluded");
  });
  it.each(["COMMIT", "ROLLBACK"])(
    "uncommitted creation stays unsynchronized on later %s",
    async (ending) => {
      const competitor = new pg.Client({
        host: "127.0.0.1",
        port: h.target.port,
        user: h.target.user,
        password: h.target.password,
        database: h.dbName,
      });
      await competitor.connect();
      await competitor.query("BEGIN");
      try {
        await insertProjectionFixture(
          h,
          "MetadataEnrichmentState",
          { ...stateFixture(), updatedAt: "2026-10-22T00:00:00Z" },
          competitor,
        );
        expect(
          (await read({ ...preparationRequest(), priorMutation: "unresolved" })).result.code,
        ).toBe("PRIOR_MUTATION_UNSYNCHRONIZED");
        await competitor.query(ending);
        expect(
          (await read({ ...preparationRequest(), priorMutation: "unresolved" })).result.code,
        ).toBe("PRIOR_MUTATION_UNSYNCHRONIZED");
        const count = await h.observer.query(
          `SELECT count(*)::int AS n FROM "MetadataEnrichmentState"`,
        );
        expect(count.rows[0].n).toBe(ending === "COMMIT" ? 1 : 0);
      } finally {
        await competitor.end();
      }
    },
  );
  it("denies COMMIT when the immutable plan has no remaining SQL slot", async () => {
    const a = await owner(4);
    const result = await readMetadataPreparation(a, 0, preparationRequest());
    expect(preparationFromOutcome(result).kind).toBe("unavailable");
    expect(a.budgetSnapshot()).toMatchObject({ delegated: 6, denied: 1, attempts: 1 });
  });
  it("cancellation stops the owner and cannot replay a projection", async () => {
    const controller = new AbortController();
    const a = owned.create({
      ...config(h, [{ phase: "claim", sql: 5, windowMs: 3000, poolWaitMs: 500 }]),
      signal: controller.signal,
    });
    await a.acquire();
    queryFault(async (sql, _client, delegate) => {
      const r = await delegate();
      if (sql.includes("WITH requested AS MATERIALIZED")) controller.abort();
      return r;
    });
    expect(
      preparationFromOutcome(await readMetadataPreparation(a, 0, preparationRequest())).kind,
    ).toBe("unavailable");
    await expect(readMetadataPreparation(a, 0, preparationRequest())).rejects.toThrow();
    expect(a.budgetSnapshot().attempts).toBe(1);
  });
  it("returns exactly sixteen tagged rows for three assets, three states and nine snapshots", async () => {
    await seedHistory(h, 3, true);
    const second = await seedAdditionalLaunch(h, 2);
    const third = await seedAdditionalLaunch(h, 3);
    let count = 0;
    queryFault(async (sql, _client, delegate) => {
      const r = await delegate();
      if (sql.includes("WITH requested AS MATERIALIZED")) count = r.rows.length;
      return r;
    });
    const { result } = await read({
      ...preparationRequest(),
      assets: [...preparationRequest().assets, second, third],
    });
    expect(result.kind).toBe("prepared");
    expect(count).toBe(16);
  });
  it("keeps old state/history together while a concurrent invalidation commits", async () => {
    await seedHistory(h);
    const entered = gate();
    const release = gate();
    let once = true;
    queryFault(async (sql, _client, delegate) => {
      const r = await delegate();
      if (once && sql.includes("WITH requested AS MATERIALIZED")) {
        once = false;
        entered.release();
        await bounded(release.promise, "state_release");
      }
      return r;
    });
    const a = await owner();
    const reading = readMetadataPreparation(a, 0, preparationRequest());
    try {
      await bounded(entered.promise, "state_read");
      await h.observer.query(
        `UPDATE "MetadataEnrichmentState" SET phase='blocked',generation=generation+1,
        revision=revision+1,"confirmingGeneration"=NULL,"holdCode"='state_conflict',
        "holdContextJson"=$1,"heldAt"=clock_timestamp()`,
        ['{"anchor":null,"assuranceId":null,"code":"state_conflict","version":"metadata-hold-v1"}'],
      );
    } finally {
      release.release();
    }
    const result = preparationFromOutcome(await reading);
    expect(result.kind).toBe("prepared");
    expect(result.observations![0].states[0].history.confirmedBasis.contributors).toHaveLength(3);
    await a.close();
    expect((await read()).result.code).toBe("METADATA_HELD");
  });
  it("lost COMMIT acknowledgment returns unknown, discards callback evidence and stops replay", async () => {
    queryFault(async (sql, _client, delegate) => {
      const r = await delegate();
      if (sql.trim() === "COMMIT") throw new Error("SYNTHETIC_ACK_LOSS");
      return r;
    });
    const a = await owner();
    const result = await readMetadataPreparation(a, 0, preparationRequest());
    expect(result).toMatchObject({ outcome: "unknown", code: "MP_DB_COMMIT_UNKNOWN" });
    expect(result.value).toBeUndefined();
    expect(preparationFromOutcome(result).kind).toBe("unavailable");
    await expect(readMetadataPreparation(a, 0, preparationRequest())).rejects.toThrow();
    expect(a.budgetSnapshot().attempts).toBe(1);
  });
  it("a real statement deadline never returns a successful preparation", async () => {
    const competitor = new pg.Client({
      host: "127.0.0.1",
      port: h.target.port,
      user: h.target.user,
      password: h.target.password,
      database: h.dbName,
    });
    await competitor.connect();
    await competitor.query("BEGIN");
    await competitor.query('LOCK TABLE "Asset" IN ACCESS EXCLUSIVE MODE');
    try {
      const a = await owner(5, 400);
      const result = await readMetadataPreparation(a, 0, preparationRequest());
      expect(preparationFromOutcome(result).kind).toBe("unavailable");
      expect(result.value).toBeUndefined();
      expect(a.budgetSnapshot().attempts).toBe(1);
    } finally {
      await competitor.query("ROLLBACK");
      await competitor.end();
    }
  });
  it("preserves schema byte guards instead of fabricating padded valid snapshot metadata", async () => {
    await seedHistory(h);
    await expect(
      change("TokenMetadataSnapshot", "payloadJson", "x".repeat(131073)),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      change("MetadataEnrichmentState", "assurancePayload", "x".repeat(65537)),
    ).rejects.toMatchObject({ code: "23514" });
    expect((await read()).result.kind).toBe("prepared");
  });
});
