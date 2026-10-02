import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PGlite, types } from "@electric-sql/pglite";
import { ponsV2Deployment } from "@market-pigeon/chain";
import { getAddress, zeroAddress } from "viem";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DISCOVERY_PAGE_SIZE,
  encodeDiscoveryCursor,
  mapDiscoveryPage,
  mapDiscoveryTokenDto,
  parseDiscoveryCursor,
  type DiscoveryResult,
  type PersistedDiscoveryCandidate,
} from "./discovery";

vi.mock("server-only", () => ({}));
vi.mock("@market-pigeon/db", () => {
  throw new Error("Private database must not be loaded in tests");
});

import { findDiscovery, getDiscovery, type DiscoveryQueryClient } from "./discovery.server";

const address = (index: number) => getAddress(`0x${index.toString(16).padStart(40, "0")}`);
const hash = (index: number) => `0x${index.toString(16).padStart(64, "0")}`;

function candidate(
  index = 1,
  overrides: Partial<PersistedDiscoveryCandidate> = {},
): PersistedDiscoveryCandidate {
  return {
    chainId: 4663,
    tokenAddress: address(index),
    sourceChainId: 4663,
    protocol: "pons",
    generation: "pons-v2",
    factoryAddress: ponsV2Deployment.factory,
    deployerAddress: address(100),
    curveAddress: address(200),
    rawPairToken: zeroAddress,
    quoteKind: "native",
    quoteChainId: null,
    quoteAddress: null,
    disposition: "verified",
    evidenceChainId: 4663,
    canonicalStatus: "canonical_at_verification",
    blockNumber: BigInt(1000 - index),
    blockHash: hash(index),
    transactionHash: hash(index + 100),
    logIndex: 6,
    emitterAddress: ponsV2Deployment.factory,
    ...overrides,
  };
}

function page(result: DiscoveryResult) {
  expect(result.kind).toBe("page");
  if (result.kind !== "page") throw new Error("Expected a Discovery page");
  return result;
}

