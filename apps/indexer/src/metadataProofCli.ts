import { pathToFileURL } from "node:url";

import { MetadataFailure } from "./metadataAbi.js";
import { createMetadataRpc } from "./metadataRpc.js";
import {
  createMetadataDiagnosticContext,
  formatMetadataReport,
  metadataFailureCode,
  runMetadataProof,
  type MetadataDiagnosticContext,
} from "./metadataProof.js";

export function metadataCliFailure(
  context: MetadataDiagnosticContext,
  code: string,
  stage: string,
  partialReport?: Record<string, unknown>,
): { output: string; exitCode: number } {
  const output = formatMetadataReport({
    ...partialReport,
    ...context,
    executionStatus: "failed",
    executionCode: code,
    code,
    stage,
    retryable: false,
    liveRecommendation: "BLOCKED",
    ...(stage === "output"
      ? {
          outputStatus:
            partialReport?.outputStatus === "decoded_values_omitted"
              ? "decoded_values_omitted"
              : "failed",
        }
      : {}),
  });
  // A minimal formatter envelope cannot replace mandatory invocation context.
  if (partialReport && (JSON.parse(output) as { runId?: string }).runId !== context.runId)
    return metadataCliFailure(context, code, stage);
  return { output, exitCode: 1 };
}

export async function metadataProofMain(
  env: NodeJS.ProcessEnv,
  argv: readonly string[],
  fetchFn: typeof fetch = fetch,
  context: MetadataDiagnosticContext = createMetadataDiagnosticContext(),
) {
  let stage = "argument_validation";
  try {
    let comparisonAnchor: { blockNumber: bigint; blockHash: string } | undefined;
    if (argv.length) {
      if (
        argv.length !== 4 ||
        argv[0] !== "--comparison-block" ||
        !/^[1-9][0-9]{0,17}$/.test(argv[1]) ||
        argv[2] !== "--comparison-hash" ||
        !/^0x[0-9a-fA-F]{64}$/.test(argv[3])
      )
        throw new MetadataFailure("CLI_ARGUMENTS_INVALID");
      comparisonAnchor = { blockNumber: BigInt(argv[1]), blockHash: argv[3] };
    }
    stage = "rpc_configuration";
    const endpoint = env.ROBINHOOD_RPC_URL;
    if (!endpoint) throw new MetadataFailure("RPC_URL_MISSING");
    try {
      const url = new URL(endpoint);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      throw new MetadataFailure("RPC_URL_INVALID");
    }
    stage = "metadata_proof";
    const report = await runMetadataProof(
      createMetadataRpc(endpoint, fetchFn),
      comparisonAnchor,
      context,
    );
    stage = "output";
    const output = formatMetadataReport(report, report.limits.maxOutputBytes);
    const emitted = JSON.parse(output) as Record<string, unknown>;
    if (emitted.outputStatus !== "complete")
      return metadataCliFailure(
        context,
        "DIAGNOSTIC_LIMIT_EXCEEDED",
        stage,
        emitted.outputStatus === "decoded_values_omitted" ? emitted : undefined,
      );
    return {
      output,
      exitCode: emitted.executionStatus === "succeeded" ? 0 : 1,
    };
  } catch (error) {
    return metadataCliFailure(
      context,
      stage === "output" ? "OUTPUT_FORMAT_FAILED" : metadataFailureCode(error),
      stage,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const context = createMetadataDiagnosticContext();
  const result = await metadataProofMain(process.env, process.argv.slice(2), fetch, context);
  process.exitCode = result.exitCode;
  process.stdout.on("error", () => {
    process.exitCode = 1;
    process.stderr.write(
      `${metadataCliFailure(context, "OUTPUT_WRITE_FAILED", "output").output}\n`,
    );
  });
  process.stdout.write(`${result.output}\n`);
}
