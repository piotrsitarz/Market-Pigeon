import {
  DeterministicContractCallFailure,
  MalformedProviderResultFailure,
} from "@market-pigeon/chain";

import { BackfillFailure } from "./backfillCore.js";

export type RpcLimits = {
  maxAttempts: number;
  maxRetriesPerOperation: number;
  maxRuntimeMs: number;
  requestTimeoutMs: number;
  maxResponseBytes: number;
};

type BeforeRequest = () => Promise<void>;
type JsonRpcEnvelope<T> = {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: JsonRpcError;
};

type JsonRpcError = {
  code: number;
  message: string;
  data?: unknown;
};

// Only this numeric provider code is treated as transient. Generic server errors
// can represent deterministic contract or archive-state failures and must not retry.
const transientJsonRpcCodes = new Set([-32005]);
const hexBytesPattern = /^0x(?:[0-9a-fA-F]{2})*$/;
export const MAX_RETRY_AFTER_MS = 1_000;

export class IdentityRpc {
  private readonly runDeadline: number;
  private readonly workDeadline: number;
  private nextId = 1;
  private beforeRequest: BeforeRequest | undefined;
  attempts = 0;

  constructor(
    private readonly url: string,
    private readonly limits: RpcLimits,
    private readonly fetchFn: typeof fetch = fetch,
    now: () => number = Date.now,
    private readonly terminalPersistenceReserveMs = 0,
  ) {
    this.now = now;
    this.runDeadline = now() + limits.maxRuntimeMs;
    this.workDeadline =
      this.runDeadline - Math.max(0, Math.min(terminalPersistenceReserveMs, limits.maxRuntimeMs));
  }

  private readonly now: () => number;

  setBeforeRequest(hook: BeforeRequest | undefined): void {
    this.beforeRequest = hook;
  }

  remainingRuntimeMs(): number {
    return Math.max(0, this.workDeadline - this.now());
  }

  remainingTerminalPersistenceMs(): number {
    return Math.max(0, Math.min(this.terminalPersistenceReserveMs, this.runDeadline - this.now()));
  }

  private reserveAttempt(): void {
    if (this.now() >= this.workDeadline)
      throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
    if (this.attempts >= this.limits.maxAttempts)
      throw new BackfillFailure("RPC_ATTEMPT_LIMIT_EXCEEDED", "rpc_admission");
    this.attempts += 1;
  }

