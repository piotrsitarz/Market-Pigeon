import { createPublicClient, custom, type PublicClient } from "viem";
import { robinhoodChain } from "@market-pigeon/chain";

import { IdentityRpc } from "./identityRpc.js";
import { BackfillFailure } from "./backfillCore.js";
import { MetadataFailure } from "./metadataAbi.js";

export const metadataLimits = {
  maxSamples: 3,
  maxLogicalOperations: 180,
  maxAttempts: 220,
  maxRetriesPerOperation: 1,
  maxRuntimeMs: 180_000,
  requestTimeoutMs: 2_900,
  maxResponseBytes: 256 * 1_024,
  maxOutputBytes: 256 * 1_024,
  maxLogsPerBlock: 4,
  concurrency: 1,
  historicalBlocks: 3,
} as const;
const methods = [
  "eth_chainId",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getLogs",
  "eth_getCode",
  "eth_call",
];

export type MetadataRpc = {
  limits: { [K in keyof typeof metadataLimits]: number };
  client: PublicClient;
  request: (method: string, params?: unknown[]) => Promise<unknown>;
  metrics: {
    logicalOperations: number;
    physicalAttempts: number;
    retries: number;
    responseBytes: number;
    maxResponseBytesObserved: number;
    logicalMethods: Record<string, number>;
    physicalMethods: Record<string, number>;
    wallClockMs: number;
    providerBillingConsumption: string;
  };
  rpc: IdentityRpc;
  startedAt: number;
  now: () => number;
};

export function createMetadataRpc(
  url: string,
  fetchFn: typeof fetch = fetch,
  limits: typeof metadataLimits | { [K in keyof typeof metadataLimits]: number } = metadataLimits,
  now: () => number = Date.now,
): MetadataRpc {
  for (const key of Object.keys(metadataLimits) as (keyof typeof metadataLimits)[]) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] < 0 || limits[key] > metadataLimits[key])
      throw new MetadataFailure("CONFIG_INVALID");
  }
  if (
    limits.requestTimeoutMs < 1 ||
    limits.maxRuntimeMs < 1 ||
    limits.concurrency !== 1 ||
    limits.maxSamples !== 3 ||
    limits.historicalBlocks !== 3 ||
    limits.maxOutputBytes < 128
  )
    throw new MetadataFailure("CONFIG_INVALID");
  const startedAt = now();
  const metrics = {
    logicalOperations: 0,
    physicalAttempts: 0,
    retries: 0,
    responseBytes: 0,
    maxResponseBytesObserved: 0,
    logicalMethods: {} as Record<string, number>,
    physicalMethods: {} as Record<string, number>,
    wallClockMs: 0,
    providerBillingConsumption: "not measurable from available evidence",
  };
  let archiveUnavailable = false;
  const measuredFetch: typeof fetch = async (input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string; id: number };
    const { method } = request;
    archiveUnavailable = false;
    metrics.physicalAttempts++;
    metrics.physicalMethods[method] = (metrics.physicalMethods[method] ?? 0) + 1;
    const response = await fetchFn(input, init);
    // Stream through; IdentityRpc enforces the cap and aborts the original request.
    let responseBytes = 0;
    // Inspect only a small complete JSON-RPC error envelope for explicit archive
    // denial. Retain a boolean, never its free-form message or revert payload.
    let errorEnvelope: Uint8Array[] = [];
    const body = response.body?.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          responseBytes += chunk.byteLength;
          if (responseBytes <= 4_096) errorEnvelope.push(chunk);
          else errorEnvelope = [];
          metrics.responseBytes += chunk.byteLength;
          metrics.maxResponseBytesObserved = Math.max(
            metrics.maxResponseBytesObserved,
            responseBytes,
          );
          controller.enqueue(chunk);
        },
        flush() {
          if (responseBytes > 4_096 || !["eth_call", "eth_getCode"].includes(method)) return;
          try {
            const parsed = JSON.parse(Buffer.concat(errorEnvelope).toString("utf8")) as {
              id?: unknown;
              jsonrpc?: unknown;
              result?: unknown;
              error?: { code?: unknown; message?: unknown };
            };
            archiveUnavailable =
              parsed.jsonrpc === "2.0" &&
              parsed.id === request.id &&
              !Object.hasOwn(parsed, "result") &&
              (parsed.error?.code === -32000 || parsed.error?.code === -32001) &&
              typeof parsed.error.message === "string" &&
              /^(?:missing trie node\b|historical state (?:is )?(?:unavailable|pruned)|archive state (?:is )?(?:unavailable|unsupported))/i.test(
                parsed.error.message,
              );
          } catch {
            /* IdentityRpc classifies invalid envelopes independently. */
          }
          errorEnvelope = [];
        },
      }),
    );
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
  const rpc = new IdentityRpc(url, limits, measuredFetch, now);
  rpc.setBeforeRequest(async () => {
    if (rpc.remainingRuntimeMs() < limits.requestTimeoutMs)
      throw new MetadataFailure("RUN_DEADLINE_EXCEEDED");
  });
  const request = async (method: string, params: unknown[] = []) => {
    if (!methods.includes(method)) throw new MetadataFailure("RPC_METHOD_FORBIDDEN");
    if (metrics.logicalOperations >= limits.maxLogicalOperations)
      throw new MetadataFailure("RPC_OPERATION_LIMIT_EXCEEDED");
    metrics.logicalOperations++;
    metrics.logicalMethods[method] = (metrics.logicalMethods[method] ?? 0) + 1;
    const attemptsBefore = metrics.physicalAttempts;
    try {
      return await rpc.request(method, params);
    } catch (error) {
      if (
        archiveUnavailable &&
        error instanceof BackfillFailure &&
        error.code === "RPC_JSONRPC_DETERMINISTIC"
      )
        throw new MetadataFailure("ARCHIVE_STATE_UNAVAILABLE");
      throw error;
    } finally {
      metrics.retries += Math.max(0, metrics.physicalAttempts - attemptsBefore - 1);
      metrics.wallClockMs = now() - startedAt;
    }
  };
  const client = createPublicClient({
    chain: robinhoodChain,
    transport: custom(
      { request: ({ method, params }) => request(method, params as unknown[] | undefined) },
      { retryCount: 0 },
    ),
  });
  return { client, request, metrics, rpc, startedAt, now, limits };
}
