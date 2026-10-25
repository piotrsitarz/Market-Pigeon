// Only the explicitly launched process group executes this module's main handler.
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  authorize,
  boundedJson,
  Connection,
  D1Error,
  EXECUTION_PHRASE,
  Invocation,
  latch,
  participants,
  requireD1,
  seedClaim,
  within,
  type Capability,
  type Profile,
  type Ledger,
} from "./metadataPortableD1Support.js";

export type ChildRequest =
  | { kind: "stale"; worker: pg.ClientConfig; capability: Capability }
  | {
      kind: "controller";
      worker: pg.ClientConfig;
      admission: pg.ClientConfig;
      profile: Profile;
      action: "claim" | "recover" | "admit";
      ids: number[];
    };
export function childReservation(request: ChildRequest) {
  if (request.kind === "stale") return 9;
  const n = participants(request.ids).length;
  return request.action === "admit" ? 9 : request.action === "claim" ? 18 + 2 * n : 18 + n;
}

export function validateChildRequest(input: unknown): ChildRequest {
  requireD1(input && typeof input === "object" && !Array.isArray(input), "D1_CHILD_INPUT");
  boundedJson(input, 16_384);
  const r = input as ChildRequest;
  requireD1(r.kind === "stale" || r.kind === "controller", "D1_CHILD_INPUT");
  const allowed =
    r.kind === "stale"
      ? ["kind", "worker", "capability"]
      : ["kind", "worker", "admission", "profile", "action", "ids"];
  requireD1(
    Object.keys(r).every((k) => allowed.includes(k)),
    "D1_CHILD_PRIVILEGE_LEAK",
  );
  const config = (c: pg.ClientConfig, role: "worker" | "admission") => {
    requireD1(
      c &&
        c.host === "127.0.0.1" &&
        Number.isInteger(c.port) &&
        c.port! >= 1024 &&
        c.port! <= 65535 &&
        c.ssl === false &&
        c.options === "" &&
        typeof c.password === "string" &&
        /^[a-f0-9]{48}$/.test(c.password) &&
        typeof c.database === "string" &&
        /^mp_d1_[0-9a-f]{32}$/.test(c.database) &&
        typeof c.user === "string" &&
        new RegExp(`^mp_d1_${role}_[0-9a-f]{12}$`).test(c.user),
      "D1_CHILD_TARGET",
    );
    requireD1(
      Object.keys(c).every((k) =>
        [
          "host",
          "port",
          "user",
          "password",
          "database",
          "ssl",
          "connectionTimeoutMillis",
          "statement_timeout",
          "lock_timeout",
          "idle_in_transaction_session_timeout",
          "application_name",
          "options",
          "client_encoding",
          "pipeline",
        ].includes(k),
      ),
      "D1_CHILD_TARGET",
    );
  };
  config(r.worker, "worker");
  if (r.kind === "controller") {
    config(r.admission, "admission");
    requireD1(
      r.worker.database === r.admission.database &&
        r.worker.port === r.admission.port &&
        r.worker.user!.slice(-12) === r.admission.user!.slice(-12) &&
        ["ACQUIRE", "RECOVER", "HOLD"].includes(r.profile) &&
        ["claim", "recover", "admit"].includes(r.action),
      "D1_CHILD_INPUT",
    );
    participants(r.ids);
  } else {
    requireD1(
      r.capability &&
        /^[0-9a-f]{64}$/.test(r.capability.secret) &&
        /^\d{1,19}$/.test(r.capability.generation) &&
        /^[0-9a-f-]{36}$/.test(r.capability.run) &&
        /^[0-9a-f-]{36}$/.test(r.capability.intent) &&
        ["ACQUIRE", "RECOVER", "HOLD"].includes(r.capability.profile),
      "D1_CHILD_CAPABILITY",
    );
  }
  return structuredClone(r);
}
type ChildResult = {
  event: "result";
  outcome: string;
  generation?: string;
  intent?: string;
  origin?: string;
  trace?: string[];
  adversaryOnly?: boolean;
  ledger?: ReturnType<Ledger["snapshot"]>;
};
/** Pure IPC state/evidence validation; never treats exit or a bare result as proof. */
export class ChildExchange {
  state: "initial" | "ready" | "released" | "result" | "failed" = "initial";
  result?: ChildResult;
  constructor(private readonly request: ChildRequest) {}
  release() {
    requireD1(this.request.kind === "stale" && this.state === "ready", "D1_CHILD_MESSAGE_ORDER");
    this.state = "released";
  }
  receive(input: unknown) {
    try {
      boundedJson(input, 8192);
      requireD1(input && typeof input === "object" && !Array.isArray(input), "D1_CHILD_MESSAGE");
      const m = input as ChildResult;
      if ((m.event as string) === "ready") {
        requireD1(
          Object.keys(m).length === 1 && this.request.kind === "stale" && this.state === "initial",
          "D1_CHILD_MESSAGE_ORDER",
        );
        this.state = "ready";
        return "ready";
      }
      requireD1(
        m.event === "result" &&
          this.state === (this.request.kind === "stale" ? "released" : "initial"),
        "D1_CHILD_MESSAGE_ORDER",
      );
      if (this.request.kind === "stale") {
        requireD1(
          Object.keys(m).every((k) => ["event", "outcome", "trace", "adversaryOnly"].includes(k)) &&
            m.outcome === "denied" &&
            m.adversaryOnly === true &&
            JSON.stringify(m.trace) ===
              JSON.stringify([
                "positive.begin",
                "positive.isolation",
                "positive.guard",
                "positive.rollback",
                "begin",
                "isolation",
                "guard",
                "rollback",
              ]),
          "D1_CHILD_EVIDENCE",
        );
      } else {
        const r = this.request,
          n = participants(r.ids).length;
        const expected = r.action === "admit" ? 8 : r.action === "claim" ? 16 + 2 * n : 16 + n;
        const l = m.ledger;
        requireD1(
          Object.keys(m).every((k) =>
            ["event", "outcome", "generation", "intent", "origin", "ledger"].includes(k),
          ) &&
            m.outcome === "completed" &&
            /^\d{1,19}$/.test(m.generation ?? "") &&
            [m.intent, m.origin].every(
              (v) => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v),
            ) &&
            l &&
            Object.values(l).every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0) &&
            l.reserved === childReservation(r) &&
            l.delegated === expected &&
            l.attempted === expected &&
            l.acknowledged === expected &&
            l.denied === 0 &&
            l.rejected === 0 &&
            l.unresolved === 0 &&
            l.attempts === (r.action === "admit" ? 1 : 2) &&
            l.setupMs <= 1500 &&
            l.setupMs + l.cleanupMs <= 2000 &&
            l.processingMs < 3000 &&
            l.ordinaryMs + l.setupMs < 20000 &&
            l.terminalMs === 0,
          "D1_CHILD_EVIDENCE",
        );
      }
      this.result = m;
      this.state = "result";
      return "result";
    } catch (error) {
      this.state = "failed";
      this.result = undefined;
      throw error;
    }
  }
}
const send = (value: unknown) => {
  requireD1(process.send, "D1_CHILD_IPC_REQUIRED");
  process.send(JSON.parse(boundedJson(value, 8192)));
};
export async function childMain() {
  authorize({
    group: "process",
    phrase: process.env.MP_D1_EXECUTION ?? "",
    resolvePrepared: false,
  });
  requireD1(process.env.MP_D1_GROUP === "process" && process.send, "D1_CHILD_NOT_AUTHORIZED");
  const init = latch(),
    release = latch();
  let request: ChildRequest | undefined;
  const owned = new Set<Connection>();
  let cancelled = false,
    ready = false,
    released = false;
  const cancel = () => {
    cancelled = true;
    process.exitCode = 1;
    init.release();
    release.release();
    for (const c of owned) void c.close().catch(() => {});
  };
  const onMessage = (message: unknown) => {
    try {
      requireD1(!cancelled && message && typeof message === "object", "D1_CHILD_MESSAGE");
      boundedJson(message, 20_000);
      const m = message as { kind?: string; request?: unknown; phrase?: string };
      if (m.kind === "init" && !request) {
        requireD1(
          Object.keys(m).every((k) => ["kind", "request", "phrase"].includes(k)),
          "D1_CHILD_MESSAGE",
        );
        requireD1(m.phrase === EXECUTION_PHRASE, "D1_CHILD_NOT_AUTHORIZED");
        request = validateChildRequest(m.request);
        init.release();
      } else if (
        m.kind === "release" &&
        request?.kind === "stale" &&
        ready &&
        !released &&
        Object.keys(m).length === 1
      ) {
        released = true;
        release.release();
      } else throw new D1Error("D1_CHILD_MESSAGE");
    } catch {
      cancel();
    }
  };
  process.on("message", onMessage);
  process.on("disconnect", cancel);
  const timer = setTimeout(cancel, 8_000);
  const connect = async (config: pg.ClientConfig) => {
    requireD1(!cancelled, "D1_CHILD_CANCELLED");
    const c = new pg.Client({
      ...config,
      connectionTimeoutMillis: 500,
      statement_timeout: 500,
      lock_timeout: 500,
      idle_in_transaction_session_timeout: 1_000,
      pipeline: false,
    });
    c.on("error", () => {});
    const connection = new Connection(c, () => owned.delete(connection));
    owned.add(connection);
    try {
      await within(c.connect(), 500, () => void connection.close().catch(() => {}));
      requireD1(!cancelled, "D1_CHILD_CANCELLED");
      return connection;
    } catch {
      await connection.close();
      throw new D1Error("D1_CHILD_CONNECT");
    }
  };
  try {
    await within(init.promise, 3_000, cancel);
    requireD1(request && !cancelled, "D1_CHILD_INPUT");
    if (request.kind === "stale") {
      const trace: string[] = [];
      const query = (c: Connection, id: string, sql: string, values: unknown[] = []) => {
        requireD1(!cancelled && trace.length < childReservation(request!), "D1_CHILD_CANCELLED");
        return c.query(id, sql, values, 500, () => {
          trace.push(id);
        });
      };
      // Reconnect deliberately happens after READY/release, without new admission credentials.
      const first = await connect(request.worker);
      const cap = request.capability;
      // Positive control: the exact old capability can open O before takeover.
      await query(first, "positive.begin", "BEGIN");
      await query(first, "positive.isolation", "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
      await query(
        first,
        "positive.guard",
        "SELECT mp_d1.setup_guard($1::bigint,$2::uuid,$3::bytea,$4::text,$5::text,$6::uuid)",
        [cap.generation, cap.run, Buffer.from(cap.secret, "hex"), cap.profile, "O", cap.intent],
      );
      await query(first, "positive.rollback", "ROLLBACK");
      await first.close();
      ready = true;
      send({ event: "ready" });
      await within(release.promise, 3_000, cancel);
      requireD1(released && !cancelled, "D1_CHILD_CANCELLED");
      const c = await connect(request.worker);
      try {
        for (const [id, sql] of [
          ["begin", "BEGIN"],
          ["isolation", "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE"],
        ] as const) {
          await query(c, id, sql);
        }
        await query(
          c,
          "guard",
          "SELECT mp_d1.setup_guard($1::bigint,$2::uuid,$3::bytea,$4::text,$5::text,$6::uuid)",
          [cap.generation, cap.run, Buffer.from(cap.secret, "hex"), cap.profile, "O", cap.intent],
        );
        send({ event: "result", outcome: "UNEXPECTED_AUTHORITY", trace });
        process.exitCode = 1;
      } catch (error) {
        requireD1(
          error instanceof D1Error && error.code === "D1_SQL_P0001",
          "D1_STALE_RESULT_UNESTABLISHED",
        );
        await query(c, "rollback", "ROLLBACK");
        send({ event: "result", outcome: "denied", trace, adversaryOnly: true });
      }
    } else {
      const r = request;
      const port = {
        database: r.worker.database!,
        roles: { owner: "not-transferred", worker: r.worker.user!, admission: r.admission.user! },
        worker: () => connect(r.worker),
        admission: () => connect(r.admission),
        chargeInvocation: () => requireD1(!cancelled, "D1_CHILD_CANCELLED"),
      };
      const invocation = new Invocation(port, childReservation(r), r.action === "admit" ? 1 : 2);
      let capability: Capability | undefined;
      try {
        const c = await invocation.admit(r.profile, r.ids);
        capability = c;
        if (r.action === "claim") await seedClaim(invocation, r.ids);
        if (r.action === "recover") {
          const w = await invocation.begin("R");
          await w.guard();
          await w.lock(r.ids);
          await w.projection();
          await w.checkpoint(r.ids, await w.revision(), 0);
          await w.commit();
        }
      } finally {
        await invocation.close();
      }
      requireD1(capability && !cancelled, "D1_CHILD_CANCELLED");
      send({
        event: "result",
        outcome: "completed",
        generation: capability.generation,
        intent: capability.intent,
        origin: capability.origin,
        ledger: invocation.ledger.snapshot(),
      });
    }
  } finally {
    clearTimeout(timer);
    process.removeListener("message", onMessage);
    process.removeListener("disconnect", cancel);
    const results = await Promise.allSettled([...owned].map((c) => c.close()));
    requireD1(
      results.every((r) => r.status === "fulfilled"),
      "D1_CHILD_CLEANUP_UNCERTAIN",
    );
    if (process.connected) process.disconnect();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void childMain().catch((error) => {
    if (process.connected)
      send({ event: "failure", code: error instanceof D1Error ? error.code : "D1_CHILD_FAILED" });
    process.exitCode = 1;
    if (process.connected) process.disconnect();
  });
}
