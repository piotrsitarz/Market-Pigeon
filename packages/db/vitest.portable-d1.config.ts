// Opt-in only. Default CI/configs never reference this file.
import { defineConfig } from "vitest/config";
import { authorize, GROUPS, type Group } from "./test/metadataPortableD1Support.js";

const group = process.env.MP_D1_GROUP as Group;
if (!GROUPS.includes(group)) throw new Error("D1_EXPLICIT_GROUP_REQUIRED");
if (group === "process" && process.env.MP_D1_TERMINATE_CHILDREN !== "yes")
  throw new Error("D1_CHILD_CLEANUP_NOT_AUTHORIZED");
authorize({
  group,
  phrase: process.env.MP_D1_EXECUTION ?? "",
  resolvePrepared: process.env.MP_D1_RESOLVE_PREPARED === "yes",
});
export default defineConfig({
  test: {
    include: [`test/metadataPortableD1.${group}.d1.ts`],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 10_000,
    hookTimeout: 30_000,
    teardownTimeout: 5_000,
    retry: 0,
    bail: 1,
    // Bound a selected batch; it does not enlarge invocation/phase deadlines.
    reporters: ["default"],
  },
});
