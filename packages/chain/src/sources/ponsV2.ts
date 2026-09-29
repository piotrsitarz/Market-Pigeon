import {
  decodeEventLog,
  getAddress,
  isAddress,
  keccak256,
  parseAbi,
  zeroAddress,
  type Address,
  type PublicClient,
} from "viem";

import { ROBINHOOD_CHAIN_ID } from "../robinhoodChain.js";
import { DeterministicContractCallFailure, MalformedProviderResultFailure } from "../client.js";

// Candidate source: https://github.com/ponsdotdev/pons-labs/blob/162310fbd1217717e2f5e4cde794d6a11322b469/contractsV2/src/v2/PonsV2LaunchFactory.sol
// and https://github.com/ponsdotdev/pons-labs/blob/162310fbd1217717e2f5e4cde794d6a11322b469/contractsV2/src/v2/interfaces/ILaunchpadV2.sol
// reviewed 2026-09-19. Runtime support:
// matching factory log, successful factory call, cross-matched record and code.
// Curve getReserves(): https://github.com/ponsdotdev/pons-labs/blob/162310fbd1217717e2f5e4cde794d6a11322b469/contractsV2/src/v2/PonsV2BondingCurve.sol
// plus successful runtime call.
// This is candidate ABI source provenance, not a bytecode-exact deployment match.
// Exact deployment source and deployment block remain unverified; see upstream #10.
export const ponsV2Deployment = {
  chainId: ROBINHOOD_CHAIN_ID,
  factory: getAddress("0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e"),
  generation: "pons-v2",
  adapterVersion: "mp-002a-1",
  knownLaunch: {
    blockNumber: 67_363_698n,
    blockHash: "0x56a939813643b19253a85381d23b5e33538150d5d00713aec619239be3f5a0ba",
    transactionHash: "0x404f86c1628162b3e7a491c84ce945e5c3d429f5a4da48940a2a71636c6fa4c7",
    logIndex: 6,
  },
  candidateSourceCommit: "162310fbd1217717e2f5e4cde794d6a11322b469",
  // keccak256(eth_getCode(factory, 67_363_698)) reviewed against the MP-002A
  // archive proof on 2026-09-21. This is an observed runtime identity, not a
  // claim that the current upstream source compiles bytecode-identically.
  runtimeCodeHash: "0x89a27da6f703e0a7cdd4f233e7cb57604ff75b164530962d3ff7cf8483a67d84",
  runtimeVerifiedBlock: 67_363_698n,
  abiProvenance:
    "ponsdotdev/pons-labs contractsV2/src/v2 @ 162310fbd1217717e2f5e4cde794d6a11322b469, candidate ABI reviewed 2026-09-19; live log/call cross-check; not a bytecode-exact match",
  deploymentProvenance:
    "ponsdotdev/pons-labs README @ 162310fbd1217717e2f5e4cde794d6a11322b469 factory candidate; live eth_getCode and emitter check; exact deployment source and block unverified",
  deploymentProvenanceReviewedAt: "2026-09-21T00:00:00.000Z",
} as const;

const ponsV2EventFragment =
  "event TokenLaunched(address indexed token, address indexed curve, address indexed deployer, address pairToken, uint256 launchConfigId, uint256 graduationThreshold)";
const ponsV2GetLaunchedTokenFragment =
  "function getLaunchedToken(address token) view returns ((address token, address curve, address deployer, address creatorFeeRecipient, address pairToken, uint256 graduationThreshold, uint24 poolFee, int24 tickSpacing, uint16 creatorTaxBps, bool buybackEnabled, uint8 phase, uint256 sweptQuote, uint256 sweptTokens, uint256 sweptAt, bool exists))";
const ponsV2GetReservesFragment =
  "function getReserves() view returns (uint256 quoteReserve, uint256 tokenReserve)";
const ponsV2TokenFragment = "function token() view returns (address)";
const ponsV2PairTokenFragment = "function pairToken() view returns (address)";

const ponsV2AbiFragments = [
  ponsV2EventFragment,
  ponsV2GetLaunchedTokenFragment,
  ponsV2GetReservesFragment,
  ponsV2TokenFragment,
  ponsV2PairTokenFragment,
] as const;

function canonicalAbiValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalAbiValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalAbiValue(entry)]),
  );
}

/**
 * Serializes reviewed ABI fragments after viem parses their semantic layout.
 * Object keys and top-level fragment order are normalized; parameter order is
 * deliberately preserved because it is ABI-significant.
 */
export function canonicalAbiFragmentPayload(fragments: readonly string[]): string {
  const canonicalFragments = parseAbi([...fragments])
    .map(canonicalAbiValue)
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return JSON.stringify(canonicalFragments);
}

/** Exact canonical ABI provenance for every MP-003A decode/proof fragment. */
export const ponsV2AbiFragmentPayload = canonicalAbiFragmentPayload(ponsV2AbiFragments);

export const ponsV2Event = parseAbi([ponsV2EventFragment])[0];

const factoryAbi = parseAbi([ponsV2GetLaunchedTokenFragment]);
const curveAbi = parseAbi([
  ponsV2GetReservesFragment,
  ponsV2TokenFragment,
  ponsV2PairTokenFragment,
]);

export function requiredAddress(value: unknown, field: string): Address {
  if (typeof value !== "string" || !isAddress(value) || getAddress(value) === zeroAddress) {
    throw new Error(`${field} is not a nonzero address`);
  }
  return getAddress(value);
}

export function assertSameAddress(left: Address, right: Address, field: string): void {
  if (left.toLowerCase() !== right.toLowerCase()) throw new Error(`${field} mismatch`);
}

export type ProofFailureCode =
  | "INVALID_SEARCH_OPTIONS"
  | "INVALID_ANCHOR"
  | "CHAIN_ID_MISMATCH"
  | "CHAIN_HEIGHT_INSUFFICIENT"
  | "CONTRACT_CODE_MISSING"
  | "DEPLOYMENT_CODE_MISMATCH"
  | "LOG_RESPONSE_LIMIT_EXCEEDED"
  | "LOG_EMITTER_MISMATCH"
  | "LOG_PROVENANCE_INCOMPLETE"
  | "RECENT_LAUNCH_NOT_FOUND"
  | "ONCHAIN_ADDRESS_INVALID"
  | "ANCHORED_LAUNCH_NOT_FOUND"
  | "EVENT_BLOCK_HASH_MISMATCH"
  | "STATE_BLOCK_HASH_CHANGED"
  | "ABI_DECODE_FAILED"
  | "CONTRACT_STATE_MISMATCH";

export class ProofFailure extends Error {
  constructor(
    readonly code: ProofFailureCode,
    readonly stage: string,
    readonly context: {
      chainId?: number;
      factory?: Address;
      blockNumber?: bigint;
      expectedBlockHash?: `0x${string}`;
      observedBlockHash?: `0x${string}`;
    } = {},
  ) {
    super(code);
    this.name = "ProofFailure";
  }
}

const hexBytesPattern = /^0x(?:[0-9a-fA-F]{2})*$/;

/** Validates an eth_getCode value as byte data, never as an odd-length quantity. */
function assertPonsV2DeployedCode(
  code: unknown,
  stage: "factory_code" | "launch_code" | "token_code" | "curve_code",
  blockNumber?: bigint,
): asserts code is `0x${string}` {
  if (typeof code !== "string" || !hexBytesPattern.test(code))
    throw new MalformedProviderResultFailure("eth_getCode");
  if (code === "0x") {
    throw new ProofFailure("CONTRACT_CODE_MISSING", stage, {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber,
    });
  }
}

export function assertPonsV2FactoryRuntime(code: unknown, blockNumber?: bigint): void {
  assertPonsV2DeployedCode(code, "factory_code", blockNumber);
  if (keccak256(code) !== ponsV2Deployment.runtimeCodeHash) {
    throw new ProofFailure("DEPLOYMENT_CODE_MISMATCH", "factory_code", {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber,
    });
  }
}

function sameHash(left: unknown, right: unknown): boolean {
  return (
    typeof left === "string" &&
    typeof right === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(left) &&
    /^0x[0-9a-fA-F]{64}$/.test(right) &&
    left.toLowerCase() === right.toLowerCase()
  );
}

