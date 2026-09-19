import { createRobinhoodPublicClient, provePonsV2, ProofFailure } from "@market-pigeon/chain";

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
      "anchor_validation",
      "event_lookup",
      "event_block",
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
      ...(chainId === 4663 ? { chainId } : {}),
      ...(factory && /^0x[0-9a-fA-F]{40}$/.test(factory) ? { factory } : {}),
      ...(typeof blockNumber === "bigint" && blockNumber >= 0n ? { blockNumber } : {}),
      ...(safeHash(expectedBlockHash) ? { expectedBlockHash: safeHash(expectedBlockHash) } : {}),
      ...(safeHash(observedBlockHash) ? { observedBlockHash: safeHash(observedBlockHash) } : {}),
    };
  }
  // Inspect only fixed error names and numeric codes. Provider messages may contain secrets.
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const item = current as { name?: unknown; status?: unknown; code?: unknown; cause?: unknown };
    if (
      item.status === 429 ||
      item.code === 429 ||
      item.code === -32005 ||
      item.name === "LimitExceededRpcError"
    )
      return { code: "RPC_RATE_LIMITED", stage: "rpc", retryable: true };
    if (item.name === "TimeoutError" || item.name === "HttpRequestTimeoutError")
      return { code: "RPC_TIMEOUT", stage: "rpc", retryable: true };
    if (typeof item.name === "string" && /^(AbiDecoding|DecodeEventLog|DecodeLog)/.test(item.name))
      return { code: "ABI_DECODE_FAILED", stage: "contract_read", retryable: false };
    current = item.cause;
  }
  if (
    error instanceof Error &&
    (error.message === "ROBINHOOD_RPC_URL is required" ||
      error.message === "ROBINHOOD_RPC_URL must be an HTTP(S) URL")
  )
    return { code: "CONFIG_INVALID", stage: "configuration", retryable: false };
  if (
    error instanceof Error &&
    /^(chain ID mismatch|factory has no code|token has no code|curve has no code|.* mismatch)$/.test(
      error.message,
    )
  )
    return { code: "CONTRACT_STATE_MISMATCH", stage: "verification", retryable: false };
  return { code: "RPC_REQUEST_FAILED", stage: "rpc", retryable: true };
}

async function main(): Promise<void> {
  try {
    const client = createRobinhoodPublicClient(rpcOnlyEnv(process.env));
    const proof = await provePonsV2(client);
    console.log(formatResult("PASS", proof));
  } catch (error) {
    console.error(formatResult("FAIL", safeFailure(error)));
    process.exitCode = 1;
  }
}

if (process.env.VITEST !== "true") void main();
