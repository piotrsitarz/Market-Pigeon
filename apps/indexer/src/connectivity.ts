import { createRobinhoodPublicClient, provePonsV2 } from "@market-pigeon/chain";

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

export function safeFailure(error: unknown): string {
  if (!(error instanceof Error)) return "connectivity verification failed";
  // Do not print RPC library errors: they can include URL, request, or headers.
  const known = [
    "ROBINHOOD_RPC_URL is required",
    "ROBINHOOD_RPC_URL must be an HTTP(S) URL",
    "chain ID mismatch",
    "chain height below confirmation depth",
    "factory has no code",
    "factory had no code at event block",
    "no TokenLaunched log in bounded search",
    "log response exceeds bound",
    "log emitter mismatch",
    "factory launch does not exist",
    "graduation threshold mismatch",
    "token has no code",
    "curve has no code",
    "log provenance incomplete",
    "invalid bounded search options",
  ];
  if (
    known.includes(error.message) ||
    /^(event|factory|curve) (token|curve|deployer|pair token) (mismatch|is not a nonzero address)$/.test(
      error.message,
    ) ||
    /^(token|curve|deployer|pair token|curve token|curve pair token) mismatch$/.test(error.message)
  )
    return error.message;
  return "RPC call, decoding, or contract read failed";
}

async function main(): Promise<void> {
  try {
    const client = createRobinhoodPublicClient(rpcOnlyEnv(process.env));
    const proof = await provePonsV2(client);
    console.log(formatResult("PASS", proof));
  } catch (error) {
    console.error(formatResult("FAIL", { reason: safeFailure(error) }));
    process.exitCode = 1;
  }
}

if (process.env.VITEST !== "true") void main();
