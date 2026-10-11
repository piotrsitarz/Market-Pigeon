import { pathToFileURL } from "node:url";

import { MetadataFailure } from "./metadataAbi.js";
import { createMetadataRpc } from "./metadataRpc.js";
import { formatMetadataReport, metadataFailureCode, runMetadataProof } from "./metadataProof.js";

export async function metadataProofMain(
  env: NodeJS.ProcessEnv,
  argv: readonly string[],
  fetchFn: typeof fetch = fetch,
) {
  let stage = "configuration";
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
        throw new MetadataFailure("CONFIG_INVALID");
      comparisonAnchor = { blockNumber: BigInt(argv[1]), blockHash: argv[3] };
    }
    const endpoint = env.ROBINHOOD_RPC_URL;
    if (!endpoint) throw new MetadataFailure("CONFIG_INVALID");
    try {
      const url = new URL(endpoint);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      throw new MetadataFailure("CONFIG_INVALID");
    }
    stage = "metadata_proof";
    const report = await runMetadataProof(createMetadataRpc(endpoint, fetchFn), comparisonAnchor);
    stage = "output";
    const output = formatMetadataReport(report, report.limits.maxOutputBytes);
    const emitted = JSON.parse(output) as { executionStatus: string; outputStatus: string };
    return {
      output,
      exitCode:
        emitted.executionStatus === "succeeded" && emitted.outputStatus === "complete" ? 0 : 1,
    };
  } catch (error) {
    return {
      output: formatMetadataReport({
        executionStatus: "failed",
        executionCode: metadataFailureCode(error),
        code: metadataFailureCode(error),
        stage,
        retryable: false,
        liveRecommendation: "BLOCKED",
      }),
      exitCode: 1,
    };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await metadataProofMain(process.env, process.argv.slice(2));
  process.exitCode = result.exitCode;
  process.stdout.on("error", () => {
    process.exitCode = 1;
    process.stderr.write('{"executionStatus":"failed","executionCode":"OUTPUT_WRITE_FAILED"}\n');
  });
  process.stdout.write(`${result.output}\n`);
}