async function checkedBlockHash(
  client: PublicClient,
  blockNumber: bigint,
  code: Extract<ProofFailureCode, "EVENT_BLOCK_HASH_MISMATCH" | "STATE_BLOCK_HASH_CHANGED">,
  stage: "event_block" | "state_block",
  context: { chainId: number; factory: Address },
): Promise<`0x${string}`> {
  const header = await client.getBlock({ blockNumber });
  const hash = header.hash;
  if (header.number !== blockNumber || !sameHash(hash, hash)) {
    throw new ProofFailure(code, stage, {
      ...context,
      blockNumber,
      observedBlockHash: sameHash(hash, hash) ? (hash as `0x${string}`) : undefined,
    });
  }
  return hash as `0x${string}`;
}

function deterministicLaunchReadFailure(
  error: unknown,
  stage: "factory_state" | "curve_state",
  context: { chainId: number; factory: Address; blockNumber: bigint },
): ProofFailure | undefined {
  const seen = new Set<object>();
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    if (current instanceof ProofFailure) return current;
    if (current instanceof DeterministicContractCallFailure) {
      return new ProofFailure("CONTRACT_STATE_MISMATCH", stage, context);
    }
    if (typeof current !== "object" || seen.has(current)) break;
    seen.add(current);
    const name = (current as { name?: unknown }).name;
    if (name === "ContractFunctionRevertedError") {
      return new ProofFailure("CONTRACT_STATE_MISMATCH", stage, context);
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * This wrapper is used only around successful `readContract` result decoding.
 * Therefore viem's zero-data and ABI-decoding failures describe malformed
 * provider return bytes, not a locally decoded event or deterministic state.
 */
function malformedLaunchReadResult(error: unknown): boolean {
  const seen = new Set<object>();
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    if (current instanceof DeterministicContractCallFailure) return false;
    if (typeof current !== "object" || seen.has(current)) break;
    seen.add(current);
    const name = (current as { name?: unknown }).name;
    if (
      name === "ContractFunctionZeroDataError" ||
      (typeof name === "string" && /^(AbiDecoding|Decode)/.test(name))
    )
      return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

async function readLaunchState<T>(
  read: () => Promise<T>,
  stage: "factory_state" | "curve_state",
  context: { chainId: number; factory: Address; blockNumber: bigint },
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const failure = deterministicLaunchReadFailure(error, stage, context);
    if (failure) throw failure;
    if (malformedLaunchReadResult(error)) throw new MalformedProviderResultFailure("eth_call");
    throw error;
  }
}

export type PonsV2Proof = {
  chainId: number;
  factory: Address;
  generation: typeof ponsV2Deployment.generation;
  adapterVersion: typeof ponsV2Deployment.adapterVersion;
  blockNumber: bigint;
  stateBlockNumber: bigint;
  stateBlockHash: `0x${string}`;
  blockHash: `0x${string}`;
  transactionHash: `0x${string}`;
  logIndex: number;
  token: Address;
  curve: Address;
  deployer: Address;
  pairToken: Address;
  launchConfigId: bigint;
  graduationThreshold: bigint;
  quoteReserve: bigint;
  tokenReserve: bigint;
  confirmations: number;
  abiProvenance: string;
  deploymentProvenance: string;
  verification: Record<string, true>;
};

export type PonsV2LaunchLog = {
  address: Address;
  data: `0x${string}`;
  topics: readonly `0x${string}`[];
  blockNumber: bigint;
  blockHash: `0x${string}`;
  transactionHash: `0x${string}`;
  logIndex: number;
};

export type VerifiedPonsV2Launch = {
  token: Address;
  curve: Address;
  deployer: Address;
  pairToken: Address;
  launchConfigId: bigint;
  graduationThreshold: bigint;
  stateBlockNumber: bigint;
};

/** Establishes the reviewed Pons V2 source identity before event handling. */
export function assertPonsV2LogEmitter(address: Address, blockNumber: bigint): void {
  if (address.toLowerCase() !== ponsV2Deployment.factory.toLowerCase()) {
    throw new ProofFailure("LOG_EMITTER_MISMATCH", "event_lookup", {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber,
    });
  }
}

/**
 * Establishes the reviewed source deployment identity for one immutable log
 * block before any event-local decoding or quarantine decision.
 */
export async function verifyPonsV2SourceDeployment(
  client: Pick<PublicClient, "getCode">,
  log: Pick<PonsV2LaunchLog, "address" | "blockNumber">,
): Promise<void> {
  assertPonsV2LogEmitter(log.address, log.blockNumber);
  const factoryCode = await client.getCode({
    address: ponsV2Deployment.factory,
    blockNumber: log.blockNumber,
  });
  assertPonsV2FactoryRuntime(factoryCode, log.blockNumber);
}

/**
 * The MP-003A adapter entry point. It deliberately accepts a provenance-checked
 * log from the indexer and verifies only the reviewed minimal live interface.
 */
export async function verifyPonsV2Launch(
  client: PublicClient,
  log: PonsV2LaunchLog,
  stateBlockNumber: bigint,
): Promise<VerifiedPonsV2Launch> {
  await verifyPonsV2SourceDeployment(client, log);

  let decoded: ReturnType<typeof decodeEventLog<(typeof ponsV2Event)[]>>;
  try {
    decoded = decodeEventLog({
      abi: [ponsV2Event],
      data: log.data,
      topics: log.topics as [signature: `0x${string}`, ...args: `0x${string}`[]],
    });
  } catch {
    throw new ProofFailure("ABI_DECODE_FAILED", "event_decode", {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber: log.blockNumber,
    });
  }
  const event = decoded.args;
  let token: Address;
  let curve: Address;
  let deployer: Address;
  let pairToken: Address;
  try {
    token = requiredAddress(event.token, "event token");
    curve = requiredAddress(event.curve, "event curve");
    deployer = requiredAddress(event.deployer, "event deployer");
    pairToken = getAddress(event.pairToken);
  } catch {
    throw new ProofFailure("ONCHAIN_ADDRESS_INVALID", "event_decode", {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber: log.blockNumber,
    });
  }
  const state = await readLaunchState(
    () =>
      client.readContract({
        address: ponsV2Deployment.factory,
        abi: factoryAbi,
        functionName: "getLaunchedToken",
        args: [token],
        blockNumber: stateBlockNumber,
      }),
    "factory_state",
    {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber: stateBlockNumber,
    },
  );
  try {
    if (!state.exists) throw new Error();
    assertSameAddress(token, requiredAddress(state.token, "factory token"), "token");
    assertSameAddress(curve, requiredAddress(state.curve, "factory curve"), "curve");
    assertSameAddress(deployer, requiredAddress(state.deployer, "factory deployer"), "deployer");
    assertSameAddress(pairToken, getAddress(state.pairToken), "pair token");
    if (event.graduationThreshold !== state.graduationThreshold) throw new Error();
  } catch {
    throw new ProofFailure("CONTRACT_STATE_MISMATCH", "factory_state", {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber: stateBlockNumber,
    });
  }
  const tokenCode = await client.getCode({ address: token, blockNumber: log.blockNumber });
  const curveCode = await client.getCode({ address: curve, blockNumber: log.blockNumber });
  assertPonsV2DeployedCode(tokenCode, "launch_code", log.blockNumber);
  assertPonsV2DeployedCode(curveCode, "launch_code", log.blockNumber);
  const curveReadContext = {
    chainId: ROBINHOOD_CHAIN_ID,
    factory: ponsV2Deployment.factory,
    blockNumber: stateBlockNumber,
  };
  const curveToken = await readLaunchState(
    () =>
      client.readContract({
        address: curve,
        abi: curveAbi,
        functionName: "token",
        blockNumber: stateBlockNumber,
      }),
    "curve_state",
    curveReadContext,
  );
  const curvePair = await readLaunchState(
    () =>
      client.readContract({
        address: curve,
        abi: curveAbi,
        functionName: "pairToken",
        blockNumber: stateBlockNumber,
      }),
    "curve_state",
    curveReadContext,
  );
  try {
    assertSameAddress(token, requiredAddress(curveToken, "curve token"), "curve token");
    assertSameAddress(pairToken, getAddress(curvePair), "curve pair token");
  } catch {
    throw new ProofFailure("CONTRACT_STATE_MISMATCH", "curve_state", {
      chainId: ROBINHOOD_CHAIN_ID,
      factory: ponsV2Deployment.factory,
      blockNumber: stateBlockNumber,
    });
  }
  return {
    token,
    curve,
    deployer,
    pairToken,
    launchConfigId: event.launchConfigId,
    graduationThreshold: event.graduationThreshold,
    stateBlockNumber,
  };
}

export async function provePonsV2(
  client: PublicClient,
  options: {
    mode?: "anchored" | "recent";
    chunkSize?: number;
    maxChunks?: number;
    confirmations?: number;
    anchor?: {
      blockNumber: bigint;
      blockHash: `0x${string}`;
      transactionHash: `0x${string}`;
      logIndex: number;
    };
  } = {},
): Promise<PonsV2Proof> {
  const chunkSize = options.chunkSize ?? 500;
  const maxChunks = options.maxChunks ?? 20;
  const confirmations = options.confirmations ?? 12;
  const mode = options.mode ?? "anchored";
  if (
    (mode !== "anchored" && mode !== "recent") ||
    (mode === "recent" && options.anchor !== undefined) ||
    !Number.isSafeInteger(chunkSize) ||
    chunkSize < 1 ||
    chunkSize > 1000 ||
    !Number.isSafeInteger(maxChunks) ||
    maxChunks < 1 ||
    maxChunks > 100 ||
    !Number.isSafeInteger(confirmations) ||
    confirmations < 1 ||
    confirmations > 1000
  ) {
    throw new ProofFailure("INVALID_SEARCH_OPTIONS", "configuration");
  }
  const anchor = mode === "recent" ? undefined : (options.anchor ?? ponsV2Deployment.knownLaunch);
  if (
    options.anchor === null ||
    (anchor &&
      (typeof anchor.blockNumber !== "bigint" ||
        anchor.blockNumber < 0n ||
        !/^0x[0-9a-fA-F]{64}$/.test(anchor.blockHash) ||
        !/^0x[0-9a-fA-F]{64}$/.test(anchor.transactionHash) ||
        !Number.isSafeInteger(anchor.logIndex) ||
        anchor.logIndex < 0))
  ) {
    throw new ProofFailure("INVALID_ANCHOR", "anchor_validation");
  }
  const chainId = await client.getChainId();
  if (chainId !== ROBINHOOD_CHAIN_ID)
    throw new ProofFailure("CHAIN_ID_MISMATCH", "chain", {
      chainId,
    });
  const factory = ponsV2Deployment.factory;
  const code = await client.getCode({ address: factory });
  assertPonsV2FactoryRuntime(code);
  const head = await client.getBlockNumber();
  if (head < BigInt(confirmations))
    throw new ProofFailure("CHAIN_HEIGHT_INSUFFICIENT", "chain", {
      chainId,
      factory,
      blockNumber: head,
    });
  const stateBlockNumber = head - BigInt(confirmations);
  const stateBlockHash = await checkedBlockHash(
    client,
    stateBlockNumber,
    "STATE_BLOCK_HASH_CHANGED",
    "state_block",
    { chainId, factory },
  );
  let toBlock = stateBlockNumber;
  let selected: Awaited<ReturnType<typeof client.getLogs>>[number] | undefined;
  for (let i = 0; i < (anchor ? 1 : maxChunks); i++) {
    const fromBlock =
      anchor?.blockNumber ??
      (toBlock > BigInt(chunkSize - 1) ? toBlock - BigInt(chunkSize - 1) : 0n);
    if (anchor) {
      if (fromBlock > stateBlockNumber) break;
      toBlock = fromBlock;
    }
    const logs = await client.getLogs({ address: factory, event: ponsV2Event, fromBlock, toBlock });
    if (logs.length > 1000)
      throw new ProofFailure("LOG_RESPONSE_LIMIT_EXCEEDED", "event_lookup", {
        chainId,
        factory,
        blockNumber: fromBlock,
      });
    if (logs.length) {
      selected = anchor
        ? logs.find(
            (log) =>
              log.blockNumber === anchor.blockNumber &&
              log.transactionHash?.toLowerCase() === anchor.transactionHash.toLowerCase() &&
              log.logIndex === anchor.logIndex,
          )
        : logs[logs.length - 1];
      if (selected) break;
    }
    if (fromBlock === 0n) break;
    toBlock = fromBlock - 1n;
  }
  if (!selected) {
    if (anchor)
      throw new ProofFailure("ANCHORED_LAUNCH_NOT_FOUND", "event_lookup", {
        chainId,
        factory,
        blockNumber: anchor.blockNumber,
        expectedBlockHash: anchor.blockHash,
      });
    throw new ProofFailure("RECENT_LAUNCH_NOT_FOUND", "event_lookup", {
      chainId,
      factory,
      blockNumber: stateBlockNumber,
    });
  }
  if (
    typeof selected.address !== "string" ||
    selected.address.toLowerCase() !== factory.toLowerCase()
  )
    throw new ProofFailure("LOG_EMITTER_MISMATCH", "event_lookup", {
      chainId,
      factory,
      blockNumber: selected.blockNumber ?? undefined,
    });
  if (
    typeof selected.blockNumber !== "bigint" ||
    selected.blockNumber < 0n ||
    typeof selected.blockHash !== "string" ||
    !/^0x[0-9a-fA-F]{64}$/.test(selected.blockHash) ||
    typeof selected.transactionHash !== "string" ||
    !/^0x[0-9a-fA-F]{64}$/.test(selected.transactionHash) ||
    typeof selected.logIndex !== "number" ||
    !Number.isSafeInteger(selected.logIndex) ||
    selected.logIndex < 0
  ) {
    throw new ProofFailure("LOG_PROVENANCE_INCOMPLETE", "event_provenance", {
      chainId,
      factory,
      blockNumber: selected.blockNumber ?? undefined,
    });
  }
  const eventBlock = selected.blockNumber;
  const loggedEventHash = selected.blockHash;
  const expectedEventHash = anchor?.blockHash ?? loggedEventHash;
  const checkEventBlock = async (): Promise<void> => {
    const observedEventHash = await checkedBlockHash(
      client,
      eventBlock,
      "EVENT_BLOCK_HASH_MISMATCH",
      "event_block",
      { chainId, factory },
    );
    if (
      !sameHash(loggedEventHash, expectedEventHash) ||
      !sameHash(observedEventHash, expectedEventHash)
    ) {
      throw new ProofFailure("EVENT_BLOCK_HASH_MISMATCH", "event_block", {
        chainId,
        factory,
        blockNumber: eventBlock,
        expectedBlockHash: expectedEventHash,
        observedBlockHash: !sameHash(loggedEventHash, expectedEventHash)
          ? loggedEventHash
          : observedEventHash,
      });
    }
  };
  await checkEventBlock();
  const historicalFactoryCode = await client.getCode({ address: factory, blockNumber: eventBlock });
  assertPonsV2FactoryRuntime(historicalFactoryCode, eventBlock);
  let decoded: ReturnType<typeof decodeEventLog<(typeof ponsV2Event)[]>>;
  try {
    decoded = decodeEventLog({ abi: [ponsV2Event], data: selected.data, topics: selected.topics });
  } catch {
    throw new ProofFailure("ABI_DECODE_FAILED", "event_decode", {
      chainId,
      factory,
      blockNumber: eventBlock,
    });
  }
  const event = decoded.args;
  let token: Address;
  let curve: Address;
  let deployer: Address;
  let pairToken: Address;
  try {
    token = requiredAddress(event.token, "event token");
    curve = requiredAddress(event.curve, "event curve");
    deployer = requiredAddress(event.deployer, "event deployer");
    pairToken = getAddress(event.pairToken); // zero means native ETH
  } catch {
    throw new ProofFailure("ONCHAIN_ADDRESS_INVALID", "event_decode", {
      chainId,
      factory,
      blockNumber: eventBlock,
    });
  }
  const state = await readLaunchState(
    () =>
      client.readContract({
        address: factory,
        abi: factoryAbi,
        functionName: "getLaunchedToken",
        args: [token],
        blockNumber: stateBlockNumber,
      }),
    "factory_state",
    { chainId, factory, blockNumber: stateBlockNumber },
  );
  const checkStateBlock = async (): Promise<void> => {
    const observedStateHash = await checkedBlockHash(
      client,
      stateBlockNumber,
      "STATE_BLOCK_HASH_CHANGED",
      "state_block",
      { chainId, factory },
    );
    if (!sameHash(stateBlockHash, observedStateHash)) {
      throw new ProofFailure("STATE_BLOCK_HASH_CHANGED", "state_block", {
        chainId,
        factory,
        blockNumber: stateBlockNumber,
        expectedBlockHash: stateBlockHash,
        observedBlockHash: observedStateHash,
      });
    }
  };
  await checkStateBlock();
  try {
    if (!state.exists) throw new Error();
    assertSameAddress(token, requiredAddress(state.token, "factory token"), "token");
    assertSameAddress(curve, requiredAddress(state.curve, "factory curve"), "curve");
    assertSameAddress(deployer, requiredAddress(state.deployer, "factory deployer"), "deployer");
    assertSameAddress(pairToken, getAddress(state.pairToken), "pair token");
    if (event.graduationThreshold !== state.graduationThreshold) throw new Error();
  } catch {
    throw new ProofFailure("CONTRACT_STATE_MISMATCH", "factory_state", {
      chainId,
      factory,
      blockNumber: stateBlockNumber,
    });
  }
  const tokenCode = await client.getCode({ address: token, blockNumber: eventBlock });
  const curveCode = await client.getCode({ address: curve, blockNumber: eventBlock });
  assertPonsV2DeployedCode(tokenCode, "token_code", eventBlock);
  assertPonsV2DeployedCode(curveCode, "curve_code", eventBlock);
  const curveReadContext = { chainId, factory, blockNumber: stateBlockNumber };
  const curveToken = await readLaunchState(
    () =>
      client.readContract({
        address: curve,
        abi: curveAbi,
        functionName: "token",
        blockNumber: stateBlockNumber,
      }),
    "curve_state",
    curveReadContext,
  );
  const curvePair = await readLaunchState(
    () =>
      client.readContract({
        address: curve,
        abi: curveAbi,
        functionName: "pairToken",
        blockNumber: stateBlockNumber,
      }),
    "curve_state",
    curveReadContext,
  );
  const reserves = await readLaunchState(
    () =>
      client.readContract({
        address: curve,
        abi: curveAbi,
        functionName: "getReserves",
        blockNumber: stateBlockNumber,
      }),
    "curve_state",
    curveReadContext,
  );
  await checkStateBlock();
  try {
    assertSameAddress(token, requiredAddress(curveToken, "curve token"), "curve token");
    assertSameAddress(pairToken, getAddress(curvePair), "curve pair token");
  } catch {
    throw new ProofFailure("CONTRACT_STATE_MISMATCH", "curve_state", {
      chainId,
      factory,
      blockNumber: stateBlockNumber,
    });
  }
  await checkEventBlock();
  await checkStateBlock();
  return {
    chainId,
    factory,
    generation: ponsV2Deployment.generation,
    adapterVersion: ponsV2Deployment.adapterVersion,
    blockNumber: selected.blockNumber,
    stateBlockNumber,
    stateBlockHash,
    blockHash: selected.blockHash,
    transactionHash: selected.transactionHash,
    logIndex: selected.logIndex,
    token,
    curve,
    deployer,
    pairToken,
    launchConfigId: event.launchConfigId,
    graduationThreshold: event.graduationThreshold,
    quoteReserve: reserves[0],
    tokenReserve: reserves[1],
    confirmations,
    abiProvenance: ponsV2Deployment.abiProvenance,
    deploymentProvenance: ponsV2Deployment.deploymentProvenance,
    verification: {
      chainId: true,
      factoryCode: true,
      event: true,
      factoryState: true,
      tokenCode: true,
      curveCode: true,
      curveState: true,
      reserves: true,
    },
  };
}
