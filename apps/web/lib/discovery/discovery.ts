import { ponsV2Deployment } from "@market-pigeon/chain";
import { getAddress, isAddress, zeroAddress } from "viem";

export const DISCOVERY_PAGE_SIZE = 20;
const MAX_BLOCK_NUMBER = 9_223_372_036_854_775_807n;
const MAX_LOG_INDEX = 2_147_483_647;
const MAX_CURSOR_LENGTH = 256;

export type DiscoveryTokenDto = {
  schemaVersion: 1;
  identity: { chainId: number; address: string };
  source: { protocol: string; generation: string };
  launch: {
    deployerAddress: string;
    curveAddress: string;
    quoteAsset: { kind: "native" } | { kind: "erc20"; chainId: number; address: string };
  };
  verification: {
    disposition: "verified";
    canonicality: "canonical_at_verification";
  };
  evidence: { blockNumber: string; logIndex: number };
};

export type DiscoveryResult =
  | {
      kind: "page";
      tokens: DiscoveryTokenDto[];
      pageInfo: { hasNextPage: boolean; nextCursor: string | null };
    }
  | { kind: "invalid_input"; reason: "invalid_cursor" }
  | { kind: "unavailable" };

/** Internal, explicitly selected read shape; never a presentation contract. */
export type PersistedDiscoveryCandidate = {
  chainId: number;
  tokenAddress: string;
  sourceChainId: number;
  protocol: string;
  generation: string;
  factoryAddress: string;
  deployerAddress: string;
  curveAddress: string;
  rawPairToken: string;
  quoteKind: string;
  quoteChainId: number | null;
  quoteAddress: string | null;
  disposition: string;
  evidenceChainId: number;
  canonicalStatus: string;
  blockNumber: bigint;
  blockHash: string;
  transactionHash: string;
  logIndex: number;
  emitterAddress: string;
};

export type DiscoveryPosition = {
  blockNumber: bigint;
  logIndex: number;
  tokenAddress: string;
};

function nonzeroAddress(value: unknown): string | null {
  if (typeof value !== "string" || value.length !== 42 || !isAddress(value)) return null;
  const address = getAddress(value);
  return address === zeroAddress ? null : address;
}

function validPosition(position: DiscoveryPosition): boolean {
  return (
    typeof position.blockNumber === "bigint" &&
    position.blockNumber >= 0n &&
    position.blockNumber <= MAX_BLOCK_NUMBER &&
    Number.isInteger(position.logIndex) &&
    position.logIndex >= 0 &&
    position.logIndex <= MAX_LOG_INDEX &&
    typeof position.tokenAddress === "string" &&
    nonzeroAddress(position.tokenAddress.toLowerCase()) !== null
  );
}

/** Cursor identity is lowercase; DTO addresses use viem's canonical checksum. */
export function encodeDiscoveryCursor(position: DiscoveryPosition): string {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      chainId: ponsV2Deployment.chainId,
      block: position.blockNumber.toString(),
      log: position.logIndex,
      token: position.tokenAddress.toLowerCase(),
    }),
  ).toString("base64url");
}

export function parseDiscoveryCursor(
  input: unknown,
):
  | { kind: "valid"; position: DiscoveryPosition | null }
  | Extract<DiscoveryResult, { kind: "invalid_input" }> {
  if (input === undefined) return { kind: "valid", position: null };
  const invalid = { kind: "invalid_input", reason: "invalid_cursor" } as const;
  if (
    typeof input !== "string" ||
    input.length === 0 ||
    input.length > MAX_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(input)
  )
    return invalid;

  try {
    const value = JSON.parse(Buffer.from(input, "base64url").toString("utf8"));
    if (
      value === null ||
      typeof value !== "object" ||
      value.v !== 1 ||
      value.chainId !== ponsV2Deployment.chainId ||
      typeof value.block !== "string" ||
      !/^(0|[1-9][0-9]{0,18})$/.test(value.block) ||
      typeof value.token !== "string" ||
      value.token !== value.token.toLowerCase()
    )
      return invalid;
    const position = {
      blockNumber: BigInt(value.block),
      logIndex: value.log,
      tokenAddress: value.token,
    };
    // Re-encoding also rejects extra fields, alternate JSON and noncanonical base64.
    if (!validPosition(position) || encodeDiscoveryCursor(position) !== input) return invalid;
    return { kind: "valid", position };
  } catch {
    return invalid;
  }
}

