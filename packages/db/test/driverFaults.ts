// Test-only characterization at public pg.Client.query / Pool.Client seams.
// No Prisma engine hooks, production budget enforcement, or application exports.
import { performance } from "node:perf_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { until, type Harness } from "./postgresHarness.js";

export function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

export async function bounded<T>(promise: Promise<T>, label: string, ms = 3_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`B2BA_WAIT_${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type Dispatch = {
  sql: string;
  attemptedAt: number;
  forwardedAt?: number;
  serverCompletedAt?: number;
  deliveredAt?: number;
  command?: string;
  sqlState?: string;
  statusAtError?: ReturnType<pg.Client["getTransactionStatus"]>;
  statusAfter?: ReturnType<pg.Client["getTransactionStatus"]>;
};
export type Hook = (entry: Dispatch, client: pg.Client) => Promise<void>;
export type Faults = { before?: Hook; forwarded?: Hook; after?: Hook; error?: Hook };

export function instrumented(harness: Harness, faults: Faults = {}, poolWaitMs = 500) {
  const trace: Dispatch[] = [];
  const sessions = new Set<pg.Client>();
  const releaseStatuses: Array<ReturnType<pg.Client["getTransactionStatus"]>> = [];
  const acquiredAt: number[] = [];
  const removed: pg.Client[] = [];
  class ObservedClient extends pg.Client {
    override query: pg.Client["query"];
    constructor(config?: pg.ClientConfig) {
      super(config);
      sessions.add(this);
      this.on("error", () => {});
      const query = super.query.bind(this) as (...args: unknown[]) => Promise<pg.QueryResult>;
      this.query = ((...args: unknown[]) => {
        const first = args[0];
        const sql =
          typeof first === "string"
            ? first
            : first && typeof first === "object" && "text" in first
              ? String(first.text)
              : undefined;
        if (!sql) throw new Error("B2BA_UNSUPPORTED_QUERY_FORM");
        const callback =
          typeof args.at(-1) === "function"
            ? (args.pop() as (error: Error | null, result?: pg.QueryResult) => void)
            : undefined;
        const entry: Dispatch = { sql, attemptedAt: performance.now() };
        trace.push(entry);
        const result = (async () => {
          try {
            await faults.before?.(entry, this);
            // Forwarded means delegated to pg, not proof that bytes reached the server.
            entry.forwardedAt = performance.now();
            const pending = query(...args);
            // Attach immediately: a forwarded hook may deliberately close the socket.
            void pending.catch(() => {});
            await faults.forwarded?.(entry, this);
            const value = await pending;
            entry.serverCompletedAt = performance.now();
            entry.command = value.command;
            entry.statusAfter = this.getTransactionStatus();
            await faults.after?.(entry, this);
            entry.deliveredAt = performance.now();
            return value;
          } catch (error) {
            const code =
              error && typeof error === "object" && "code" in error
                ? String(error.code)
                : undefined;
            entry.sqlState = code && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
            entry.statusAtError = this.getTransactionStatus();
            await faults.error?.(entry, this);
            entry.statusAfter = this.getTransactionStatus();
            throw error;
          }
        })();
        if (callback) {
          void result.then(
            (value) => callback(null, value),
            (error: Error) => callback(error),
          );
          return;
        }
        return result;
      }) as pg.Client["query"];
    }
  }
  const pool = new pg.Pool({
    ...harness.config,
    max: 1,
    connectionTimeoutMillis: poolWaitMs,
    Client: ObservedClient,
  });
  pool.on("error", () => {});
  pool.on("acquire", () => {
    acquiredAt.push(performance.now());
  });
  pool.on("release", (_error, client) => {
    releaseStatuses.push(client.getTransactionStatus());
  });
  pool.on("remove", (client) => {
    removed.push(client);
  });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool, { disposeExternalPool: false }) });
  return {
    pool,
    prisma,
    trace,
    sessions,
    releaseStatuses,
    acquiredAt,
    removed,
    async idle() {
      await until(() => pool.waitingCount === 0 && pool.totalCount === pool.idleCount, "POOL_IDLE");
    },
    async close() {
      const start = performance.now();
      // Public Client.end closes an active non-pipelined query; it does not prove COMMIT rollback.
      await bounded(Promise.all([...sessions].map((client) => client.end())), "CLIENT_END");
      await bounded(prisma.$disconnect(), "PRISMA_DISCONNECT");
      await bounded(pool.end(), "POOL_END");
      if (pool.totalCount !== 0 || pool.waitingCount !== 0) throw new Error("B2BA_POOL_LEAK");
      console.info(
        JSON.stringify({
          event: "driver_cleanup",
          elapsedMs: Math.round((performance.now() - start) * 100) / 100,
          connections: pool.totalCount,
          waiters: pool.waitingCount,
        }),
      );
      return performance.now() - start;
    },
  };
}

export type Observed = ReturnType<typeof instrumented>;
export function report(name: string, driver: Observed, timings: Record<string, number> = {}) {
  const verbs = driver.trace.map((entry) => entry.sql.trim().split(/\s+/)[0].toUpperCase());
  console.info(
    JSON.stringify({
      event: "driver_observation",
      name,
      attempted: driver.trace.length,
      forwardedToPg: driver.trace.filter((entry) => entry.forwardedAt !== undefined).length,
      serverCompleted: driver.trace.filter((entry) => entry.serverCompletedAt !== undefined).length,
      delivered: driver.trace.filter((entry) => entry.deliveredAt !== undefined).length,
      verbs,
      sqlStates: driver.trace.flatMap((entry) => (entry.sqlState ? [entry.sqlState] : [])),
      releaseStatuses: driver.releaseStatuses,
      timingsMs: Object.fromEntries(
        Object.entries(timings).map(([key, value]) => [key, Math.round(value * 100) / 100]),
      ),
    }),
  );
}

export async function outcome<T>(promise: Promise<T>) {
  return promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
}

export const serializable = {
  isolationLevel: "Serializable" as const,
  maxWait: 500,
  timeout: 2_000,
};
