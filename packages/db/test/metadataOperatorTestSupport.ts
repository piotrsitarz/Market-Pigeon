import { randomUUID } from "node:crypto";
import pg from "pg";
import { vi } from "vitest";
import {
  createMetadataOperatorOwner,
  METADATA_OPERATOR_LOCK_IDENTITY,
  type MetadataOperatorConfig,
  type MetadataOperatorOwner,
  type TransactionPlan,
} from "../src/metadataOperator.js";
import type { Harness } from "./postgresHarness.js";

export function config(
  h: Harness,
  transactions: readonly TransactionPlan[] = [
    { phase: "claim", sql: 12, windowMs: 2_000, poolWaitMs: 500 },
  ],
): MetadataOperatorConfig {
  return {
    target: {
      host: "127.0.0.1",
      port: h.target.port,
      user: h.target.user,
      password: h.target.password,
      database: h.dbName,
      tls: false,
      direct: true,
    },
    advisoryIdentity: METADATA_OPERATOR_LOCK_IDENTITY,
    context: {
      runId: randomUUID(),
      chainId: 4663,
      source: "synthetic-test",
      processingIdentity: "b2bb-test",
      providerAlias: "none",
    },
    runtimeMs: 10_000,
    transactions,
    signal: new AbortController().signal,
  };
}
export function owners() {
  const values: MetadataOperatorOwner[] = [];
  return {
    create(input: MetadataOperatorConfig) {
      const owner = createMetadataOperatorOwner(input);
      values.push(owner);
      return owner;
    },
    async close() {
      const reports = await Promise.all(values.splice(0).map((owner) => owner.close()));
      if (reports.some((report) => report.cleanup !== "disposed"))
        throw new Error("B2BB_OWNER_LEAK");
    },
  };
}
type PgQuery = (...args: unknown[]) => Promise<pg.QueryResult>;
/** Faults are beneath the production guard, around real pg SQL. Never exported by the package. */
export function queryFault(
  hook: (
    sql: string,
    client: pg.Client,
    delegate: () => Promise<pg.QueryResult>,
    values: readonly unknown[],
  ) => Promise<pg.QueryResult>,
) {
  const original = pg.Client.prototype.query as PgQuery;
  return vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (
    this: pg.Client,
    ...args: unknown[]
  ) {
    const first = args[0];
    const sql =
      typeof first === "string"
        ? first
        : first && typeof first === "object" && "text" in first
          ? String(first.text)
          : "";
    if ((this as pg.Client & { session?: unknown }).session)
      return hook(
        sql,
        this,
        () => original.apply(this, args),
        typeof first === "object" &&
          first !== null &&
          "values" in first &&
          Array.isArray(first.values)
          ? first.values
          : Array.isArray(args[1])
            ? args[1]
            : [],
      );
    return original.apply(this, args);
  } as pg.Client["query"]);
}
