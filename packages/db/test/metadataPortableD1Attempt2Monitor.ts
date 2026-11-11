// Finite operator monitor. No timer, native read or work starts at import.
import { performance } from "node:perf_hooks";
import {
  STORAGE_POLICY as P,
  storageCheck,
  requireCapacity,
  requireBinding,
  capacityGrowth,
  type CapacityBinding,
  type CapacityReader,
  type CapacitySample,
  type StorageScope,
} from "./metadataPortableD1Attempt2Capacity.js";

export type MonitorClock = {
  now(): number;
  later(callback: () => void, ms: number): unknown;
  cancel(timer: unknown): void;
};
const clock: MonitorClock = {
  now: () => performance.now(),
  later: (fn, ms) => setTimeout(fn, ms),
  cancel: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};
export type RetentionHandoff = Readonly<{
  phrase: "ACKNOWLEDGE_ATTEMPT2_ATTENDED_RETENTION";
  operator: string;
  bindingSha256: string;
  lifecycle: string;
  acceptedAt: number; // Same monotonic clock as this window, not an unauthenticated wall-clock claim.
  until: number;
}>;
export type MonitorResult = {
  status: "COMPLETE_PENDING_REVIEW" | "STOP_RETAIN_RESOURCES";
  reason?: string;
  samples: number;
  growth?: ReturnType<typeof capacityGrowth>;
  segments?: {
    phase: StorageScope["phase"];
    lifecycle: string;
    growth: ReturnType<typeof capacityGrowth>;
  }[];
  automaticRetry: false;
  cleanupDispatched: false;
};
export class StorageMonitor {
  private readonly origin: number;
  private readonly deadline: number;
  private readonly abort = new AbortController();
  private running = false;
  private stopped = false;
  private finished = false;
  private count = 0;
  private bytes = 0;
  private previous?: CapacitySample;
  private first?: CapacitySample;
  private timer?: unknown;
  private watchdog?: unknown;
  private failure?: string;
  private readonly binding: CapacityBinding;
  private scope: StorageScope;
  private reader: CapacityReader;
  private readonly segments: {
    scope: StorageScope;
    first: CapacitySample;
    last: CapacitySample;
  }[] = [];
  constructor(
    private readonly options: {
      binding: CapacityBinding;
      scope: StorageScope;
      bindingSha256: string;
      windowMs: number;
      reader: CapacityReader;
      retentionOperator: string;
      // This callback may only abort the already authorized, owned proof tree.
      // Provisioning/initialization windows supply a callback that latches no further dispatch.
      stopWork: () => void;
      clock?: MonitorClock;
    },
  ) {
    storageCheck(
      Number.isInteger(options.windowMs) &&
        options.windowMs > 0 &&
        options.windowMs <= P.maximumWindowMs &&
        /^[a-f0-9]{64}$/.test(options.bindingSha256) &&
        /^[a-zA-Z0-9_.-]{1,64}$/.test(options.retentionOperator),
      "MONITOR_BOUND",
    );
    requireBinding(options.binding, options.scope);
    this.binding = structuredClone(options.binding);
    this.scope = structuredClone(options.scope);
    this.reader = options.reader;
    this.origin = this.time.now();
    this.deadline = this.origin + options.windowMs;
  }
  private get time() {
    return this.options.clock ?? clock;
  }
  get signal() {
    return this.abort.signal;
  }
  requireExecutionBinding(expected: {
    daemonId: string;
    nonce: string;
    volumeName: string;
    lifecycle: string;
  }) {
    storageCheck(
      !this.stopped &&
        !this.finished &&
        this.scope.phase === "execution" &&
        this.binding.daemonId === expected.daemonId &&
        this.binding.nonce === expected.nonce &&
        this.binding.volumeName === expected.volumeName &&
        this.scope.lifecycle === expected.lifecycle,
      "EXECUTION_BINDING",
    );
  }
  assertHealthy() {
    if (
      !this.stopped &&
      !this.finished &&
      this.previous &&
      (this.time.now() >= this.deadline ||
        this.time.now() - this.previous.completed >= P.maximumGapMs)
    )
      this.stop("STALE_OR_EXPIRED");
    storageCheck(!this.stopped && !this.finished && this.previous, "MONITOR_STOPPED");
  }
  private stop(reason: string) {
    if (this.stopped || this.finished) return;
    this.stopped = true;
    this.failure = reason;
    this.time.cancel(this.timer);
    this.time.cancel(this.watchdog);
    this.abort.abort();
    // A failed containment callback never grants another dispatch, sample or cleanup.
    try {
      this.options.stopWork();
    } catch {
      this.failure = "CONTAINMENT_UNCERTAIN";
    }
  }
  async start() {
    storageCheck(
      !this.previous && !this.running && !this.stopped && !this.finished,
      "MONITOR_REUSED",
    );
    this.watchdog = this.time.later(
      () => this.stop("SAMPLE_GAP"),
      Math.min(P.maximumGapMs, this.deadline - this.time.now()),
    );
    await this.sample(true);
    this.assertHealthy();
  }
  // Public for deterministic offline validation and an explicit final checkpoint. Overlap latches STOP.
  async sample(admission = false) {
    if (this.running) {
      this.stop("OVERLAP");
      throw new Error("D1_A2_STORAGE_OVERLAP");
    }
    storageCheck(!this.stopped && !this.finished, "MONITOR_STOPPED");
    this.running = true;
    let sampleTimer: unknown;
    try {
      storageCheck(
        this.count < P.maximumSamples && this.time.now() < this.deadline,
        "MONITOR_BOUND",
      );
      this.count++;
      const deadline = Math.min(this.deadline, this.time.now() + P.sampleMs);
      const requestedAt = this.time.now();
      const result = await new Promise<CapacitySample>((resolve, reject) => {
        const aborted = () => reject(new Error("D1_A2_STORAGE_ABORTED"));
        this.signal.addEventListener("abort", aborted, { once: true });
        sampleTimer = this.time.later(() => {
          this.stop("SAMPLE_DEADLINE");
          reject(new Error("D1_A2_STORAGE_SAMPLE_DEADLINE"));
        }, deadline - this.time.now());
        // Always observe a late provider rejection; never admit its late result.
        Promise.resolve()
          .then(() => this.reader({ deadline, signal: this.signal }))
          .then(resolve, reject)
          .finally(() => this.signal.removeEventListener("abort", aborted));
      });
      storageCheck(!this.signal.aborted && this.time.now() < deadline, "DEADLINE");
      requireCapacity(result, this.binding, this.scope, this.time.now(), admission);
      storageCheck(result.started >= requestedAt, "REUSED_SAMPLE");
      if (this.previous)
        storageCheck(
          result.started >= this.previous.completed &&
            result.completed - this.previous.completed < P.maximumGapMs,
          "SAMPLE_GAP",
        );
      this.bytes += Buffer.byteLength(JSON.stringify(result));
      storageCheck(this.bytes <= P.maximumEvidenceBytes, "EVIDENCE_BOUND");
      this.first ??= structuredClone(result);
      this.previous = structuredClone(result);
      this.time.cancel(this.watchdog);
      this.watchdog = this.time.later(
        () => this.stop("SAMPLE_GAP_OR_WINDOW_DEADLINE"),
        Math.min(P.maximumGapMs, this.deadline - this.time.now()),
      );
      this.time.cancel(this.timer);
      this.timer = this.time.later(() => {
        void this.sample().catch(() => {});
      }, P.intervalMs);
    } catch (e) {
      this.stop(
        e instanceof Error && /^D1_A2_STORAGE_[A-Z_]+$/.test(e.message)
          ? e.message
          : "MEASUREMENT_FAILED",
      );
      throw new Error("D1_A2_STORAGE_STOP_RETAIN_RESOURCES");
    } finally {
      this.time.cancel(sampleTimer);
      this.running = false;
    }
  }
  async transition(
    next: StorageScope,
    reader: CapacityReader,
    evidence: {
      bindingSha256: string;
      previousLifecycle: string;
      nextLifecycle: string;
      receiptSha256: string;
    },
  ) {
    try {
      this.assertHealthy();
      const allowed: Record<StorageScope["phase"], StorageScope["phase"][]> = {
        "before-create": ["volume-created"],
        "volume-created": ["initializing"],
        initializing: ["execution", "retained"],
        execution: ["retained"],
        retained: [],
      };
      storageCheck(
        !this.running &&
          allowed[this.scope.phase].includes(next.phase) &&
          evidence.bindingSha256 === this.options.bindingSha256 &&
          evidence.previousLifecycle === this.scope.lifecycle &&
          evidence.nextLifecycle === next.lifecycle &&
          /^[a-f0-9]{64}$/.test(evidence.receiptSha256) &&
          next.lifecycle !== this.scope.lifecycle,
        "TRANSITION",
      );
      requireBinding(this.binding, next);
      // Caller must first independently validate the acknowledged creation receipt.
      // These integrity fields alone are not authorization to adopt a resource.
      this.segments.push({ scope: this.scope, first: this.first!, last: this.previous! });
      this.scope = structuredClone(next);
      this.reader = reader;
      this.first = undefined;
      this.time.cancel(this.timer);
      await this.sample(); // Same deadline, counters, gap watchdog and STOP latch. No refunds.
    } catch {
      this.stop("TRANSITION_UNCERTAIN");
      throw new Error("D1_A2_STORAGE_STOP_RETAIN_RESOURCES");
    }
  }
  finish(handoff: RetentionHandoff): MonitorResult {
    try {
      this.assertHealthy();
      storageCheck(
        !this.running &&
          handoff.phrase === "ACKNOWLEDGE_ATTEMPT2_ATTENDED_RETENTION" &&
          handoff.operator === this.options.retentionOperator &&
          handoff.bindingSha256 === this.options.bindingSha256 &&
          handoff.lifecycle === this.scope.lifecycle &&
          handoff.acceptedAt >= this.previous!.completed &&
          handoff.acceptedAt <= this.time.now() &&
          this.time.now() - handoff.acceptedAt < P.maximumGapMs &&
          handoff.until > this.time.now() &&
          handoff.until <= this.time.now() + P.maximumWindowMs,
        "HANDOFF_REQUIRED",
      );
      this.finished = true;
      this.time.cancel(this.timer);
      this.time.cancel(this.watchdog);
      this.abort.abort(); // Close all read transports; does not stop PostgreSQL/Docker.
      return {
        status: "COMPLETE_PENDING_REVIEW",
        samples: this.count,
        growth: capacityGrowth(this.first!, this.previous!),
        segments: [
          ...this.segments,
          { scope: this.scope, first: this.first!, last: this.previous! },
        ].map(({ scope, first, last }) => ({
          phase: scope.phase,
          lifecycle: scope.lifecycle,
          growth: capacityGrowth(first, last),
        })),
        automaticRetry: false,
        cleanupDispatched: false,
      };
    } catch {
      this.stop("HANDOFF_REQUIRED");
      return this.result();
    }
  }
  fail(reason: string): MonitorResult {
    this.stop(/^[A-Z_]{1,64}$/.test(reason) ? reason : "UNKNOWN_OUTCOME");
    return this.result();
  }
  private result(): MonitorResult {
    return {
      status: "STOP_RETAIN_RESOURCES",
      reason: this.failure,
      samples: this.count,
      automaticRetry: false,
      cleanupDispatched: false,
    };
  }
}