  async request<T>(method: string, params: unknown[] = []): Promise<T> {
    let retries = 0;
    for (;;) {
      try {
        return await this.requestOnce<T>(method, params);
      } catch (error) {
        if (!(error instanceof RpcTransportFailure)) throw error;
        if (!error.retryable) throw publicTransportFailure(error);
        if (retries >= this.limits.maxRetriesPerOperation) throw publicTransportFailure(error);
        if (error.retryAfter.kind === "unadmittable") throw publicTransportFailure(error);
        const delay =
          error.retryAfter.kind === "delay"
            ? error.retryAfter.ms
            : Math.min(250 * 2 ** retries, 2_000);
        const completeBy = this.now() + delay + this.limits.requestTimeoutMs;
        if (completeBy > this.workDeadline)
          throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
        retries += 1;
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  /** Retries a full log-fetch/provenance-validation operation, not just its HTTP request. */
  async retryProvenanceOperation<T>(operation: () => Promise<T>): Promise<T> {
    let retries = 0;
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (
          !(error instanceof BackfillFailure) ||
          error.code !== "RPC_LOG_PROVENANCE_INCOMPLETE" ||
          !error.retryable
        ) {
          throw error;
        }
        if (retries >= this.limits.maxRetriesPerOperation)
          throw new BackfillFailure(error.code, error.stage, false);
        const delay = Math.min(250 * 2 ** retries, MAX_RETRY_AFTER_MS);
        if (this.now() + delay + this.limits.requestTimeoutMs > this.workDeadline)
          throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
        retries += 1;
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  /**
   * Retries a complete contract-read operation only for reviewed malformed
   * successful eth_call or eth_getCode results accepted by IdentityRpc.
   */
  async retryMalformedProviderResultOperation<T>(operation: () => Promise<T>): Promise<T> {
    let retries = 0;
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (
          !(error instanceof MalformedProviderResultFailure) ||
          (error.method !== "eth_call" && error.method !== "eth_getCode")
        )
          throw error;
        if (retries >= this.limits.maxRetriesPerOperation)
          throw new BackfillFailure("RPC_REQUEST_FAILED", "rpc", false);
        const delay = Math.min(250 * 2 ** retries, MAX_RETRY_AFTER_MS);
        if (this.now() + delay + this.limits.requestTimeoutMs > this.workDeadline)
          throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
        retries += 1;
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  private async requestOnce<T>(method: string, params: unknown[]): Promise<T> {
    await this.beforeRequest?.();
    this.reserveAttempt();
    const requestStartedAt = this.now();
    const deadline = Math.min(this.workDeadline, requestStartedAt + this.limits.requestTimeoutMs);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - this.now()));
    const requestId = this.nextId++;
    try {
      const response = await this.fetchFn(this.url, {
        method: "POST",
        headers: { "content-type": "application/json", "accept-encoding": "identity" },
        body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) {
        disposeResponseBody(response, controller);
        if (response.status === 429)
          throw new RpcTransportFailure("RPC_RATE_LIMITED", true, retryAfter(response, this.now()));
        throw new RpcTransportFailure(
          "RPC_REQUEST_FAILED",
          response.status === 408 || response.status >= 500,
        );
      }
      const encoding = response.headers.get("content-encoding");
      if (encoding && encoding.toLowerCase() !== "identity") {
        disposeResponseBody(response, controller);
        throw new BackfillFailure("RPC_CONTENT_ENCODING_UNSUPPORTED", "rpc_response");
      }
      const body = await readIdentityBody(response, this.limits.maxResponseBytes, controller);
      let parsed: unknown;
      try {
        parsed = JSON.parse(body) as unknown;
      } catch {
        throw new RpcTransportFailure("RPC_REQUEST_FAILED", true);
      }
      const envelope = validateJsonRpcEnvelope<T>(parsed, requestId);
      if (envelope.error !== undefined) throw classifyJsonRpcError(method, envelope.error);
      validateSuccessfulResult(method, envelope.result);
      return envelope.result as T;
    } catch (error) {
      if (
        error instanceof BackfillFailure ||
        error instanceof RpcTransportFailure ||
        error instanceof DeterministicContractCallFailure ||
        error instanceof MalformedProviderResultFailure
      )
        throw error;
      if (controller.signal.aborted) {
        if (this.now() >= this.workDeadline)
          throw new BackfillFailure("RUN_DEADLINE_EXCEEDED", "rpc_deadline");
        throw new RpcTransportFailure("RPC_TIMEOUT", true);
      }
      throw new RpcTransportFailure("RPC_REQUEST_FAILED", true);
    } finally {
      clearTimeout(timer);
    }
  }
}

function publicTransportFailure(error: RpcTransportFailure): BackfillFailure {
  return new BackfillFailure(error.code, "rpc", false);
}

function validateJsonRpcEnvelope<T>(value: unknown, requestId: number): JsonRpcEnvelope<T> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (value as { jsonrpc?: unknown }).jsonrpc !== "2.0" ||
    !Object.hasOwn(value, "id") ||
    (value as { id?: unknown }).id !== requestId
  ) {
    throw new RpcTransportFailure("RPC_REQUEST_FAILED", true);
  }
  const hasResult = Object.hasOwn(value, "result");
  const hasError = Object.hasOwn(value, "error");
  if (hasResult === hasError) throw new RpcTransportFailure("RPC_REQUEST_FAILED", true);
  if (hasError) validateJsonRpcError((value as { error?: unknown }).error);
  return value as JsonRpcEnvelope<T>;
}

function validateJsonRpcError(value: unknown): JsonRpcError {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.hasOwn(value, "code") ||
    !Object.hasOwn(value, "message") ||
    !Number.isSafeInteger((value as { code?: unknown }).code) ||
    typeof (value as { message?: unknown }).message !== "string"
  ) {
    throw new RpcTransportFailure("RPC_REQUEST_FAILED", true);
  }
  return value as JsonRpcError;
}

function validateSuccessfulResult(method: string, result: unknown): void {
  if (method === "eth_call" && (typeof result !== "string" || !hexBytesPattern.test(result)))
    throw new MalformedProviderResultFailure("eth_call");
}

function classifyJsonRpcError(
  method: string,
  error: JsonRpcError,
): BackfillFailure | RpcTransportFailure | DeterministicContractCallFailure {
  if (transientJsonRpcCodes.has(error.code))
    return new RpcTransportFailure("RPC_RATE_LIMITED", true);
  // JSON-RPC code 3 is the EIP-1474 execution-error class. Restrict this
  // payload-free signal to eth_call: source adapters decide whether a specific
  // call is launch-local; no other deterministic provider error is quarantined.
  if (method === "eth_call" && error.code === 3) {
    return new DeterministicContractCallFailure(error.data === "0x" ? "zero_data" : "revert");
  }
  return new BackfillFailure("RPC_JSONRPC_DETERMINISTIC", "rpc_jsonrpc");
}

class RpcTransportFailure extends Error {
  constructor(
    readonly code: "RPC_RATE_LIMITED" | "RPC_REQUEST_FAILED" | "RPC_TIMEOUT",
    readonly retryable: boolean,
    readonly retryAfter: RetryAfter = { kind: "fallback" },
  ) {
    super(code);
  }
}

type RetryAfter = { kind: "fallback" } | { kind: "delay"; ms: number } | { kind: "unadmittable" };

function disposeResponseBody(response: Response, controller: AbortController): void {
  // Do not buffer rejected or unsupported-encoding bodies. Abort synchronously,
  // then request a best-effort stream cancel without awaiting untrusted cleanup.
  controller.abort();
  try {
    const cancellation = response.body?.cancel();
    if (cancellation) void cancellation.catch(() => undefined);
  } catch {
    // Rejection cleanup must never replace the classified HTTP failure.
  }
}

function retryAfter(response: Response, now: number): RetryAfter {
  const value = response.headers.get("retry-after");
  if (!value) return { kind: "fallback" };
  if (/^[0-9]+$/.test(value)) {
    const milliseconds = BigInt(value) * 1_000n;
    if (milliseconds > BigInt(MAX_RETRY_AFTER_MS)) return { kind: "unadmittable" };
    return { kind: "delay", ms: Number(milliseconds) };
  }
  const retryAt = Date.parse(value);
  if (!Number.isFinite(retryAt)) return { kind: "fallback" };
  const milliseconds = Math.max(0, retryAt - now);
  if (milliseconds > MAX_RETRY_AFTER_MS) return { kind: "unadmittable" };
  return { kind: "delay", ms: milliseconds };
}

async function readIdentityBody(
  response: Response,
  maxBytes: number,
  controller: AbortController,
): Promise<string> {
  if (!response.body) throw new RpcTransportFailure("RPC_REQUEST_FAILED", true);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maxBytes) {
        controller.abort();
        throw new BackfillFailure("RPC_RESPONSE_TOO_LARGE", "rpc_response");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}