/** Malformed required persisted data fails closed for the record. */
export function mapDiscoveryTokenDto(fact: PersistedDiscoveryCandidate): DiscoveryTokenDto | null {
  const address = nonzeroAddress(fact.tokenAddress);
  const deployerAddress = nonzeroAddress(fact.deployerAddress);
  const curveAddress = nonzeroAddress(fact.curveAddress);
  const factoryAddress = nonzeroAddress(fact.factoryAddress);
  const emitterAddress = nonzeroAddress(fact.emitterAddress);
  if (
    fact.chainId !== ponsV2Deployment.chainId ||
    fact.sourceChainId !== fact.chainId ||
    fact.evidenceChainId !== fact.chainId ||
    fact.protocol !== "pons" ||
    fact.generation !== ponsV2Deployment.generation ||
    factoryAddress !== ponsV2Deployment.factory ||
    emitterAddress !== factoryAddress ||
    fact.disposition !== "verified" ||
    fact.canonicalStatus !== "canonical_at_verification" ||
    !address ||
    !deployerAddress ||
    !curveAddress ||
    !validPosition(fact) ||
    !/^0x[0-9a-fA-F]{64}$/.test(fact.blockHash) ||
    !/^0x[0-9a-fA-F]{64}$/.test(fact.transactionHash)
  )
    return null;

  let quoteAsset: DiscoveryTokenDto["launch"]["quoteAsset"];
  if (
    fact.quoteKind === "native" &&
    fact.rawPairToken === zeroAddress &&
    fact.quoteChainId === null &&
    fact.quoteAddress === null
  ) {
    quoteAsset = { kind: "native" };
  } else if (fact.quoteKind === "erc20" && fact.quoteChainId === fact.chainId) {
    const quoteAddress = nonzeroAddress(fact.quoteAddress);
    if (!quoteAddress || nonzeroAddress(fact.rawPairToken) !== quoteAddress) return null;
    quoteAsset = { kind: "erc20", chainId: fact.chainId, address: quoteAddress };
  } else {
    return null;
  }

  return {
    schemaVersion: 1,
    identity: { chainId: fact.chainId, address },
    source: { protocol: fact.protocol, generation: fact.generation },
    launch: { deployerAddress, curveAddress, quoteAsset },
    verification: { disposition: "verified", canonicality: "canonical_at_verification" },
    evidence: { blockNumber: fact.blockNumber.toString(), logIndex: fact.logIndex },
  };
}

/** No refill loop: progress follows consumed candidates, including rejected records. */
export function mapDiscoveryPage(candidates: PersistedDiscoveryCandidate[]): DiscoveryResult {
  if (candidates.length > DISCOVERY_PAGE_SIZE + 1) return { kind: "unavailable" };
  const consumed = candidates.slice(0, DISCOVERY_PAGE_SIZE);
  const hasNextPage = candidates.length > DISCOVERY_PAGE_SIZE;
  const last = consumed.at(-1);
  if (hasNextPage && (!last || !validPosition(last))) return { kind: "unavailable" };
  return {
    kind: "page",
    tokens: consumed.flatMap((fact) => {
      const dto = mapDiscoveryTokenDto(fact);
      return dto ? [dto] : [];
    }),
    pageInfo: {
      hasNextPage,
      nextCursor: hasNextPage ? encodeDiscoveryCursor(last!) : null,
    },
  };
}
