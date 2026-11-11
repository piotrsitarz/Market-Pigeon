# MP-007 D1-D Attempt 2 — Offline provisioning safety closure

Updated: 2026-11-11, Europe/Warsaw. **Offline preparation only; changes uncommitted.**
Baseline HEAD and fetched `origin/main`:
`e0d1efb9a9f52afa904c2dac7887749121de27e2` (PR #44).
The working tree was clean before this task's changes. The earlier assessment's
Docker observations are historical, not fresh capability evidence for this work.

**Provisioning, the storage exception, PD1-08, recovery and cleanup remain NO-GO.**
The original D1-D target remains permanently retired. Historical D1-B 43/43 PASS,
D1-C 4/4 PASS and the first D1-D INCONCLUSIVE are unchanged. This document adds
operator contracts; it neither amends an accepted ADR nor relaxes a proof limit.

## Implemented boundary

All additions are test/operator code and import-safe. No resources, PostgreSQL
connections, D1 groups, prepared transactions, recovery, staging access or cleanup
were executed. The provisioning module returns data only; it has no dispatcher.

`operator.mjs recipe <nonce>` now returns the complete plan. `inventory` still
produces only a private candidate, never an accepted baseline. The SQL-capable
`preflight`, `execute`, `audit` and `recover` entry points now explicitly refuse
with `D1_A2_REVIEWED_STORAGE_PROVIDER_REQUIRED`. Their old unmonitored dispatch
branches were removed. The underlying reviewed proof/recovery helpers remain;
restoring an operator runtime entry requires a separate reviewed integration.

This is a deliberate operational restriction: no reviewed, already-running Linux
namespace, containerd writable-snapshot mapping or measured 500 ms Windows probe
is available. A no-op provider, guessed path, WSL boot, extra helper container,
cached sample or disabled monitor must not substitute for those prerequisites.

## Measurement and proposed storage contract

The following are **proposed policy values, not an approved exception or hard quota**:

| Contract                              | Implemented bound                                                                                |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| PGDATA, including WAL                 | Strictly below 268,435,456 bytes at admission and every accepted sample                          |
| Linux and Windows admission           | Independently at least 4,294,967,296 available bytes on each                                     |
| Linux and Windows observed STOP floor | Below 2,147,483,648 available bytes on either                                                    |
| Linux inode reserve                   | At least 16,384 free inodes; less is STOP                                                        |
| Individual complete sample            | Strictly before its 500 ms deadline, or the earlier window deadline                              |
| Next scheduled sample                 | 400 ms after completion; no overlapping samples                                                  |
| Completed-sample gap                  | Less than 1,000 ms; an independent watchdog stops at expiry                                      |
| Window                                | Explicit positive integer, at most 240,000 ms, never renewed by a transition                     |
| Sample count                          | At most 600 attempted samples; no retries or counter refunds                                     |
| Probe output                          | At most 16,384 bytes per Linux/Windows response; stderr and exit failure reject the native read  |
| Decoded sampling evidence             | At most 1,048,576 bytes per window, including all attempted accepted frames                      |
| Windows evidence directory            | At most 128 entries; each file at most 1 MiB; reparse paths and duplicate file identities reject |

The inode reserve is an additional conservative proposal. It is not an estimate
of the fixture's maximum inode demand. The byte thresholds are also policy,
not demonstrated sufficient headroom. They must be reviewed with competing
workloads, filesystem metadata and recovery needs; no threshold automatically
increases when a specimen cannot fit.

The Linux probe emits full, labeled `stat`, `df -Pk`, `df -Pi` and individual
`du -sk` responses under `set -eu` and `LC_ALL=C`. No output-filter pipeline masks
a failed `du`/`df`. Parsing rejects truncation, missing sections, extra records,
malformed or impossible counts, changed root device/inode, different filesystem,
wrong data paths and overlapping allocation trees. PGDATA must be the exact
nonce volume's `_data`; canonical paths and non-symlink WAL are checked. The
existing persistent attestation also uses unfiltered direct commands and now
requires complete inode evidence and no native stderr diagnostics.

Before creation, the exact nonce volume directory must be absent. A
`volume-created` sample measures that volume while the independent resource
attestor proves the container/log/writable resources are still absent. Later
samples require independently attributed data, complete log-directory and
writable-snapshot paths on the reviewed filesystem. A containerd mapping is not
guessed from an overlay2 layout. The Linux read transport is deliberately
dependency-injected, with no executable default. Its separate review must establish
bounded capture, no retries, native status/diagnostic propagation, cancellation of
all owned remote read processes, and no VM or container lifecycle side effects.

The Windows probe uses `Get-Volume -FilePath` independently for the VHDX and
private evidence directory. They must be on the same reviewed healthy volume.
Canonical non-reparse ancestry, the volume UniqueId, and stable file identities
are required. Read-only Win32 handle queries bind each file to volume serial and
128-bit file identity; allocated sizes use `GetCompressedFileSizeW`. File identities
are rechecked after allocation reads. Missing privileges, unsupported APIs, excess
directory work, compilation/startup delay or a timeout fail closed. There is no
`fsutil`, WSL, Docker or other lifecycle subprocess inside this probe.

PGDATA, logs, writable data, evidence files and backing VHDX are separate allocated
byte observations with before/after deltas. **They are not summed.** Guest allocation
already contributes to the VHDX; CoW/shared blocks can overlap physical allocation.
Host and guest free-space counters are independent and are not reduced by these
observations a second time. Directory metadata, deleted-open files, image activity
and unrelated workloads are covered only by the backing free-space floors. No
exclusive physical-storage or peak-use claim follows. Directory traversal and
shared-disk races remain reasons that monitoring is not enforcement.

API references: [Get-Volume](https://learn.microsoft.com/en-us/powershell/module/storage/get-volume),
[allocated file size](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getcompressedfilesizew).

## Finite monitor, STOP and attended retention

`StorageMonitor` has one monotonic deadline, sample/byte counters, one active
sample and a latched STOP. It actively aborts the supplied read signal at a sample
deadline, sample gap, window expiry, incomplete response, identity/threshold
failure or overlap. Late replies cannot reopen it. A repeated healthy sample must
have been started after its own dispatch; a cached earlier frame is refused.

The state sequence is before-create -> volume-created -> initializing -> execution
-> retained. Initialization may also transition straight to retained. An externally
reviewed acknowledged receipt and independently attested next scope are required
before each transition. Integrity fields on a transition are not resource-creation
authorization. The transition validates binding/lifecycle continuity and samples
the next scope immediately, retaining the original deadline, prior gap watchdog,
all counts and per-scope growth segments. Unexpected resources or an unknown
creation outcome must STOP, not be accommodated by a new scope.

The execution wrapper additionally binds its monitor to the manifest's daemon,
nonce, volume and a deterministic digest of container ID, configuration/volume
fingerprints, creation/start times and PostgreSQL system identifier. It refuses
missing monitoring before any native/SQL helper. Storage STOP aborts only the
existing authorized proof-tree signal; the original 120 s work, 500 ms grace,
2 s force and 240 s outer ceiling are unchanged. The ten-second case, connection
limits, SQL reservations, source pins and post-resolution proof checks are unchanged.

A healthy window can finish only with an explicit, fresh attended-retention
acknowledgment from the preselected operator alias, bound to the reviewed storage
binding and current lifecycle. Its finite handoff interval is at most 240 s.
The adapter must obtain that acknowledgment under the separately authorized
operator protocol; a hand-written boolean or arbitrary username is not authority.
The acknowledgment and growth summary must be retained in the private operation
receipt by the future adapter. No PASS execution receipt is written before the
handoff succeeds. Ending a monitor does not stop PostgreSQL or Docker.

| Trigger                                                       | Required disposition                                                                    |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Disk-pressure warning, threshold/inode violation              | Latch STOP; abort owned reads, deny new work; contain only an authorized proof tree     |
| Missing, partial, stale, overlapping or timed-out monitoring  | Same STOP; no fallback, retry or PASS                                                   |
| Unknown volume/container creation result                      | Consume marker and retain every possibly owned resource; no second dispatch or adoption |
| Source, baseline, ownership, attachment or identity mismatch  | Deny work; preserve evidence and resources; no automatic new baseline                   |
| Restart/start drift, Docker/VM interruption                   | Consume experiment; retain storage; no restart or resumed proof                         |
| Unknown SQL/PREPARE/rollback result or retained prepared work | INCONCLUSIVE and retain; no automatic resolution or retry                               |
| Missing cleanup evidence or retention handoff                 | Deny success/cleanup; preserve resources and require immediate attended review          |

STOP is a control-plane action. In-flight server work, PostgreSQL background writes
and other local workloads can continue. This task authorizes no Docker stop,
backend termination, rollback or destruction to force a storage ceiling. A lost
monitor therefore needs an attended incident decision, not unattended retention.

## Receipt and baseline binding

The existing immutable creation receipt is additionally checked against the
independently supplied **raw accepted-baseline SHA-256**, canonical complete
before-inventory digest, exact before-container/volume lists, source-pin digest
and independently supplied creation-marker byte hash. Duplicate, incomplete,
foreign and retired identities reject. Both retired system identifiers are
excluded. Complete protected-network/resource comparison remains mandatory.

The private create-new/fsynced marker has exactly these fields:

```text
event = d1d_attempt2_creation_dispatch_authorized
nonce, daemonId, volumeName
acceptedBaselineSha256, sourcePinsSha256
maximumVolumes = 1
maximumContainers = 1
automaticRetry = false
issuedAt, expiresAt
```

Its finite interval is at most 35 s. The receipt additionally records
`markerSha256`, `beforeInventoryDigest`, `sourcePinsSha256` and `recordedAt`.
Volume/container/start/receipt timestamps must lie in order within the original
marker window. Missing or lower-precision evidence that cannot establish the
ordering is a refusal, not invented precision. The future adapter must review
Docker timestamp precision before claiming this contract feasible.

Byte hashes detect modification relative to independently reviewed hashes; they
are not signatures or proof of exclusive creation. Private ACLs, complete
inventories, one-shot create-new markers and exclusive operator control remain
trust roots. The future adapter must bind expected hashes to its own reviewed
authorization, rather than copy them out of the receipt being checked. A historical
creation receipt is not a fresh action grant. Failed/unknown actions cannot be
retried by choosing another marker filename or rebinding an existing receipt.

## Complete plan-only provisioning procedure

`completeProvisioningPlan(nonce)` emits the exact volume/container argument arrays,
proposed policy and ordered steps. It always reports `runtimeReady=false`,
`storageExceptionApproved=false` and `provisioningAuthorized=false`.

1. Independently review source pins, the already-running Linux probe namespace,
   active Docker-root/VHDX mapping, Windows identities, private evidence paths,
   read-process cancellation, existing image identity and exclusive operator control.
   No image pull, VM boot, helper container or storage-driver change is a fallback.
2. Capture two complete private inventory candidates and explicitly accept a new
   baseline with its independently supplied byte hash. Preserve the old baseline.
   Inventory capture remains at most seven reads/35 s per capture, 512 KiB per
   native response and 2 MiB aggregate, with no retry; two captures do not imply
   authority to create anything.
3. Admit the before-create monitor using complete independent 4 GiB guest/host
   headroom, the inode reserve and exact nonce-resource absence. Obtain separate
   approval of this proposed exception and of the exact one-volume/one-container
   creation procedure. Create-new and fsync the private marker before dispatch.
4. Dispatch one exact nonce-labeled local named-volume creation. Independently
   verify its returned identity, full inspect fingerprint, before-name absence
   and protected inventory delta. Transition to volume-created only on acknowledged
   ownership evidence. Unknown results consume the attempt and retain resources.
5. Dispatch one exact independently named container using the emitted recipe:
   pinned PostgreSQL image, `--pull never`, loopback-assigned port, `volume-nocopy`,
   one RW PGDATA volume, no other mounts, matching nonce/purpose/attempt labels,
   restart policy `no`, 512 MiB memory and equal memory-plus-swap, one CPU, 64 PIDs,
   local logs `max-size=1m`, `max-file=1`, `compress=false` and bounded health checks.
   Generate a fresh random password and inject it only into that subprocess's
   `POSTGRES_PASSWORD` environment. No secret enters the printable recipe.
6. Pin the complete PostgreSQL command: durability on, SCRAM local/host init auth,
   one prepared slot, 16 connections, pg_stat_statements and reviewed parameter/error
   logging controls, `max_wal_size=64MB`, `min_wal_size=32MB`. The verifier/auditor
   sessions use read-only startup options; the server is not globally read-only.
   WAL sizing is not a hard quota. Preserve all bounded outputs privately.
7. Capture the returned full container ID, exact creation/start evidence, volume,
   complete configuration fingerprint and native PostgreSQL system identity.
   Independently attribute all log and writable paths. Transition to initializing
   only after the acknowledged receipt and matching resource attestation. Maintain
   monitoring throughout initialization inside the original creation window;
   incomplete or late creation/health/measurement is STOP, never extra time.
8. Independently attest no extra resources, peers or volume attachments, exact
   Docker image and PG16.11 binary identity, native/SQL system-ID continuity,
   complete command/environment and unrelocated PGDATA/WAL. Seal the creation
   receipt against the marker and accepted baseline. Never rewrite it after restart.
9. Under a separate authorization and monitored window, invoke the existing
   independent five-SELECT/22-setting read-only preflight, wrong-password rejection,
   SCRAM/reject HBA, pristine global census, durability and resource checks.
   The SQL system-ID check occurs here, after the native creation attestation.
   Preflight remains insufficient to authorize proof work.
10. Require fresh independent preflight within 60 s, exact source pins, a one-shot
    execution grant, complete binding and admission for any separately authorized
    PD1-08 window. Retain original proof/SQL/case/containment limits. The full
    preparation time must fit those gates; no stale receipt is refreshed by copying.
11. Retain explicit attended handoff evidence whenever resources remain running.
    Recovery, any lifecycle start, fixture removal and resource destruction each
    need separate authorization and fresh evidence. No prune, forced drop, wildcard
    removal, automatic rollback or destructive failure cleanup is installed.

This is the reviewable procedure, **not an executable provisioning adapter**.
No exception approval, creation marker, accepted baseline or runtime receipt was
created in this task.

## Remaining feasibility gates and decision

The timer arithmetic permits a nominal 900 ms completion gap (500 ms read plus
400 ms wait), leaving under 100 ms for scheduling/validation. Mock timers prove
refusal at the bounds, not host feasibility. The Windows probe starts PowerShell,
uses Storage cmdlets and compiles a small read-only Win32 interop type. Startup,
compilation and filesystem traversal may exceed 500 ms; compilation can involve
compiler children. The current owned-handle native abort alone does not prove
compiler-tree or remote Linux read containment. A reviewed provider must resolve
those ownership/cancellation facts inside the existing limits. No deadline was
extended, no helper was launched and no latency was measured here.

The current driver may not expose a safely attributable writable-layer path.
The Linux mount namespace and authoritative Docker-root/VHDX mapping remain
unverified. Creation timestamp precision, protected inventory/attachment checks
within the sample budget, initialization under the 35 s creation contract and
the end-to-end 60 s preflight freshness window also remain unmeasured.

**GO for review of this bounded offline preparation; NO-GO for provisioning or
technical acceptance of the exception as operationally ready.** Complete and
review the concrete read-only provider/capability integration before requesting
exception approval or restoring a SQL-capable operator entry. If the one-second
contract cannot fit, report that conflict and seek an explicit different storage
decision; never widen proof timing or silently weaken monitoring.

D1 operational clearance, full D5 feasibility and production B2C-B remain NO-GO.

## Offline validation and change reporting

The selected set contains the five historical offline files plus
`metadataPortableD1Attempt2Safety.unit.test.ts`. Real native/process and PostgreSQL
boundaries are forbidden or explicitly mocked in these tests. They cover partial
commands, absent guest/host identity/capacity, inode exhaustion, bounds, overlap,
sample gaps, thresholds, baseline/receipt mismatch, lifecycle/resource refusals,
retained prepared state, cleanup gates and handoff failure. No default suite,
Prisma hook, build, live group or lifecycle experiment is authorized here.

Final selected validation: **590/590 PASS**, one worker and no file parallelism:

| File under `packages/db/test/`                  | Passed |
| ----------------------------------------------- | -----: |
| `metadataPortableD1Attempt2.unit.test.ts`       |    201 |
| `metadataPortableD1Attempt2Safety.unit.test.ts` |     99 |
| `metadataPortableD1.prepared.unit.test.ts`      |    146 |
| `metadataPortableD1.unit.test.ts`               |    107 |
| `dockerTestSupport.unit.test.ts`                |     26 |
| `postgresHarness.unit.test.ts`                  |     11 |

```powershell
pnpm.cmd --filter @market-pigeon/db exec vitest run --config vitest.config.ts --configLoader runner --maxWorkers=1 --no-file-parallelism test/metadataPortableD1Attempt2Safety.unit.test.ts test/metadataPortableD1Attempt2.unit.test.ts test/metadataPortableD1.prepared.unit.test.ts test/metadataPortableD1.unit.test.ts test/postgresHarness.unit.test.ts test/dockerTestSupport.unit.test.ts
```

Direct `tsc --noEmit -p tsconfig.test.json`, scoped ESLint (zero warnings),
changed-file Prettier, `node --check`, PowerShell parser-only validation and
`git diff --check` pass. All **15 historical evidence-hash references match**.
Production code, schema/migrations, accepted ADRs, historical evidence, accepted
baselines, tasks and repository instructions remain unchanged. No package build
or lifecycle hook was run.

The initial new-test run found one overly broad handoff expectation and read-only
fixture typing errors. Handoff is now bound to the preselected operator, and the
offline fixture typing was corrected. This did not change a proof obligation,
historical result or timeout. These tests establish mocked refusal/wiring and
timer behavior only; they are not filesystem, SQL, restart or performance evidence.

Documentation change report:

| Exact path                                                        | Change   | What and why                                                                                                                                                                                                   |
| ----------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-D-ATTEMPT-2-OFFLINE-SAFETY-CLOSURE.md` | Added    | Records implemented measurement/monitor/receipt contracts, the complete plan-only procedure, validation, STOP behavior and unresolved provider/deadline gates without granting operational approval.           |
| `docs/operations/MP-007-D1-D-ATTEMPT-2-PERSISTENT-PREPARATION.md` | Modified | Adds a dated current-status link so the historical operator table and original exception proposal cannot be mistaken for currently runnable entry points. Historical evidence and dated results remain intact. |