describe("Discovery DTO and cursor", () => {
  it("maps deterministically to exactly the approved JSON-safe DTO", () => {
    const fact = {
      ...candidate(),
      id: "private-id",
      providerAlias: "private-provider",
      createdAt: new Date(),
    };
    const dto = mapDiscoveryTokenDto(fact);
    expect(dto).toEqual({
      schemaVersion: 1,
      identity: { chainId: 4663, address: address(1) },
      source: { protocol: "pons", generation: "pons-v2" },
      launch: {
        deployerAddress: address(100),
        curveAddress: address(200),
        quoteAsset: { kind: "native" },
      },
      verification: { disposition: "verified", canonicality: "canonical_at_verification" },
      evidence: { blockNumber: "999", logIndex: 6 },
    });
    expect(mapDiscoveryTokenDto(fact)).toEqual(dto);
    expect(JSON.stringify(dto)).not.toMatch(/private|createdAt|blockHash|rawPairToken/);
    expect(
      mapDiscoveryTokenDto(candidate(1, { blockNumber: 9_007_199_254_740_993n }))?.evidence
        .blockNumber,
    ).toBe("9007199254740993");
  });

  it("preserves native quote semantics and maps a nonzero ERC-20 identity", () => {
    expect(mapDiscoveryTokenDto(candidate())?.launch.quoteAsset).toEqual({ kind: "native" });
    expect(
      mapDiscoveryTokenDto(
        candidate(1, {
          quoteKind: "erc20",
          rawPairToken: address(300),
          quoteChainId: 4663,
          quoteAddress: address(300),
        }),
      )?.launch.quoteAsset,
    ).toEqual({ kind: "erc20", chainId: 4663, address: address(300) });
  });

  it.each([
    { disposition: "quarantined" },
    { canonicalStatus: "orphaned" },
    { chainId: 1 },
    { sourceChainId: 1 },
    { evidenceChainId: 1 },
    { protocol: "other" },
    { generation: "pons-v1" },
    { factoryAddress: address(3) },
    { emitterAddress: address(3) },
    { tokenAddress: zeroAddress },
    { tokenAddress: "0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1c" },
    { curveAddress: "malformed" },
    { deployerAddress: zeroAddress },
    { rawPairToken: address(300) },
    { quoteChainId: 4663, quoteAddress: address(300) },
    {
      quoteKind: "erc20",
      rawPairToken: zeroAddress,
      quoteChainId: 4663,
      quoteAddress: zeroAddress,
    },
    { quoteKind: "erc20", rawPairToken: address(300), quoteChainId: 1, quoteAddress: address(300) },
    {
      quoteKind: "erc20",
      rawPairToken: address(300),
      quoteChainId: 4663,
      quoteAddress: address(301),
    },
    { blockNumber: -1n },
    { logIndex: -1 },
    { blockHash: "bad" },
    { transactionHash: "bad" },
  ] satisfies Partial<PersistedDiscoveryCandidate>[])(
    "fails closed for invalid persisted fields %o",
    (overrides) => {
      expect(mapDiscoveryTokenDto(candidate(1, overrides))).toBeNull();
    },
  );

  it("uses a bounded, deterministic v1 cursor with lossless block numbers", () => {
    const position = {
      blockNumber: 9_223_372_036_854_775_807n,
      logIndex: 2_147_483_647,
      tokenAddress: address(1),
    };
    const cursor = encodeDiscoveryCursor(position);
    expect(cursor.length).toBeLessThanOrEqual(256);
    expect(encodeDiscoveryCursor(position)).toBe(cursor);
    expect(parseDiscoveryCursor(cursor)).toEqual({ kind: "valid", position });
    expect(parseDiscoveryCursor(undefined)).toEqual({ kind: "valid", position: null });
  });

  it.each([null, 1, "", "bad!", "a".repeat(257), "W10", "bnVsbA", "e30"])(
    "rejects malformed cursor %o",
    (cursor) => {
      expect(parseDiscoveryCursor(cursor)).toEqual({
        kind: "invalid_input",
        reason: "invalid_cursor",
      });
    },
  );

  it.each([
    { v: 2 },
    { chainId: 1 },
    { block: "01" },
    { block: "-1" },
    { block: "9223372036854775808" },
    { log: -1 },
    { log: 0.5 },
    { log: 2_147_483_648 },
    { token: zeroAddress },
    { token: "bad" },
    { secret: "unexpected" },
  ])("rejects invalid cursor payload %o", (override) => {
    const payload = { v: 1, chainId: 4663, block: "1", log: 1, token: address(1), ...override };
    const cursor = Buffer.from(JSON.stringify(payload)).toString("base64url");
    expect(parseDiscoveryCursor(cursor).kind).toBe("invalid_input");
  });

  it("advances over a rejected boundary record without consuming the lookahead", () => {
    const facts = Array.from({ length: 21 }, (_, i) =>
      candidate(i + 1, { deployerAddress: zeroAddress }),
    );
    const result = page(mapDiscoveryPage(facts));
    expect(result.tokens).toEqual([]);
    expect(result.pageInfo.hasNextPage).toBe(true);
    expect(parseDiscoveryCursor(result.pageInfo.nextCursor)).toEqual({
      kind: "valid",
      position: { blockNumber: 980n, logIndex: 6, tokenAddress: address(20) },
    });
    expect(mapDiscoveryPage([...facts, candidate(22)])).toEqual({ kind: "unavailable" });
  });
});

