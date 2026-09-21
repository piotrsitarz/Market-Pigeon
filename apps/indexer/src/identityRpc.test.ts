import { describe, expect, it, vi } from "vitest";

import { IdentityRpc } from "./identityRpc.js";

function response(body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status: 200, headers });
}

describe("identity-only bounded RPC", () => {
  it("sends identity encoding and returns a bounded result", async () => {
    const fetchFn = vi.fn().mockResolvedValue(response('{"jsonrpc":"2.0","result":"0x1"}'));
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

  it("fails deterministic JSON-RPC errors after one attempt without exposing provider text", async () => {
    const secret = "https://provider.example/private-error";
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32602, message: secret } })),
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

  it("retries only the documented transient JSON-RPC code and renews before each attempt", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(response('{"jsonrpc":"2.0","error":{"code":-32005}}'))
      .mockResolvedValueOnce(response('{"jsonrpc":"2.0","result":"0x1"}'));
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
});
