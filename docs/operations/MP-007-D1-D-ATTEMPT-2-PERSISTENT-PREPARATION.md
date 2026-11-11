# MP-007 D1-D — Attempt two persistent storage preparation

Current status, 2026-11-11: the [offline safety closure](MP-007-D1-D-ATTEMPT-2-OFFLINE-SAFETY-CLOSURE.md)
adds complete proposed capacity/monitoring contracts and receipt binding. The
SQL-capable attempt-two operator entries are now disabled pending a reviewed
read-only storage provider and demonstrated sampling feasibility. The table and
original approval proposal below describe the historical preparation. No storage
exception, provisioning, proof, recovery or cleanup is approved by this update.

Prepared: 2026-11-01; offline validation completed: 2026-11-02, Europe/Warsaw.
**Offline preparation only.** No new target,
volume, SQL connection, prepared experiment or recovery has been executed.
Provisioning and PD1-08 execution remain **NO-GO**. The original D1-D execution
remains INCONCLUSIVE and its exact container/system identifier remain retired.
No historical wrapper, evidence file or accepted baseline is changed.

## Storage decision and outstanding capacity approval

The proposed operational deviation is a dedicated persistent named volume for
the prepared group only. Existing default tmpfs validation, safe/process groups,
production code, migrations and accepted ADRs remain unchanged. The independent
checkpoint described below strengthens the prepared experiment for either Docker
storage profile; it does not relax attribution, denial, recovery or cleanup.

A bounded read-only capability query at `2026-11-01T07:24:41.701Z` observed:

| Field                         | Observation                                    |
| ----------------------------- | ---------------------------------------------- |
| Endpoint                      | `npipe:////./pipe/dockerDesktopLinuxEngine`    |
| Daemon                        | `26787845-28d5-4818-bce1-63754faad996`         |
| Engine                        | 29.1.3, Docker Desktop (containerized), x86_64 |
| Storage driver                | overlayfs, `io.containerd.snapshotter.v1`      |
| Installed volume drivers      | local only                                     |
| Mutations / Docker exec / SQL | 0 / 0 / 0                                      |

**No enforceable per-volume 256 MiB persistent quota is established in this
reviewed environment.** This observation does not prove that no administrator
could construct a quota-backed filesystem. It establishes that such a provider,
its ownership and its enforcement evidence are unavailable for this preparation.
Docker's local volume options are mount options; its documented `size=` example
uses tmpfs, which would defeat persistence. Swarm cluster-volume flags are not an
ordinary local-volume quota. Desktop's VM disk limit is shared across protected
resources and must not be changed for this experiment.

