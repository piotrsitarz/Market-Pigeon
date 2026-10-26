// Explicit launcher only. Never provisions a server and never reads dotenv.
import { fileURLToPath } from "node:url";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  authorize,
  boundedJson,
  D1Error,
  EXECUTION_PHRASE,
  GROUPS,
  localAbsolutePath,
  readBoundedFile,
  requireD1,
  verifyTarget,
  within,
  type Authorization,
  type Group,
} from "./metadataPortableD1Support.js";

export function parseArguments(args: readonly string[]) {
  const allowed = [
    "--group",
    "--target-file",
    "--execute",
    "--resolve-owned-prepared",
    "--terminate-owned-children",
  ];
  const parsed = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i],
      value = args[i + 1];
    requireD1(allowed.includes(key) && value && !parsed.has(key), "D1_ARGUMENTS");
    parsed.set(key, value);
  }
  const group = parsed.get("--group") as Group,
    targetFile = parsed.get("--target-file");
  requireD1(
    GROUPS.includes(group) &&
      targetFile &&
      localAbsolutePath(targetFile) &&
      !/^\.env(?:\.|$)/i.test(path.basename(targetFile)),
    "D1_ARGUMENTS",
  );
  const a: Authorization = {
    group,
    phrase: parsed.get("--execute") ?? "",
    resolvePrepared: parsed.get("--resolve-owned-prepared") === "yes",
  };
  requireD1(a.phrase === EXECUTION_PHRASE, "D1_EXECUTION_NOT_AUTHORIZED");
  requireD1(
    !parsed.has("--resolve-owned-prepared") || (a.resolvePrepared && group === "prepared"),
    "D1_ARGUMENTS",
  );
  requireD1(
    !parsed.has("--terminate-owned-children") ||
      (parsed.get("--terminate-owned-children") === "yes" && group === "process"),
    "D1_ARGUMENTS",
  );
  requireD1(group !== "prepared" || a.resolvePrepared, "D1_EXPLICIT_PREPARED_CLEANUP_REQUIRED");
  requireD1(
    group !== "process" || parsed.get("--terminate-owned-children") === "yes",
    "D1_EXPLICIT_CHILD_CLEANUP_REQUIRED",
  );
  return { authorization: a, targetFile, terminateChildren: group === "process" };
}
export function requireSuiteEvidence(result: {
  testModules: readonly {
    state(): string;
    children: { allTests(): Iterable<{ result(): { state: string } }> };
  }[];
  unhandledErrors: readonly unknown[];
}) {
  const tests = result.testModules.flatMap((m) => [...m.children.allTests()]);
  requireD1(
    result.testModules.length === 1 &&
      result.testModules.every((m) => m.state() === "passed") &&
      tests.length > 0 &&
      tests.every((t) => t.result().state === "passed") &&
      result.unhandledErrors.length === 0,
    "D1_SUITE_NOT_PASSED",
  );
}
export async function main(args: readonly string[]) {
  const started = performance.now();
  const input = parseArguments(args);
  authorize(input.authorization); // Reject ambient configuration before any external I/O.
  const raw = await readBoundedFile(input.targetFile, 16_384);
  requireD1(Buffer.byteLength(raw) <= 16_384, "D1_TARGET_BYTES");
  const target = await within(verifyTarget(JSON.parse(raw), input.authorization), 45_000);
  process.env.MP_D1_GROUP = input.authorization.group;
  process.env.MP_D1_EXECUTION = input.authorization.phrase;
  process.env.MP_D1_RESOLVE_PREPARED = input.authorization.resolvePrepared ? "yes" : "no";
  process.env.MP_D1_TERMINATE_CHILDREN = input.terminateChildren ? "yes" : "no";
  process.env.MP_D1_TARGET = boundedJson(target, 16_384);
  // Dynamic import: even Vitest worker startup is behind explicit authorization.
  let ctx: import("vitest/node").Vitest | undefined;
  try {
    const { createVitest } = await import("vitest/node");
    const starting = createVitest("test", {
      root: fileURLToPath(new URL("../", import.meta.url)),
      config: fileURLToPath(new URL("../vitest.portable-d1.config.ts", import.meta.url)),
      watch: false,
      configLoader: "runner",
    });
    ctx = await within(starting, 15_000, () => {
      // A late runner is still owned even though initial startup timed out.
      void starting.then((late) => late.close()).catch(() => {});
    });
    requireD1(ctx, "D1_RUNNER_UNAVAILABLE");
    const active = ctx;
    const remaining = Math.min(120_000, 240_000 - (performance.now() - started) - 5_000);
    requireD1(remaining > 0, "D1_LAUNCH_DEADLINE");
    const result = await within(ctx.start(), remaining, () => {
      process.exitCode = 1;
      void active.close().catch(() => {});
    });
    requireSuiteEvidence(result);
  } finally {
    try {
      if (ctx) await within(ctx.close(), 5_000);
    } finally {
      for (const name of [
        "MP_D1_TARGET",
        "MP_D1_EXECUTION",
        "MP_D1_GROUP",
        "MP_D1_RESOLVE_PREPARED",
        "MP_D1_TERMINATE_CHILDREN",
      ])
        delete process.env[name];
    }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof D1Error ? error.code : "D1_LAUNCH_FAILED");
    process.exitCode = 1;
  });
}
