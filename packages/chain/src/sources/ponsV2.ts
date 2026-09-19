import {
  decodeEventLog,
  getAddress,
  isAddress,
  parseAbi,
  zeroAddress,
  type Address,
  type PublicClient,
} from "viem";

import { ROBINHOOD_CHAIN_ID } from "../robinhoodChain.js";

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
  candidateSourceCommit: "162310fbd1217717e2f5e4cde794d6a11322b469",
  abiProvenance:
    "ponsdotdev/pons-labs contractsV2/src/v2 @ 162310fbd1217717e2f5e4cde794d6a11322b469, candidate ABI reviewed 2026-09-19; live log/call cross-check; not a bytecode-exact match",
  deploymentProvenance:
    "ponsdotdev/pons-labs README @ 162310fbd1217717e2f5e4cde794d6a11322b469 factory candidate; live eth_getCode and emitter check; exact deployment source and block unverified",
} as const;

export const ponsV2Event = parseAbi([
  "event TokenLaunched(address indexed token, address indexed curve, address indexed deployer, address pairToken, uint256 launchConfigId, uint256 graduationThreshold)",
])[0];

const factoryAbi = parseAbi([
  "function getLaunchedToken(address token) view returns ((address token, address curve, address deployer, address creatorFeeRecipient, address pairToken, uint256 graduationThreshold, uint24 poolFee, int24 tickSpacing, uint16 creatorTaxBps, bool buybackEnabled, uint8 phase, uint256 sweptQuote, uint256 sweptTokens, uint256 sweptAt, bool exists))",
]);
const curveAbi = parseAbi([
  "function getReserves() view returns (uint256 quoteReserve, uint256 tokenReserve)",
  "function token() view returns (address)",
  "function pairToken() view returns (address)",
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

export type PonsV2Proof = {
  chainId: number;
  factory: Address;
  blockNumber: bigint;
  stateBlockNumber: bigint;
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

export async function provePonsV2(
  client: PublicClient,
  options: { chunkSize?: number; maxChunks?: number; confirmations?: number } = {},
): Promise<PonsV2Proof> {
  const chunkSize = options.chunkSize ?? 500;
  const maxChunks = options.maxChunks ?? 20;
  const confirmations = options.confirmations ?? 12;
  if (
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
    throw new Error("invalid bounded search options");
  }
  const chainId = await client.getChainId();
  if (chainId !== ROBINHOOD_CHAIN_ID) throw new Error("chain ID mismatch");
  const factory = ponsV2Deployment.factory;
  const code = await client.getCode({ address: factory });
  if (!code || code === "0x") throw new Error("factory has no code");
  const head = await client.getBlockNumber();
  if (head < BigInt(confirmations)) throw new Error("chain height below confirmation depth");
  const stateBlockNumber = head - BigInt(confirmations);
  let toBlock = stateBlockNumber;
  let selected: Awaited<ReturnType<typeof client.getLogs>>[number] | undefined;
  for (let i = 0; i < maxChunks; i++) {
    const fromBlock = toBlock > BigInt(chunkSize - 1) ? toBlock - BigInt(chunkSize - 1) : 0n;
    const logs = await client.getLogs({ address: factory, event: ponsV2Event, fromBlock, toBlock });
    if (logs.length > 1000) throw new Error("log response exceeds bound");
    if (logs.length) {
      selected = logs[logs.length - 1];
      break;
    }
    if (fromBlock === 0n) break;
    toBlock = fromBlock - 1n;
  }
  if (!selected) throw new Error("no TokenLaunched log in bounded search");
  if (selected.address.toLowerCase() !== factory.toLowerCase())
    throw new Error("log emitter mismatch");
  if (
    selected.blockNumber === null ||
    !selected.blockHash ||
    !selected.transactionHash ||
    selected.logIndex === null
  ) {
    throw new Error("log provenance incomplete");
  }
  const eventBlock = selected.blockNumber;
  const historicalFactoryCode = await client.getCode({ address: factory, blockNumber: eventBlock });
  if (!historicalFactoryCode || historicalFactoryCode === "0x")
    throw new Error("factory had no code at event block");
  const decoded = decodeEventLog({
    abi: [ponsV2Event],
    data: selected.data,
    topics: selected.topics,
  });
  const event = decoded.args;
  const token = requiredAddress(event.token, "event token");
  const curve = requiredAddress(event.curve, "event curve");
  const deployer = requiredAddress(event.deployer, "event deployer");
  const pairToken = getAddress(event.pairToken); // zero means native ETH
  const state = await client.readContract({
    address: factory,
    abi: factoryAbi,
    functionName: "getLaunchedToken",
    args: [token],
    blockNumber: stateBlockNumber,
  });
  if (!state.exists) throw new Error("factory launch does not exist");
  assertSameAddress(token, requiredAddress(state.token, "factory token"), "token");
  assertSameAddress(curve, requiredAddress(state.curve, "factory curve"), "curve");
  assertSameAddress(deployer, requiredAddress(state.deployer, "factory deployer"), "deployer");
  assertSameAddress(pairToken, getAddress(state.pairToken), "pair token");
  if (event.graduationThreshold !== state.graduationThreshold)
    throw new Error("graduation threshold mismatch");
  const [tokenCode, curveCode] = await Promise.all([
    client.getCode({ address: token, blockNumber: eventBlock }),
    client.getCode({ address: curve, blockNumber: eventBlock }),
  ]);
  if (!tokenCode || tokenCode === "0x") throw new Error("token has no code");
  if (!curveCode || curveCode === "0x") throw new Error("curve has no code");
  const [curveToken, curvePair, reserves] = await Promise.all([
    client.readContract({
      address: curve,
      abi: curveAbi,
      functionName: "token",
      blockNumber: stateBlockNumber,
    }),
    client.readContract({
      address: curve,
      abi: curveAbi,
      functionName: "pairToken",
      blockNumber: stateBlockNumber,
    }),
    client.readContract({
      address: curve,
      abi: curveAbi,
      functionName: "getReserves",
      blockNumber: stateBlockNumber,
    }),
  ]);
  assertSameAddress(token, requiredAddress(curveToken, "curve token"), "curve token");
  assertSameAddress(pairToken, getAddress(curvePair), "curve pair token");
  return {
    chainId,
    factory,
    blockNumber: selected.blockNumber,
    stateBlockNumber,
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
