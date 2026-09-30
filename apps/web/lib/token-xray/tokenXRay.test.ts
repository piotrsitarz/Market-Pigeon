import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { getAddress } from "viem";
import { describe, expect, it, vi } from "vitest";

import {
  findTokenXRay,
  mapTokenXRayDto,
  normalizeTokenXRayIdentity,
  type EligiblePonsV2LaunchFact,
  type TokenXRayQueryClient,
} from "./tokenXRay";

const tokenAddress = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const quoteAddress = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const factoryAddress = "0xcccccccccccccccccccccccccccccccccccccccc";
const curveAddress = "0xdddddddddddddddddddddddddddddddddddddddd";
const deployerAddress = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const emitterAddress = "0xffffffffffffffffffffffffffffffffffffffff";
const ponsV2FactoryAddress = "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e";

function launchFact(
  overrides: Partial<EligiblePonsV2LaunchFact> = {},
): EligiblePonsV2LaunchFact & Record<string, unknown> {
  return {
    curveAddress,
    deployerAddress,
    quoteKind: "native",
    finalityPolicy: "mp-003a-finality-1",
    adapterVersion: "mp-003a-1",
    abiVersion: "pons-v2-abi-1",
    derivationVersion: "pons-v2-launch-1",
    tokenAsset: {
      chainId: 4663,
      tokenAddress,
    },
    quoteAsset: null,
    sourceDeployment: {
      protocol: "pons",
      generation: "pons-v2",
      factoryAddress,
    },
    processingOutcome: {
      disposition: "verified",
      rawLogEvidence: {
        chainId: 4663,
        canonicalStatus: "canonical_at_verification",
        blockNumber: 67_363_698n,
        blockHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
        transactionHash: "0x2222222222222222222222222222222222222222222222222222222222222222",
        logIndex: 6,
        emitterAddress,
        topicsJson: "internal-only",
        data: "internal-only",
        contentHash: "internal-only",
      },
      quarantineCode: null,
      quarantineJson: "internal-only",
    },
    id: "persistence-only",
    rawPairToken: "0x0000000000000000000000000000000000000000",
    createdAt: new Date("2026-09-29T00:00:00.000Z"),
    ...overrides,
  } as EligiblePonsV2LaunchFact & Record<string, unknown>;
}

function queryClient(records: EligiblePonsV2LaunchFact[]) {
  const findMany = vi.fn(
    async (args: Parameters<TokenXRayQueryClient["ponsV2LaunchFact"]["findMany"]>[0]) => {
      void args;
      return records;
    },
  );
  return {
    client: {
      ponsV2LaunchFact: {
        findMany,
      },
    } as TokenXRayQueryClient,
    findMany,
  };
}

