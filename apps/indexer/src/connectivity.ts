import {
  createRobinhoodPublicClient,
  ponsV2Deployment,
  provePonsV2,
  ProofFailure,
} from "@market-pigeon/chain";

export function runConnectivityProof(client: Parameters<typeof provePonsV2>[0]) {
  return provePonsV2(client, { anchor: ponsV2Deployment.knownLaunch });
}

export function rpcOnlyEnv(input: NodeJS.ProcessEnv): string {
  const value = input.ROBINHOOD_RPC_URL;
  if (!value) throw new Error("ROBINHOOD_RPC_URL is required");
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
  } catch {
    throw new Error("ROBINHOOD_RPC_URL must be an HTTP(S) URL");
  }
  return value;
}

export function formatResult(status: "PASS" | "FAIL", payload: unknown): string {
  return `${status} ${JSON.stringify(payload, (_key, value: unknown) =>
    typeof value === "bigint" ? value.toString(10) : value,
  )}`;
}

type SafeFailure = {
  code: string;
  stage: string;
  retryable: boolean;
  chainId?: number;
  factory?: string;
  blockNumber?: bigint;
  expectedBlockHash?: string;
  observedBlockHash?: string;
};

function safeHash(value: unknown): string | undefined {
  return typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value)
    ? value.toLowerCase()
    : undefined;
}

export function safeFailure(error: unknown): SafeFailure {
  if (error instanceof ProofFailure) {
    const { chainId, factory, blockNumber, expectedBlockHash, observedBlockHash } = error.context;
    const allowedStages = [
      "configuration",
      "anchor_validation",
      "chain",
      "factory_code",
      "token_code",
      "curve_code",
      "event_lookup",
      "event_block",
      "event_provenance",
      "event_decode",
      "factory_state",
      "curve_state",
      "state_block",
    ];
    return {
      code: error.code,
      stage: allowedStages.includes(error.stage) ? error.stage : "verification",
      retryable:
        error.code === "EVENT_BLOCK_HASH_MISMATCH" || error.code === "STATE_BLOCK_HASH_CHANGED",
      ...(typeof chainId === "number" && Number.isSafeInteger(chainId) && chainId >= 0
        ? { chainId }
        : {}),
      ...(factory && /^0x[0-9a-fA-F]{40}$/.test(factory) ? { factory } : {}),
      ...(typeof blockNumber === "bigint" && blockNumber >= 0n ? { blockNumber } : {}),
      ...(safeHash(expectedBlockHash) ? { expectedBlockHash: safeHash(expectedBlockHash) } : {}),
      ...(safeHash(observedBlockHash) ? { observedBlockHash: safeHash(observedBlockHash) } : {}),
    };
  }
  // Inspect only fixed error names and numeric codes. Provider messages may contain secrets.
  let rateLimited = false;
  let timedOut = false;
  let abiDecodeFailed = false;
  let contractReadFailed = false;
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current && typeof current === "object"; depth++) {
    const item = current as { name?: unknown; status?: unknown; code?: unknown; cause?: unknown };
    if (
      item.status === 429 ||
      item.code === 429 ||
      item.code === -32005 ||
      item.name === "LimitExceededRpcError"
    )
      rateLimited = true;
    if (item.name === "TimeoutError" || item.name === "HttpRequestTimeoutError") timedOut = true;
    if (typeof item.name === "string" && /^(AbiDecoding|DecodeEventLog|DecodeLog)/.test(item.name))
      abiDecodeFailed = true;
    if (
      item.name === "ContractFunctionExecutionError" ||
      item.name === "ContractFunctionRevertedError" ||
      item.name === "ContractFunctionZeroDataError"
    )
      contractReadFailed = true;
    current = item.cause;
  }
  if (rateLimited) return { code: "RPC_RATE_LIMITED", stage: "rpc", retryable: true };
  if (timedOut) return { code: "RPC_TIMEOUT", stage: "rpc", retryable: true };
  if (abiDecodeFailed)
    return { code: "ABI_DECODE_FAILED", stage: "contract_read", retryable: false };
  if (contractReadFailed)
    return { code: "CONTRACT_READ_FAILED", stage: "contract_read", retryable: false };
  if (
    error instanceof Error &&
    (error.message === "ROBINHOOD_RPC_URL is required" ||
      error.message === "ROBINHOOD_RPC_URL must be an HTTP(S) URL")
  )
    return { code: "CONFIG_INVALID", stage: "configuration", retryable: false };
  return { code: "RPC_REQUEST_FAILED", stage: "rpc", retryable: true };
}

async function main(): Promise<void> {
  try {
    const client = createRobinhoodPublicClient(rpcOnlyEnv(process.env));
    const proof = await runConnectivityProof(client);
    console.log(formatResult("PASS", proof));
  } catch (error) {
    console.error(formatResult("FAIL", safeFailure(error)));
    process.exitCode = 1;
  }
}

if (process.env.VITEST !== "true") void main();