describe("Discovery query over the actual MP-003A PostgreSQL schema", () => {
  let db: PGlite;
  const queryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    return (await db.sql(strings, ...values)).rows;
  });
  const client = { $queryRaw: queryRaw } as DiscoveryQueryClient;

  beforeAll(async () => {
    db = await PGlite.create({ parsers: { [types.INT8]: BigInt } });
    const directory = fileURLToPath(
      new URL("../../../../packages/db/prisma/migrations/", import.meta.url),
    );
    for (const migration of readdirSync(directory).sort()) {
      await db.exec(readFileSync(`${directory}/${migration}/migration.sql`, "utf8"));
    }
  }, 30_000);

  beforeEach(async () => {
    await db.exec('TRUNCATE "SourceDeployment", "Asset", "RawLogEvidence" CASCADE');
    await db.sql`
      INSERT INTO "SourceDeployment" (
        id, "chainId", protocol, generation, "factoryAddress", "descriptorVersion",
        "runtimeHash", "runtimeHashAlgorithm", "runtimeVerifiedBlock", "runtimeVerifiedHash",
        "deploymentProvenance", "deploymentSourceCommit", "deploymentReviewedAt"
      ) VALUES (
        'source', ${4663}, 'pons', ${ponsV2Deployment.generation}, ${ponsV2Deployment.factory},
        ${ponsV2Deployment.adapterVersion}, ${ponsV2Deployment.runtimeCodeHash}, 'keccak256',
        ${ponsV2Deployment.runtimeVerifiedBlock}, ${ponsV2Deployment.knownLaunch.blockHash},
        ${ponsV2Deployment.deploymentProvenance}, ${ponsV2Deployment.candidateSourceCommit},
        ${ponsV2Deployment.deploymentProvenanceReviewedAt}
      )
    `;
    await db.exec(`
      INSERT INTO "AbiFragmentSet" VALUES ('abi', 'source', 'abi-1', 'reviewed', 'reviewed', NOW(), true);
      INSERT INTO "ProcessingIdentity" (
        id, fingerprint, "sourceDeploymentId", "abiFragmentSetId", "adapterVersion",
        "verificationPolicy", "finalityPolicy", "normalizationVersion", "derivationSchema"
      ) VALUES ('processing', 'identity-1', 'source', 'abi', 'adapter-1', 'verified-1', 'finality-1', 'normalization-1', 'derivation-1');
    `);
    queryRaw.mockClear();
  });

  afterAll(async () => {
    await db?.close();
  });

  async function seed(
    index: number,
    overrides: Partial<PersistedDiscoveryCandidate> = {},
    options: {
      tokenId?: string;
      evidenceId?: string;
      processingId?: string;
    } = {},
  ) {
    const fact = candidate(index, overrides);
    const tokenId = options.tokenId ?? `token-${index}`;
    const evidenceId = options.evidenceId ?? `evidence-${index}`;
    await db.sql`INSERT INTO "Asset" (id, "chainId", "tokenAddress")
      VALUES (${tokenId}, ${fact.chainId}, ${fact.tokenAddress}) ON CONFLICT (id) DO NOTHING`;
    const quoteId = fact.quoteAddress === null ? null : `quote-${index}`;
    if (quoteId)
      await db.sql`INSERT INTO "Asset" (id, "chainId", "tokenAddress")
      VALUES (${quoteId}, ${fact.quoteChainId}, ${fact.quoteAddress})`;
    await db.sql`INSERT INTO "RawLogEvidence" (
      id, "chainId", "blockNumber", "blockHash", "transactionHash", "logIndex",
      "emitterAddress", "topicsJson", data, "contentHash", "canonicalStatus"
    ) VALUES (
      ${evidenceId}, ${fact.evidenceChainId}, ${fact.blockNumber}, ${fact.blockHash},
      ${fact.transactionHash}, ${fact.logIndex}, ${fact.emitterAddress}, '[]', '0x', 'internal', ${fact.canonicalStatus}
    ) ON CONFLICT (id) DO NOTHING`;
    await db.sql`INSERT INTO "ProcessingOutcome" (id, "rawLogEvidenceId", "processingIdentityId", disposition)
      VALUES (${`outcome-${index}`}, ${evidenceId}, ${options.processingId ?? "processing"}, ${fact.disposition})`;
    await db.sql`INSERT INTO "PonsV2LaunchFact" (
      id, "processingOutcomeId", "sourceDeploymentId", "tokenAssetId", "deployerAddress", "curveAddress",
      "rawPairToken", "quoteKind", "quoteAssetId", "launchConfigId", "graduationThreshold",
      "finalityPolicy", "adapterVersion", "abiVersion", "derivationVersion"
    ) VALUES (
      ${`fact-${index}`}, ${`outcome-${index}`}, 'source', ${tokenId}, ${fact.deployerAddress}, ${fact.curveAddress},
      ${fact.rawPairToken}, ${fact.quoteKind}, ${quoteId}, '1', '1000', 'finality-1', ${ponsV2Deployment.adapterVersion}, 'abi-1', 'derivation-1'
    )`;
  }

  it("returns an empty page or the verified canonical native launch using one bounded query", async () => {
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
    await seed(1);
    expect(page(await findDiscovery(client)).tokens).toEqual([mapDiscoveryTokenDto(candidate())]);
    const [strings, ...values] = queryRaw.mock.calls.at(-1)!;
    expect(strings.join("?")).toContain("LIMIT ?");
    expect(values.at(-1)).toBe(DISCOVERY_PAGE_SIZE + 1);
    expect(values).toContain(ponsV2Deployment.runtimeCodeHash);
  });

  it("keeps a consistent launch eligible with distinct source and pipeline adapter versions", async () => {
    await seed(1);
    const versions = await db.query<{ sourceAdapter: string; pipelineAdapter: string }>(`
      SELECT fact."adapterVersion" AS "sourceAdapter", processing."adapterVersion" AS "pipelineAdapter"
      FROM "PonsV2LaunchFact" fact
      JOIN "ProcessingOutcome" outcome ON outcome.id = fact."processingOutcomeId"
      JOIN "ProcessingIdentity" processing ON processing.id = outcome."processingIdentityId"
    `);
    expect(versions.rows[0].sourceAdapter).toBe(ponsV2Deployment.adapterVersion);
    expect(versions.rows[0].sourceAdapter).not.toBe(versions.rows[0].pipelineAdapter);
    expect(page(await findDiscovery(client)).tokens).toEqual([mapDiscoveryTokenDto(candidate())]);
  });

  it("excludes a processing identity linked to an ABI set from another deployment", async () => {
    await seed(1);
    await db.exec(`
      INSERT INTO "SourceDeployment" (
        id, "chainId", protocol, generation, "factoryAddress", "descriptorVersion",
        "runtimeHash", "runtimeHashAlgorithm", "runtimeVerifiedBlock", "runtimeVerifiedHash",
        "deploymentProvenance", "deploymentSourceCommit", "deploymentReviewedAt"
      ) SELECT
        'other-source', "chainId", protocol, generation, "factoryAddress", 'other-descriptor',
        "runtimeHash", "runtimeHashAlgorithm", "runtimeVerifiedBlock", "runtimeVerifiedHash",
        "deploymentProvenance", "deploymentSourceCommit", "deploymentReviewedAt"
      FROM "SourceDeployment" WHERE id = 'source';
      INSERT INTO "AbiFragmentSet" VALUES ('other-abi', 'other-source', 'abi-1', 'reviewed', 'reviewed', NOW(), true);
      UPDATE "ProcessingIdentity" SET "abiFragmentSetId" = 'other-abi' WHERE id = 'processing';
    `);
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it.each([
    ['"adapterVersion"', "unrelated-source-adapter"],
    ['"abiVersion"', "unrelated-abi"],
    ['"finalityPolicy"', "unrelated-finality"],
    ['"derivationVersion"', "unrelated-derivation"],
  ])("excludes a launch with inconsistent fact provenance %s", async (column, value) => {
    await seed(1);
    // Fixed fixture columns; persisted values remain parameters.
    await db.query(`UPDATE "PonsV2LaunchFact" SET ${column} = $1 WHERE id = 'fact-1'`, [value]);
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it("excludes an ABI fragment set that is not live-verified", async () => {
    await seed(1);
    await db.exec('UPDATE "AbiFragmentSet" SET "liveVerified" = false WHERE id = \'abi\'');
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it("rejects inconsistent provenance before global ambiguity resolution", async () => {
    await seed(1);
    await seed(2, { tokenAddress: address(1) }, { tokenId: "token-1" });
    await db.exec(
      "UPDATE \"PonsV2LaunchFact\" SET \"abiVersion\" = 'unrelated-abi' WHERE id = 'fact-2'",
    );
    expect(page(await findDiscovery(client)).tokens).toEqual([mapDiscoveryTokenDto(candidate())]);
  });

  it("rejects inconsistent provenance before the candidate page limit", async () => {
    for (let i = 1; i <= 21; i++) await seed(i);
    await db.exec(
      "UPDATE \"PonsV2LaunchFact\" SET \"finalityPolicy\" = 'unrelated-finality' WHERE id = 'fact-1'",
    );
    const result = page(await findDiscovery(client));
    expect(result.tokens.map((token) => token.identity.address)).toEqual(
      Array.from({ length: 20 }, (_, i) => address(i + 2)),
    );
    expect(result.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });
  });

  it.each([
    { disposition: "quarantined" },
    { canonicalStatus: "orphaned" },
    { chainId: 1 },
    { evidenceChainId: 1 },
    { emitterAddress: address(3) },
    { tokenAddress: zeroAddress },
    { curveAddress: "malformed" },
    { deployerAddress: zeroAddress },
    { rawPairToken: address(300) },
    { quoteChainId: 4663, quoteAddress: address(300) },
    {
      quoteKind: "erc20",
      rawPairToken: zeroAddress,
      quoteChainId: 4663,
      quoteAddress: zeroAddress,
    },
    { quoteKind: "erc20", rawPairToken: address(300), quoteChainId: 1, quoteAddress: address(300) },
    {
      quoteKind: "erc20",
      rawPairToken: address(300),
      quoteChainId: 4663,
      quoteAddress: address(301),
    },
  ] satisfies Partial<PersistedDiscoveryCandidate>[])(
    "excludes ineligible persisted launch %o",
    async (overrides) => {
      await seed(1, overrides);
      expect(page(await findDiscovery(client)).tokens).toEqual([]);
    },
  );

  it.each([
    ['"chainId"', 1],
    ["protocol", "other"],
    ["generation", "pons-v1"],
    ['"factoryAddress"', address(3)],
    ['"descriptorVersion"', "unreviewed"],
    ['"runtimeHash"', hash(3)],
    ['"runtimeHashAlgorithm"', "sha256"],
    ['"runtimeVerifiedBlock"', 1n],
    ['"runtimeVerifiedHash"', hash(3)],
    ['"proxyImplementation"', address(3)],
    ['"proxyImplementationHash"', hash(3)],
  ])("excludes a wrong or unreviewed source %s", async (column, value) => {
    await seed(1);
    // Column names are fixed test fixtures; values remain parameters.
    await db.query(`UPDATE "SourceDeployment" SET ${column} = $1`, [value]);
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it("returns an ERC-20 quote identity", async () => {
    await seed(1, {
      quoteKind: "erc20",
      rawPairToken: address(300),
      quoteChainId: 4663,
      quoteAddress: address(300),
    });
    expect(page(await findDiscovery(client)).tokens[0]?.launch.quoteAsset).toEqual({
      kind: "erc20",
      chainId: 4663,
      address: address(300),
    });
  });

  it("orders by immutable block/log with the canonical address tie-breaker regardless of insertion time", async () => {
    await seed(3, { blockNumber: 10n, logIndex: 2 });
    await seed(2, { blockNumber: 10n, logIndex: 2 });
    await seed(4, { blockNumber: 10n, logIndex: 3 });
    await seed(1, { blockNumber: 9n, logIndex: 100 });
    const read = () => findDiscovery(client);
    expect(page(await read()).tokens.map((token) => token.identity.address)).toEqual([
      address(4),
      address(2),
      address(3),
      address(1),
    ]);
    await db.exec(
      "UPDATE \"PonsV2LaunchFact\" SET \"createdAt\" = NOW() + INTERVAL '1 year' WHERE id = 'fact-1'",
    );
    expect(await read()).toEqual(await read());
    expect(page(await read()).tokens[3]?.identity.address).toBe(address(1));
  });

  it("paginates through a tied block/log without losing or duplicating the lookahead item", async () => {
    for (let i = 25; i >= 1; i--) await seed(i, { blockNumber: 100n, logIndex: 6 });
    const first = page(await findDiscovery(client));
    expect(first.tokens).toHaveLength(20);
    expect(first.pageInfo.hasNextPage).toBe(true);
    const next = page(await findDiscovery(client, { cursor: first.pageInfo.nextCursor }));
    expect(next.tokens).toHaveLength(5);
    expect(next.tokens[0]?.identity.address).toBe(address(21));
    expect(next.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });
    expect([...first.tokens, ...next.tokens].map((token) => token.identity.address)).toEqual(
      Array.from({ length: 25 }, (_, i) => address(i + 1)),
    );
    expect(queryRaw).toHaveBeenCalledTimes(2);
    const [strings, ...values] = queryRaw.mock.calls[1];
    expect(strings.join("?")).not.toContain(address(20));
    expect(values).toContain(address(20));
  });

  it("moves past a rejected last candidate and preserves the next boundary item", async () => {
    for (let i = 1; i <= 21; i++) await seed(i, i === 20 ? { curveAddress: "malformed" } : {});
    const first = page(await findDiscovery(client));
    expect(first.tokens).toHaveLength(19);
    const next = page(await findDiscovery(client, { cursor: first.pageInfo.nextCursor }));
    expect(next.tokens.map((token) => token.identity.address)).toEqual([address(21)]);
  });

  it("suppresses a canonical token with versions on opposite sides of a cursor", async () => {
    for (let i = 1; i <= 22; i++) await seed(i);
    await seed(23, { tokenAddress: address(1) }, { tokenId: "token-1" });
    const first = page(await findDiscovery(client));
    const next = page(await findDiscovery(client, { cursor: first.pageInfo.nextCursor }));
    expect([...first.tokens, ...next.tokens].map((token) => token.identity.address)).toEqual(
      Array.from({ length: 21 }, (_, i) => address(i + 2)),
    );
  });

  it("suppresses reprocessing versions even when they produce identical DTOs", async () => {
    await seed(1);
    await db.exec(`INSERT INTO "ProcessingIdentity" (
      id, fingerprint, "sourceDeploymentId", "abiFragmentSetId", "adapterVersion",
      "verificationPolicy", "finalityPolicy", "normalizationVersion", "derivationSchema"
    ) VALUES ('next-processing', 'identity-2', 'source', 'abi', 'adapter-2', 'verified-2', 'finality-1', 'normalization-2', 'derivation-1')`);
    await seed(
      2,
      { tokenAddress: address(1) },
      { tokenId: "token-1", evidenceId: "evidence-1", processingId: "next-processing" },
    );
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it("normalizes case variants for canonical identity ambiguity", async () => {
    const token = address(0xabc);
    await seed(1, { tokenAddress: token });
    await seed(2, { tokenAddress: token.toLowerCase() });
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it("does not treat an ineligible alternative as an ambiguity", async () => {
    await seed(1);
    await seed(
      2,
      { tokenAddress: address(1), canonicalStatus: "orphaned" },
      { tokenId: "token-1" },
    );
    expect(page(await findDiscovery(client)).tokens).toHaveLength(1);
  });

  it("fails closed for a valid token with a malformed structurally eligible interpretation", async () => {
    await seed(1);
    await seed(2, { tokenAddress: address(1), curveAddress: "malformed" }, { tokenId: "token-1" });
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
  });

  it("bounds selected persisted strings before returning query results", async () => {
    await seed(1, { deployerAddress: "x".repeat(100_000) });
    await seed(2, { blockHash: "x".repeat(100_000) });
    expect(page(await findDiscovery(client)).tokens).toEqual([]);
    expect(await queryRaw.mock.results.at(-1)?.value).toEqual([]);
  });

  it("keeps consumed launches below the cursor when a newer launch is inserted", async () => {
    for (let i = 1; i <= 21; i++) await seed(i);
    const first = page(await findDiscovery(client));
    await seed(22, { blockNumber: 9_007_199_254_740_993n });
    const next = page(await findDiscovery(client, { cursor: first.pageInfo.nextCursor }));
    expect(next.tokens.map((token) => token.identity.address)).toEqual([address(21)]);
    const refreshed = page(await findDiscovery(client));
    expect(refreshed.tokens[0]?.evidence.blockNumber).toBe("9007199254740993");
  });

  it("validates cursors before database access and returns controlled failures", async () => {
    expect(await findDiscovery(client, { cursor: "bad!" })).toEqual({
      kind: "invalid_input",
      reason: "invalid_cursor",
    });
    expect(await getDiscovery({ cursor: "bad!" })).toEqual({
      kind: "invalid_input",
      reason: "invalid_cursor",
    });
    expect(queryRaw).not.toHaveBeenCalled();
    expect(await getDiscovery()).toEqual({ kind: "unavailable" });
    const failingClient: DiscoveryQueryClient = {
      $queryRaw: async () => {
        throw new Error("postgresql://private-secret");
      },
    };
    expect(await findDiscovery(failingClient)).toEqual({ kind: "unavailable" });
  });
});

describe("Discovery access boundary", () => {
  it("enforces server-only query code, a lazy DB import, and no RPC or API entry point", () => {
    const server = readFileSync(new URL("./discovery.server.ts", import.meta.url), "utf8");
    const contract = readFileSync(new URL("./discovery.ts", import.meta.url), "utf8");
    expect(server).toContain('import "server-only"');
    expect(server).toContain('await import("@market-pigeon/db")');
    expect(server).not.toContain("import { prisma }");
    expect(server).not.toMatch(/export\s+.*prisma/);
    expect(contract).not.toContain("@market-pigeon/db");
    expect(server + contract).not.toMatch(/ROBINHOOD_RPC_URL|createPublicClient|fetch\(|getLogs\(/);
    const app = fileURLToPath(new URL("../../app/", import.meta.url));
    for (const file of readdirSync(app, { recursive: true }).filter(
      (file) => /\.[jt]sx?$/.test(String(file)) && !/\.(test|spec)\.[jt]sx?$/.test(String(file)),
    )) {
      const source = readFileSync(`${app}/${file}`, "utf8");
      if (/['"]use client['"]/.test(source)) {
        expect(source).not.toMatch(/@market-pigeon\/db|discovery\.server/);
      }
      // MP-006B authorizes only the Discovery Server Component to call the entry point.
      if (String(file).replaceAll("\\", "/") !== "discovery/page.tsx") {
        expect(source).not.toMatch(/discovery\.server/);
      }
    }
  });
});