describe("MP-004 token X-Ray query", () => {
  it("looks up a valid canonical identity and normalizes its address", async () => {
    const { client, findMany } = queryClient([launchFact()]);

    const result = await findTokenXRay(client, { chainId: 4663, tokenAddress });

    expect(result).toMatchObject({
      kind: "found",
      token: {
        identity: { chainId: 4663, address: getAddress(tokenAddress) },
      },
    });
    expect(findMany).toHaveBeenCalledOnce();
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      take: 2,
      where: {
        sourceDeployment: {
          is: {
            chainId: 4663,
            factoryAddress: ponsV2FactoryAddress,
            generation: "pons-v2",
          },
        },
        processingOutcome: {
          is: {
            disposition: "verified",
            rawLogEvidence: {
              is: { chainId: 4663, canonicalStatus: "canonical_at_verification" },
            },
          },
        },
      },
    });
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty("orderBy");
  });

  it("normalizes lower-case input to the canonical address form", () => {
    expect(normalizeTokenXRayIdentity({ chainId: 4663, tokenAddress })).toEqual({
      kind: "valid",
      identity: { chainId: 4663, tokenAddress: getAddress(tokenAddress) },
    });
  });

  it("rejects an invalid address before querying", async () => {
    const { client, findMany } = queryClient([]);

    await expect(
      findTokenXRay(client, { chainId: 4663, tokenAddress: "not-an-address" }),
    ).resolves.toEqual({
      kind: "invalid_input",
      reason: "invalid_address",
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("rejects invalid and unsupported chains before querying", async () => {
    const { client, findMany } = queryClient([]);

    await expect(findTokenXRay(client, { chainId: "4663", tokenAddress })).resolves.toEqual({
      kind: "invalid_input",
      reason: "invalid_chain",
    });
    await expect(findTokenXRay(client, { chainId: 1, tokenAddress })).resolves.toEqual({
      kind: "invalid_input",
      reason: "unsupported_chain",
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("returns not found when no eligible launch fact exists", async () => {
    const { client } = queryClient([]);

    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("fails closed when more than one eligible launch fact exists", async () => {
    const { client } = queryClient([launchFact(), launchFact({ curveAddress: factoryAddress })]);

    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "ambiguous",
    });
  });

  it("does not accept a non-verified processing outcome", async () => {
    const fact = launchFact();
    fact.processingOutcome.disposition = "quarantined";
    const { client } = queryClient([fact]);

    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("does not accept evidence that was not canonical at verification", async () => {
    const fact = launchFact();
    fact.processingOutcome.rawLogEvidence.canonicalStatus = "orphaned";
    const { client } = queryClient([fact]);

    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("does not accept evidence from another chain", async () => {
    const fact = launchFact();
    fact.processingOutcome.rawLogEvidence.chainId = 1;
    const { client } = queryClient([fact]);

    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("maps the reviewed native quote-asset sentinel as native", () => {
    expect(mapTokenXRayDto(launchFact()).launch.quoteAsset).toEqual({ kind: "native" });
  });

  it("rejects a native quote kind with an ERC-20 quote asset relation", async () => {
    const fact = launchFact({ quoteAsset: { chainId: 4663, tokenAddress: quoteAddress } });
    const { client } = queryClient([fact]);

    expect(() => mapTokenXRayDto(fact)).toThrow("Cannot map an ineligible launch fact");
    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("maps an ERC-20 quote asset by canonical chain and address", () => {
    const fact = launchFact({
      quoteKind: "erc20",
      quoteAsset: { chainId: 4663, tokenAddress: quoteAddress },
    });

    expect(mapTokenXRayDto(fact).launch.quoteAsset).toEqual({
      kind: "erc20",
      chainId: 4663,
      address: getAddress(quoteAddress),
    });
  });

  it("rejects an ERC-20 quote asset from another chain", async () => {
    const fact = launchFact({
      quoteKind: "erc20",
      quoteAsset: { chainId: 1, tokenAddress: quoteAddress },
    });
    const { client } = queryClient([fact]);

    expect(() => mapTokenXRayDto(fact)).toThrow("Cannot map an ineligible launch fact");
    await expect(findTokenXRay(client, { chainId: 4663, tokenAddress })).resolves.toEqual({
      kind: "not_found",
    });
  });

  it("converts the block bigint and exposes only the approved DTO fields", () => {
    const dto = mapTokenXRayDto(launchFact());

    expect(dto.evidence.blockNumber).toBe("67363698");
    expect(dto).toEqual({
      schemaVersion: 1,
      identity: { chainId: 4663, address: getAddress(tokenAddress) },
      source: {
        protocol: "pons",
        generation: "pons-v2",
        factoryAddress: getAddress(factoryAddress),
      },
      launch: {
        deployerAddress: getAddress(deployerAddress),
        curveAddress: getAddress(curveAddress),
        quoteAsset: { kind: "native" },
      },
      verification: {
        disposition: "verified",
        canonicality: "canonical_at_verification",
        finalityPolicy: "mp-003a-finality-1",
        adapterVersion: "mp-003a-1",
        abiVersion: "pons-v2-abi-1",
        derivationVersion: "pons-v2-launch-1",
      },
      evidence: {
        blockNumber: "67363698",
        blockHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
        transactionHash: "0x2222222222222222222222222222222222222222222222222222222222222222",
        logIndex: 6,
        emitterAddress: getAddress(emitterAddress),
      },
    });
    expect(JSON.stringify(dto)).not.toMatch(
      /persistence-only|internal-only|rawPairToken|createdAt|quarantine/,
    );
  });

  it("keeps the Prisma entry point server-only and defers its database import", () => {
    const serverModule = readFileSync(
      fileURLToPath(new URL("./tokenXRay.server.ts", import.meta.url)),
      "utf8",
    );

    expect(serverModule).toContain('import "server-only"');
    expect(serverModule).not.toContain('import { prisma } from "@market-pigeon/db"');
    expect(serverModule).toContain('await import("@market-pigeon/db")');
  });
});
