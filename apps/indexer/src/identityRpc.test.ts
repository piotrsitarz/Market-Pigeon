import { describe, expect, it, vi } from "vitest";

import { MalformedProviderResultFailure } from "@market-pigeon/chain";

import { IdentityRpc } from "./identityRpc.js";

function response(body: string, headers: Record<string, string> = {}, status = 200): Response {
  return new Response(body, { status, headers });
}

function rejectedResponse(status: number, cancel: () => Promise<void>): Response {
  return {
    status,
    ok: false,
    headers: new Headers(),
    body: { cancel },
  } as unknown as Response;
}

function unsupportedEncodingResponse(cancel: () => Promise<void>): Response {
  return {
    status: 200,
    ok: true,
    headers: new Headers({ "content-encoding": "gzip" }),
    body: { cancel },
  } as unknown as Response;
}

describe("identity-only bounded RPC", () => {
  it("retries a complete malformed successful eth_call operation within normal attempt accounting", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":1,"result":"0x"}'))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x00"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      let logicalAttempts = 0;
      const result = rpc.retryMalformedProviderResultOperation(async () => {
        const value = await rpc.request<string>("eth_call");
        if (logicalAttempts++ === 0) throw new MalformedProviderResultFailure("eth_call");
        return value;
      });

      await Promise.resolve();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(250);

      await expect(result).resolves.toBe("0x00");
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(rpc.attempts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["eth_call", "eth_getCode"] as const)(
    "exhausts malformed successful %s retries as a stable RPC failure",
    async (method) => {
      vi.useFakeTimers();
      try {
        const fetchFn = vi
          .fn()
          .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":1,"result":"0x"}'))
          .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x"}'));
        const rpc = new IdentityRpc(
          "https://provider.example",
          {
            maxAttempts: 2,
            maxRetriesPerOperation: 1,
            maxRuntimeMs: 5_000,
            requestTimeoutMs: 500,
            maxResponseBytes: 1_000,
          },
          fetchFn,
        );
        const result = rpc.retryMalformedProviderResultOperation(async () => {
          await rpc.request(method);
          throw new MalformedProviderResultFailure(method);
        });

        const assertion = expect(result).rejects.toMatchObject({
          code: "RPC_REQUEST_FAILED",
          stage: "rpc",
          retryable: false,
        });
        await vi.advanceTimersByTimeAsync(250);

        await assertion;
        expect(fetchFn).toHaveBeenCalledTimes(2);
        expect(rpc.attempts).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("retries a complete malformed successful eth_getCode operation within normal attempt accounting", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":1,"result":"0x0"}'))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x6000"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      let logicalAttempts = 0;
      const result = rpc.retryMalformedProviderResultOperation(async () => {
        const value = await rpc.request<string>("eth_getCode");
        if (logicalAttempts++ === 0) throw new MalformedProviderResultFailure("eth_getCode");
        return value;
      });

      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(250);

      await expect(result).resolves.toBe("0x6000");
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(rpc.attempts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not start a malformed-result retry that cannot finish before the work deadline", async () => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 500,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn(),
      () => 0,
    );
    const operation = vi.fn().mockRejectedValue(new MalformedProviderResultFailure("eth_call"));

    await expect(rpc.retryMalformedProviderResultOperation(operation)).rejects.toMatchObject({
      code: "RUN_DEADLINE_EXCEEDED",
      stage: "rpc_deadline",
    });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("sends identity encoding and returns a bounded result", async () => {
    const fetchFn = vi.fn().mockResolvedValue(response('{"jsonrpc":"2.0","id":1,"result":"0x1"}'));
    const rpc = new IdentityRpc(
      "https://provider.example/private",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 100,
      },
      fetchFn,
    );
    await expect(rpc.request("eth_chainId")).resolves.toBe("0x1");
    expect(fetchFn.mock.calls[0][1].headers["accept-encoding"]).toBe("identity");
    expect(fetchFn.mock.calls[0][1].redirect).toBe("error");
    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toMatchObject({ jsonrpc: "2.0", id: 1 });
  });

  it.each([301, 302, 307, 308])(
    "rejects HTTP %i redirects without forwarding the JSON-RPC POST to another URL",
    async (status) => {
      const configuredUrl = "https://provider.example/configured";
      const redirectedUrl = "https://redirect.example/other";
      const fetchFn = vi.fn(async (url: string, options: RequestInit) => {
        expect(url).toBe(configuredUrl);
        expect(options.redirect).toBe("error");
        expect(options.method).toBe("POST");
        expect(options.body).toContain('"eth_chainId"');
        throw new TypeError(`redirect ${status} rejected`);
      });
      const rpc = new IdentityRpc(
        configuredUrl,
        {
          maxAttempts: 1,
          maxRetriesPerOperation: 0,
          maxRuntimeMs: 1_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 100,
        },
        fetchFn as typeof fetch,
      );

      await expect(rpc.request("eth_chainId")).rejects.toMatchObject({
        code: "RPC_REQUEST_FAILED",
        stage: "rpc",
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(fetchFn).not.toHaveBeenCalledWith(redirectedUrl, expect.anything());
      expect(rpc.attempts).toBe(1);
    },
  );

  it.each([
    ["missing jsonrpc", { id: 1, result: "0x1" }],
    ["wrong jsonrpc version", { jsonrpc: "1.0", id: 1, result: "0x1" }],
    ["missing response ID", { jsonrpc: "2.0", result: "0x1" }],
    ["unsupported string response ID", { jsonrpc: "2.0", id: "1", result: "0x1" }],
    ["stale response ID", { jsonrpc: "2.0", id: 2, result: "0x1" }],
  ])("rejects a %s response envelope before accepting its result", async (_label, envelope) => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 100,
      },
      vi.fn().mockResolvedValue(response(JSON.stringify(envelope))),
    );

    await expect(rpc.request("eth_chainId")).rejects.toMatchObject({
      code: "RPC_REQUEST_FAILED",
      stage: "rpc",
    });
  });

  it.each([
    ["missing message", { code: 3 }],
    ["non-string message", { code: 3, message: 123 }],
    ["string code", { code: "3", message: "execution reverted" }],
    ["null error", null],
    ["array error", []],
  ])(
    "rejects a structurally malformed %s JSON-RPC error before eth_call interpretation",
    async (_label, error) => {
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 0,
          maxRuntimeMs: 1_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        vi.fn().mockResolvedValue(response(JSON.stringify({ jsonrpc: "2.0", id: 1, error }))),
      );

      const failure = await rpc.request("eth_call").catch((caught: unknown) => caught);
      expect(failure).toMatchObject({ code: "RPC_REQUEST_FAILED", stage: "rpc" });
      expect(failure).not.toMatchObject({ name: "DeterministicContractCallFailure" });
    },
  );

  it.each([
    [
      "both result and error",
      { jsonrpc: "2.0", id: 1, result: "0x1", error: { code: 3, message: "reverted" } },
    ],
    ["neither result nor error", { jsonrpc: "2.0", id: 1 }],
  ])("rejects an envelope with %s", async (_label, envelope) => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(response(JSON.stringify(envelope))),
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({
      code: "RPC_REQUEST_FAILED",
      stage: "rpc",
    });
  });

  it.each([
    ["null", null],
    ["number", 1],
    ["object", {}],
    ["array", []],
    ["missing prefix", "1234"],
    ["odd-length hex", "0x0"],
    ["non-hex bytes", "0xgg"],
  ])("rejects a malformed successful eth_call result (%s) before viem", async (_label, result) => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }))),
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({
      name: "MalformedProviderResultFailure",
      method: "eth_call",
    });
  });

  it.each(["0x", "0x00", "0x1234", "0xAbCd"])(
    "accepts a structurally valid successful eth_call result (%s) at the raw boundary",
    async (result) => {
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 0,
          maxRuntimeMs: 1_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        vi.fn().mockResolvedValue(response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }))),
      );

      await expect(rpc.request("eth_call")).resolves.toBe(result);
    },
  );

  it("reuses the bounded logical retry for a malformed raw successful eth_call result", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":1,"result":"0x0"}'))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x00"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      const result = rpc.retryMalformedProviderResultOperation(() => rpc.request("eth_call"));

      await Promise.resolve();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(250);

      await expect(result).resolves.toBe("0x00");
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(rpc.attempts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("exhausts persistent malformed raw successful eth_call results through the existing retry", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":1,"result":null}'))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0xgg"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      const result = rpc.retryMalformedProviderResultOperation(() => rpc.request("eth_call"));

      const assertion = expect(result).rejects.toMatchObject({
        code: "RPC_REQUEST_FAILED",
        stage: "rpc",
        retryable: false,
      });
      await vi.advanceTimersByTimeAsync(250);

      await assertion;
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(rpc.attempts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects compressed and oversized responses without retaining their bodies", async () => {
    const common = {
      maxAttempts: 2,
      maxRetriesPerOperation: 0,
      maxRuntimeMs: 1_000,
      requestTimeoutMs: 500,
      maxResponseBytes: 10,
    };
    await expect(
      new IdentityRpc(
        "https://provider.example",
        common,
        vi.fn().mockResolvedValue(response("{}", { "content-encoding": "gzip" })),
      ).request("eth_chainId"),
    ).rejects.toMatchObject({ code: "RPC_CONTENT_ENCODING_UNSUPPORTED" });
    await expect(
      new IdentityRpc(
        "https://provider.example",
        common,
        vi.fn().mockResolvedValue(response('{"result":"this is too large"}')),
      ).request("eth_chainId"),
    ).rejects.toMatchObject({ code: "RPC_RESPONSE_TOO_LARGE" });
  });

  it("disposes an unsupported-encoding body before returning its stable failure", async () => {
    let bodyLive = true;
    const cancel = vi.fn(async () => {
      bodyLive = false;
    });
    const fetchFn = vi.fn().mockResolvedValue(unsupportedEncodingResponse(cancel));
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 1,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 100,
      },
      fetchFn,
    );

    await expect(rpc.request("eth_chainId")).rejects.toMatchObject({
      code: "RPC_CONTENT_ENCODING_UNSUPPORTED",
      stage: "rpc_response",
    });
    expect(fetchFn.mock.calls[0]?.[1].signal.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(bodyLive).toBe(false);
  });

  it("does not let unsupported-encoding cleanup failure replace the primary code", async () => {
    const cancel = vi.fn().mockRejectedValue(new Error("cleanup failure"));
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 1,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 100,
      },
      vi.fn().mockResolvedValue(unsupportedEncodingResponse(cancel)),
    );

    await expect(rpc.request("eth_chainId")).rejects.toMatchObject({
      code: "RPC_CONTENT_ENCODING_UNSUPPORTED",
      stage: "rpc_response",
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("fails deterministic JSON-RPC errors after one attempt without exposing provider text", async () => {
    const secret = "https://provider.example/private-error";
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: secret } }),
        ),
      );
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 3,
        maxRetriesPerOperation: 2,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      fetchFn,
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({
      code: "RPC_JSONRPC_DETERMINISTIC",
      stage: "rpc_jsonrpc",
      retryable: false,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("preserves a sanitized deterministic eth_call revert for launch-local proof handling", async () => {
    const secret = "https://provider.example/private-revert-data";
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 3,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(
        response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            error: { code: 3, message: secret, data: "0x" },
          }),
        ),
      ),
    );

    const failure = await rpc.request("eth_call").catch((error: unknown) => error);
    expect(failure).toMatchObject({
      name: "DeterministicContractCallFailure",
      kind: "zero_data",
    });
    expect(JSON.stringify(failure)).not.toContain(secret);
  });

  it("keeps an execution error outside eth_call terminal", async () => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 3,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(
        response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            error: { code: 3, message: "provider details" },
          }),
        ),
      ),
    );

    await expect(rpc.request("eth_getLogs")).rejects.toMatchObject({
      code: "RPC_JSONRPC_DETERMINISTIC",
      stage: "rpc_jsonrpc",
    });
  });

  it("contains a non-rate-limited HTTP failure behind the stable RPC request code", async () => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(response("provider details", {}, 400)),
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({
      code: "RPC_REQUEST_FAILED",
      stage: "rpc",
      retryable: false,
    });
  });

  it.each([400, 401, 403, 404])("keeps ordinary HTTP %i non-retryable", async (status) => {
    const fetchFn = vi.fn().mockResolvedValue(response("provider details", {}, status));
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      fetchFn,
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({ code: "RPC_REQUEST_FAILED" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("cancels a rejected 4xx response body before returning its stable failure", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(rejectedResponse(400, cancel)),
    );

    await expect(rpc.request("eth_chainId")).rejects.toMatchObject({ code: "RPC_REQUEST_FAILED" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("does not let rejected-body cancellation replace the stable HTTP failure", async () => {
    const cancel = vi.fn().mockRejectedValue(new Error("cleanup failure"));
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(rejectedResponse(400, cancel)),
    );

    await expect(rpc.request("eth_chainId")).rejects.toMatchObject({
      code: "RPC_REQUEST_FAILED",
      stage: "rpc",
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("retries HTTP 408 within the existing bounded request policy", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response("", {}, 408))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      const result = rpc.request("eth_chainId");
      await Promise.resolve();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(250);

      await expect(result).resolves.toBe("0x1");
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("exhausts repeated HTTP 408 through the stable request-failure path", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn().mockResolvedValue(response("", {}, 408));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      const result = rpc.request("eth_chainId");
      const assertion = expect(result).rejects.toMatchObject({
        code: "RPC_REQUEST_FAILED",
        stage: "rpc",
      });
      await vi.advanceTimersByTimeAsync(250);

      await assertion;
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps retryable HTTP 5xx failures within the existing bounded request policy", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response("", {}, 503))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );
      const result = rpc.request("eth_chainId");
      await vi.advanceTimersByTimeAsync(250);

      await expect(result).resolves.toBe("0x1");
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([408, 503])("cancels HTTP %i before its retry starts", async (status) => {
    vi.useFakeTimers();
    try {
      const cancel = vi.fn().mockResolvedValue(undefined);
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(rejectedResponse(status, cancel))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
      );

      const result = rpc.request("eth_chainId");
      await vi.advanceTimersByTimeAsync(0);
      expect(cancel).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(250);
      await expect(result).resolves.toBe("0x1");
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("honors admitted Retry-After and never shortens a valid above-bound cooldown", async () => {
    vi.useFakeTimers();
    try {
      const admittedFetch = vi
        .fn()
        .mockResolvedValueOnce(response("", { "retry-after": "1" }, 429))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
      const admitted = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        admittedFetch,
      );
      const admittedResult = admitted.request("eth_chainId");
      await vi.advanceTimersByTimeAsync(999);
      expect(admittedFetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(admittedResult).resolves.toBe("0x1");

      const rejectedFetch = vi.fn().mockResolvedValue(response("", { "retry-after": "2" }, 429));
      const rejected = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        rejectedFetch,
      );
      await expect(rejected.request("eth_chainId")).rejects.toMatchObject({
        code: "RPC_RATE_LIMITED",
        stage: "rpc",
      });
      expect(rejectedFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses fallback for absent or invalid Retry-After and lets the deadline win for an admitted delay", async () => {
    vi.useFakeTimers();
    try {
      for (const header of [undefined, "invalid"]) {
        const fetchFn = vi
          .fn()
          .mockResolvedValueOnce(response("", header ? { "retry-after": header } : {}, 429))
          .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
        const rpc = new IdentityRpc(
          "https://provider.example",
          {
            maxAttempts: 2,
            maxRetriesPerOperation: 1,
            maxRuntimeMs: 5_000,
            requestTimeoutMs: 500,
            maxResponseBytes: 1_000,
          },
          fetchFn,
        );
        const result = rpc.request("eth_chainId");
        await vi.advanceTimersByTimeAsync(250);
        await expect(result).resolves.toBe("0x1");
      }

      const deadlineFetch = vi.fn().mockResolvedValue(response("", { "retry-after": "1" }, 429));
      const deadline = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 1_400,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        deadlineFetch,
        () => 0,
      );
      await expect(deadline.request("eth_chainId")).rejects.toMatchObject({
        code: "RUN_DEADLINE_EXCEEDED",
        stage: "rpc_deadline",
      });
      expect(deadlineFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("honors bounded HTTP-date Retry-After values without shortening them", async () => {
    vi.useFakeTimers();
    try {
      const now = 1_700_000_000_000;
      const withinCap = new Date(now + 1_000).toUTCString();
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(response("", { "retry-after": withinCap }, 429))
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
      const rpc = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        fetchFn,
        () => now,
      );
      const result = rpc.request("eth_chainId");
      await vi.advanceTimersByTimeAsync(999);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBe("0x1");

      const aboveCapFetch = vi
        .fn()
        .mockResolvedValue(
          response("", { "retry-after": new Date(now + 2_000).toUTCString() }, 429),
        );
      const aboveCap = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        aboveCapFetch,
        () => now,
      );
      await expect(aboveCap.request("eth_chainId")).rejects.toMatchObject({
        code: "RPC_RATE_LIMITED",
        stage: "rpc",
      });
      expect(aboveCapFetch).toHaveBeenCalledTimes(1);

      const pastFetch = vi
        .fn()
        .mockResolvedValueOnce(
          response("", { "retry-after": new Date(now - 1_000).toUTCString() }, 429),
        )
        .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
      const past = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 5_000,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        pastFetch,
        () => now,
      );
      const pastResult = past.request("eth_chainId");
      await vi.advanceTimersByTimeAsync(0);
      await expect(pastResult).resolves.toBe("0x1");

      const deadlineFetch = vi
        .fn()
        .mockResolvedValue(
          response("", { "retry-after": new Date(now + 1_000).toUTCString() }, 429),
        );
      const deadline = new IdentityRpc(
        "https://provider.example",
        {
          maxAttempts: 2,
          maxRetriesPerOperation: 1,
          maxRuntimeMs: 1_400,
          requestTimeoutMs: 500,
          maxResponseBytes: 1_000,
        },
        deadlineFetch,
        () => now,
      );
      await expect(deadline.request("eth_chainId")).rejects.toMatchObject({
        code: "RUN_DEADLINE_EXCEEDED",
        stage: "rpc_deadline",
      });
      expect(deadlineFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("contains an exhausted retryable transport failure behind a stable RPC code", async () => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockRejectedValue(new Error("provider details")),
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({
      code: "RPC_REQUEST_FAILED",
      stage: "rpc",
      retryable: false,
    });
  });

  it("preserves the stable rate-limit result for HTTP 429", async () => {
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 2,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      vi.fn().mockResolvedValue(response("", {}, 429)),
    );

    await expect(rpc.request("eth_call")).rejects.toMatchObject({
      code: "RPC_RATE_LIMITED",
      stage: "rpc",
      retryable: false,
    });
  });

  it("retries only the documented transient JSON-RPC code and renews before each attempt", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":1,"error":{"code":-32005}}'))
      .mockResolvedValueOnce(response('{"jsonrpc":"2.0","id":2,"result":"0x1"}'));
    const renew = vi.fn().mockResolvedValue(undefined);
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 3,
        maxRetriesPerOperation: 1,
        maxRuntimeMs: 5_000,
        requestTimeoutMs: 500,
        maxResponseBytes: 1_000,
      },
      fetchFn,
    );
    rpc.setBeforeRequest(renew);

    await expect(rpc.request("eth_chainId")).resolves.toBe("0x1");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(renew).toHaveBeenCalledTimes(2);
  });

  it("stops work at the pre-reserved terminal persistence boundary", async () => {
    let now = 0;
    const fetchFn = vi.fn();
    const rpc = new IdentityRpc(
      "https://provider.example",
      {
        maxAttempts: 3,
        maxRetriesPerOperation: 0,
        maxRuntimeMs: 1_000,
        requestTimeoutMs: 100,
        maxResponseBytes: 1_000,
      },
      fetchFn,
      () => now,
      100,
    );

    expect(rpc.remainingRuntimeMs()).toBe(900);
    expect(rpc.remainingTerminalPersistenceMs()).toBe(100);
    now = 900;
    await expect(rpc.request("eth_chainId")).rejects.toMatchObject({
      code: "RUN_DEADLINE_EXCEEDED",
      stage: "rpc_deadline",
    });
    expect(rpc.remainingTerminalPersistenceMs()).toBe(100);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