Sources: [Docker volume creation](https://docs.docker.com/reference/cli/docker/volume/create/),
[volume lifecycle and mount options](https://docs.docker.com/engine/storage/volumes/),
[Desktop resource settings](https://docs.docker.com/desktop/settings-and-maintenance/settings/).

The implemented alternative is **explicitly approved finite-work monitoring**,
not a hard quota. It is disabled until a separate operator decision approves its
residual risk. The approval must be a private, byte-hashed, nonce/volume/daemon-
bound record, expiring within one hour, with exactly these fields:

```text
phrase = ACCEPT_D1D_ATTEMPT2_NO_HARD_VOLUME_QUOTA
nonce = fresh 32 lowercase hexadecimal characters
attempt = "2"
daemonId = independently reviewed daemon identity
volumeName = mp-d1d-a2-<nonce>
thresholdBytes = 268435456
minimumFreeBytes = 2147483648
fixtureSql = 256
caseMs = 10000
expiresAt = explicit UTC timestamp
```

No approval record or authorization grant is created by this preparation.
Missing, expired, foreign or malformed approval fails before target SQL.
Current allocated PGDATA and available backing-filesystem space are measured
with fixed bounded `du`/`df` commands during target verification. Allocated data
must be below 256 MiB and available space at least 2 GiB. These are admission
thresholds, not a continuously enforced ceiling: allocation can overshoot between
samples, and other Desktop workloads share the backing disk. The finite reviewed
fixture, bounded rows/statements, ten-second case and no scheduler bound the
workload; they do not establish a maximum physical disk allocation. No PostgreSQL
setting, including `max_wal_size`, is represented as a hard storage limit.

If that exception is rejected, persistent provisioning stays NO-GO until a
separately reviewed hard-cap storage provider is available. There is no automatic
fallback to tmpfs, host bind mounts, privileged disk provisioning or another driver.
No such provider or dormant quota implementation is added here.

## Persistent identity and retention contract

The optional Docker-manifest `storage` descriptor explicitly selects
`prepared-persistent-v1`, attempt `2`. Other groups reject it before I/O.
It binds daemon, volume name/creation/fingerprint, complete container configuration
fingerprint, container creation/start,
PostgreSQL system identifier, private creation receipt and capacity approval hashes.

The new container and volume require matching fresh nonce, purpose
`mp007-d1d-prepared` and attempt labels. The local volume must have no driver
options, have been absent from the accepted before-inventory, and be referenced
by exactly the owned container across a complete bounded all-container census,
including stopped containers. Its only mount is read/write at
`/var/lib/postgresql/data`, using `volume-nocopy`. Anonymous volumes, host binds,
tmpfs masquerading as a volume, extra mounts, PGDATA relocation and external WAL
are rejected. PGDATA must be owned by postgres with mode 0700; PGDATA and pg_wal
must not be symbolic links. Windows private manifests, approvals, receipts and
directories require restricted ACLs and non-reparse ancestry.

The immutable creation receipt binds the exact returned container ID, volume,
timestamps, original system identifier, before-resource lists and accepted baseline
hash, with exactly one volume and one container creation dispatch. Fresh creation
still requires exclusive operator control: Docker volume create can reuse an
existing same-name volume, so name absence and the dispatch/receipt boundary must
be independently checked. A receipt is not authority to adopt an existing resource.

Image remains:
`postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d`.
Actual image identity and PostgreSQL 16.11 binary/system identifier are checked.
Independent preflight retains the five SELECTs, 22 settings, SCRAM/reject HBA,
wrong-password rejection, pristine global census and no peers. Memory 512 MiB,
equal memory-plus-swap, one CPU, 64 PIDs, sixteen PostgreSQL connections, one
prepared slot, durability and bounded local logging are unchanged. The outer
operator must verify the complete reviewed server command and environment against
its creation receipt; no generic new provisioning executor is installed here.

Restart policy is `no`. Normal execution rejects any start/restart drift. A
lifecycle interruption consumes the experiment and preserves the volume. A new
manifest must never be substituted to make a new cluster appear to be the old one.
Docker/VM disk loss remains possible; a named volume is not an independently
verified backup or proof of post-restart continuity.

## Attempt-two operator entry points

`tools/mp007-d1d-attempt2/operator.mjs` is new. Importing any new module performs
no I/O. Invoke using the repository's tsx runner, only under a later authorization.
The following are argument contracts, not commands executed by this preparation:

| Action    | Arguments after action                                                                   | Effect after separately authorized invocation                                    |
| --------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| recipe    | nonce                                                                                    | Returns a plan-only pinned volume/mount recipe; runtimeReady=false               |
| inventory | private candidate filename                                                               | Two bounded read-only captures; writes a new private CANDIDATE_NOT_ACCEPTED file |
| preflight | accepted baseline, its SHA-256, manifest, grant, marker, result                          | Exact resource comparison and one independent read-only verifier                 |
| execute   | accepted baseline, its SHA-256, manifest, grant, marker, result                          | One bounded prepared launcher after fresh preflight and source-pin checks        |
| audit     | accepted baseline, its SHA-256, manifest, grant, marker, result                          | Read-only post-run audit; grant may bind an expected retained prepared tuple     |
| recover   | original manifest, new recovery review, review SHA-256, source-pins file, marker, result | One exact-owned rollback and independent validation; no restart or cleanup       |

Baseline acceptance is deliberately external to the capture command. It requires
explicit review of the candidate's complete resources and drift, a new private
record with status `EXPLICITLY_ACCEPTED_ATTEMPT2`, and its independently supplied
byte hash. Preserve the old accepted baseline unchanged. The new comparator is a
separate canonical serialization contract; its digest never substitutes for the
historical PowerShell digest.

After creation, comparison permits only the exact owned container/volume and
authenticated bridge endpoint plus its +1/-1 IP allocation. Every other resource,
network field and relevant lifecycle field remains protected. It rejects daemon
drift, changed historical resources, extra resources, ambiguous attachments and
incorrect IP allocation. Input snapshots are copied before normalization.

Private candidate inventories contain raw inspect data and therefore credentials;
they must never be committed or printed. Only sanitized counts/digests are emitted.
Every native read has an active deadline and combined stdout/stderr byte cap;
stderr is not exported. Inventory has at most seven calls, 512 KiB per response,
2 MiB aggregate and a 35-second dispatch/completion window. Individual native
reads are capped at five seconds or the remaining window, whichever is earlier.
There are no retries.

The execution grant embeds its independently reviewed source pins and prior
preflight receipt. Its freshness timestamp is captured at verifier completion,
before subsequent Docker/source rechecks, rather than at delayed file creation.
Preflight must still be within sixty seconds immediately before
the durable create-new execution marker. Sources, private manifest, target and
protected inventory are checked before and after. The wrapper uses the existing
owned-process boundary, with at most 120-second work, 500 ms grace and 2-second
force bounds. The complete execution has a 240-second deadline; work admission
reserves time for owned-tree containment and post-run verification. Native calls
use the earlier of their own deadline and the remaining stage/run deadline;
only its owned process tree may be contained. That containment permission must be
explicit in later execution authorization. No PostgreSQL backend termination or
Docker lifecycle action is included. Captured output is capped at 128 KiB (stricter
than the existing harness cap), leaving room for the bounded result envelope.
Overflow, unclean process ownership, unknown outcome or incomplete audit preserves
the target and volume and cannot produce PASS. Resource samples are point samples;
host Node is outside the Docker cgroup and no peak/exclusive CPU claim follows.

## Independent resolution checkpoint and proof preservation

The external auditor no longer guesses `-1/xid`. In a materialized snapshot it
selects the complete exact tuple, requires one granted detached xid ExclusiveLock,
derives that holder and correlates its control-relation RowExclusiveLock in the
fixture database. Live `6/2` and startup-style `-1/775` representations are both
accepted only through this evidence. This forensic audit cannot reconstruct a
past waiter or retroactively prove takeover denial.

PD1-08 retains every existing live waiter/query/role/database, conflicting xid
ShareLock, blocker `[0]`, originating-backend absence, 400 ms attribution barrier,
500 ms timeout ordering, conclusive server rejection and exact six-command denial
trace. It still requires no replacement capability and unchanged durable state.

Two new sanitized frames preserve the pre-PREPARE control hash and the exact tuple
plus originating PID after PREPARE acknowledgment. They contain no private
authority or credential. After acknowledged exact-owned rollback, the new checkpoint
opens a fresh read-only backend, separate from worker, resolver and observer. One
counted SELECT checks server/database/role/primary/durability/owner, the complete
global prepared count, detached or exact-xid lock absence, zero probes and complete
control/checkpoint equality. It closes before fresh guarded recovery begins.

The new audit uses the existing eight-concurrent-connection and ten-second case
limits, without a new timeout grant. One connection attempt and one observer SQL
are added. The successful harness bound becomes at most **169** dispatches
(38 invocation, 39 install, at most 83 observer, 9 cleanup), below 192 non-cleanup
and 64 reserved cleanup within 256. Five preflight and two pristine post-run audit
SELECTs bring the ordinary successful operator-inclusive bound to **176**.
All internal SQL statistics, utility-command traces, authentication attempts and
native resource observations remain separately attributed. No full ACQUIRE count
or physical resource maximum is inferred.

Cleanup remains latched closed after PREPARE until the independent checkpoint and
all fresh guarded recovery assertions pass. Unknown PREPARE/rollback, incomplete
audit or a later proof failure cannot drop the fixture. On the successful path,
the existing bounded fixture cleanup remains inside the separately authorized
prepared invocation; it still requires no clients/prepared work and final absence.

## Recovery and separate cleanup

The recovery helper never starts a stopped container. A lifecycle start, including
WAL replay, needs separate authorization before the helper can run. Its new private
review must bind the original manifest hash, unchanged storage/system identity,
explicit current start/restart observation, complete newly reviewed inventory hash,
new capacity exception approval, exact prepared tuple, original baseline hash and
the byte hash/path of the acknowledged PREPARE execution receipt. The helper checks
that receipt actually contains exactly one matching tuple and baseline frame.
The original manifest, receipt and baseline are not rewritten.

After fresh Docker attestation, the SQL phase is at most 20 dispatches, three
sequential connections and thirty seconds, each connect/query/close capped at
500 ms or remaining phase time. The successful path uses **9 SQL dispatches**:
four initial read-only checks, identity/census/one rollback, then fresh identity
and independent post-resolution snapshot. It requires exact database/role census,
no peers, same system ID, complete tuple and holder, baseline equality and one
acknowledged autocommit rollback. Full post-resolution absence/effect/checkpoint
verification follows on a separate read-only connection. No retry, fresh proof
admission, fixture drop or container cleanup is available in that helper. Recovery
PASS is not PD1-08 PASS. The tuple check and GID-only rollback are not atomic;
exclusive operator control remains mandatory.

Fixture removal after a failed experiment/recovery is a distinct authorization.
Require acknowledged recovery, fresh independent absence/effect/checkpoint checks,
exact database and three role identities, no peers and unchanged storage identity.
Use individual exact DROP statements without FORCE/CASCADE, and an independent
final census. This manual phase is a reviewed plan, not an automatic failure path.
`resourceCleanupCommands` supplies only an exact-resource plan after all five
explicit prerequisites; it does not dispatch it. Before any later dispatch,
independently attest the full container ID, nonce, volume fingerprint and exclusive
attachment again, obtain a resource-cleanup grant, write fresh one-shot markers,
stop/remove only that ID, then remove only that exact volume and verify absence.
Never use prune, wildcard removal, `rm --volumes`, Compose or an existing volume.
Deletion is not a claim of secure erasure of Docker Desktop's backing disk.

## Offline validation and remaining gates

Validation uses only the explicitly selected offline files, with one worker and
no file parallelism. Their real SQL/process boundaries are forbidden or explicitly
stubbed. TypeScript uses direct `tsc --noEmit -p tsconfig.test.json`; no Prisma hook
is run. Scoped ESLint, Prettier and diff checks are required. No default suite,
runtime group, build, fixture installation, lifecycle experiment or database command
is part of this preparation.

The final selected offline set contains 392 tests:

| File under `packages/db/test/`             | Passed |
| ------------------------------------------ | -----: |
| `metadataPortableD1Attempt2.unit.test.ts`  |    102 |
| `metadataPortableD1.prepared.unit.test.ts` |    146 |
| `metadataPortableD1.unit.test.ts`          |    107 |
| `dockerTestSupport.unit.test.ts`           |     26 |
| `postgresHarness.unit.test.ts`             |     11 |

Exact selected command:

```powershell
pnpm.cmd --filter @market-pigeon/db exec vitest run --config vitest.config.ts --configLoader runner --maxWorkers=1 --no-file-parallelism test/metadataPortableD1Attempt2.unit.test.ts test/metadataPortableD1.prepared.unit.test.ts test/metadataPortableD1.unit.test.ts test/postgresHarness.unit.test.ts test/dockerTestSupport.unit.test.ts
```

Strict test TypeScript, scoped ESLint, changed-file Prettier, JavaScript entry-point
syntax and `git diff --check` are the other selected checks. Fifteen historical
hash references (ten retirement-source references and five D1-B/C references)
match. These are mocked-response, SQL-wiring and operator-refusal results, not
runtime or restart evidence. An initial new verifier mock omitted PostgreSQL's
severity field; the mock was corrected without changing the verifier.

Exact delivery scope (all uncommitted):

| Path                                                              | Change   | Purpose                                                                                                       |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| `packages/db/test/metadataPortableD1Support.ts`                   | Modified | Explicit prepared storage admission, independent checkpoint and cleanup latches                               |
| `packages/db/test/metadataPortableD1PreparedVerifier.ts`          | Modified | Retain preflight checks for the explicit persistent profile and pinned system ID                              |
| `packages/db/test/metadataPortableD1.prepared.d1.ts`              | Modified | Export acknowledged tuple/baseline provenance; require independent audit and complete recovery before cleanup |
| `packages/db/test/metadataPortableD1Persistent.ts`                | Added    | Strict storage/creation/capacity-exception contract and live attestation boundary                             |
| `packages/db/test/metadataPortableD1Native.ts`                    | Added    | Active native-call deadlines and combined output bounds                                                       |
| `packages/db/test/metadataPortableD1ResolutionAudit.ts`           | Added    | Secret-free before/after state and lock verification                                                          |
| `packages/db/test/metadataPortableD1Attempt2Operator.ts`          | Added    | Private inventory, exact comparison, action markers and cleanup/provisioning plans                            |
| `packages/db/test/metadataPortableD1Attempt2Audit.ts`             | Added    | Independent external exact-xid-holder audit                                                                   |
| `packages/db/test/metadataPortableD1Attempt2Execution.ts`         | Added    | Fresh-preflight/source-pinned one-shot owned launcher and post-run verification                               |
| `packages/db/test/metadataPortableD1Attempt2Recovery.ts`          | Added    | Separately authorized exact-owned rollback with independent verification                                      |
| `packages/db/test/metadataPortableD1Attempt2.unit.test.ts`        | Added    | Offline positive/refusal/ambiguity/compatibility regressions                                                  |
| `tools/mp007-d1d-attempt2/operator.mjs`                           | Added    | Explicit attempt-two operator entry point; no automatic provisioning or resource cleanup                      |
| `docs/operations/MP-007-D1-D-ATTEMPT-2-PERSISTENT-PREPARATION.md` | Added    | Reviewable storage decision, limits, operator boundaries, evidence and remaining gates                        |

Remaining gates: review this preparation; approve a concrete storage-capacity
exception or establish a hard-cap provider; independently accept a fresh inventory;
separately authorize one volume/container creation and verify its receipts and
actual storage; independently preflight; then separately authorize one PD1-08
invocation and owned launcher containment. Timeout feasibility, persistent I/O,
startup recovery, PostgreSQL query execution and cleanup remain runtime-unproved.
D1 operational clearance, full D5 feasibility and production B2C-B remain NO-GO.

Documentation change report: **added**
`docs/operations/MP-007-D1-D-ATTEMPT-2-PERSISTENT-PREPARATION.md` to record the
capacity limitation and explicit exception proposal, prepared-only contract,
operator/audit/recovery boundaries, accounting and remaining approvals. No existing
Markdown, task, Skill, repository instruction, accepted ADR or historical evidence
was edited.

## PR #44 P2 correction and ancestry verification — 2026-11-02

The shared resolution snapshot originally imposed Docker's exact PostgreSQL 16.11
and PGDATA path on every target. Native target verification and fixture installation
already support PostgreSQL 16.x and a manifest-owned data directory, checked by
realpath. The fixture now captures the verified server directory after that check
and carries its target-specific version policy into the independent audit. Native
and existing tmpfs Docker retain the integer 16.x policy; persistent Docker remains
pinned to numeric version 160011 and `/var/lib/postgresql/data`. The persistent
storage attestation, immutable image, ownership and capacity requirements are
unchanged. The separately authorized persistent recovery path supplies the same
strict policy to both retained and post-resolution snapshots.

Missing expected identity or unsupported policy fails closed. A fixture without
verified SQL identity cannot open the audit connection or clear its cleanup latch.
All existing database, role, system, owner, recovery, read-only, durability, prepared
work, locks, probe and checkpoint checks remain mandatory. No SQL, connection or
timeout limits were increased. The offline fixture also uses the host's local
Docker transport so that Linux CI does not receive a Windows named pipe.

Selected offline validation now passes **484/484** tests: attempt-two 194, prepared
146, portable D1 107, Docker support 26 and PostgreSQL harness 11. The additional
92 cases cover native and both Docker profiles, valid 16.x patches, malformed or
unsupported versions, changed or missing identity/configuration/effects, native
server path spelling, persistent patch pinning and refusal before I/O when verified
identity is absent. These are stubbed offline results, not native PostgreSQL or
Docker execution evidence. Strict test TypeScript and scoped lint passed. Formatting
and diff checks are included in the final review checks.

Fresh remote metadata and fetched refs agree on:

| Ref or relationship                             | Exact commit                               |
| ----------------------------------------------- | ------------------------------------------ |
| `origin/main`, PR #43 squash merge              | `428589e7ec129ca0a894f7327436524836263ddc` |
| PR #44 published head                           | `d1de540901761803203666d8a1a50f464031756a` |
| Published head's parent, pre-squash PR #43 head | `68062731938edd99eb7c2773cfc8b736e4199713` |
| Published PR #44 merge base                     | `892308907839c1264a860be86cfe0ff24dadf792` |

The pre-squash PR #43 head and its squash merge have the identical tree
`0935ad40f869e5d1f9cb7705bad355246dd8ab01`. PR #44 inherited the former without
incorporating the squash merge as an ancestor. Thus GitHub's three-dot comparison
repeats the historical PR #43 changes: **68 files, 18,597 additions, 31 deletions**.
Direct `origin/main`-to-published-head comparison contains only the intended
**13 files, 3,573 additions, 18 deletions**. The extra 55 paths are already present
on main, including historical D1-D documents, consumed scripts, evidence and the
prepared unit-test repair. They must not be deleted or regenerated to shrink the PR.

The minimum correction is a normal merge of the fetched `origin/main` into the
existing PR branch. `git merge --no-commit --no-ff origin/main` was prepared locally,
without a commit or push. It resolved automatically, left the index tree identical
to the published head and preserved the four modified TypeScript files byte-for-byte.
`MERGE_HEAD` records the exact main commit above; the working changes remain
uncommitted. Completing that merge in a later authorized commit supplies the missing
ancestry. A subsequent normal push can update PR #44 without a force-push, rebase,
reset, historical evidence edit or replacement PR. Until a commit exists, GitHub's
published comparison necessarily remains unchanged.

PR #44 remains **NO-GO for merge as published** pending inclusion of these fixes
and the ancestry correction, fresh hosted CI and review. Local preparation is ready
for that review. No provisioning, PostgreSQL connection, PD1-08, rollback, cleanup,
staging or production operation was performed. Capacity approval and all runtime
gates remain separate and unresolved; D1 operational clearance, full D5 feasibility
and production B2C-B remain NO-GO.

Documentation change report: **modified**
`docs/operations/MP-007-D1-D-ATTEMPT-2-PERSISTENT-PREPARATION.md`, appending this
review correction, updated offline results and exact ancestry diagnosis so reviewers
can assess the compatibility fix and safe branch correction. Historical evidence,
accepted baselines, ADRs, tasks and repository instructions remain unchanged.
