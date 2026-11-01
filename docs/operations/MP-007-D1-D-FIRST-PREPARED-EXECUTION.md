# MP-007 D1-D — Single prepared proof execution

Date: 2026-10-31, Europe/Warsaw. **PD1-08: INCONCLUSIVE. Vitest: one test failed.**
The sole authorized prepared-group invocation is consumed. One prepared
transaction and its owned fixture remain in the exact running disposable target.
Do not retry, resolve prepared work, drop the fixture, stop/restart PostgreSQL or
stop/remove the container under this execution authorization. D1 operational
clearance, complete D5 feasibility and production B2C-B remain **NO-GO**.

## Target, repository and fresh gates

An authorized `git fetch origin main` completed. HEAD, `origin/main` and
`FETCH_HEAD` all matched PR #42's merge
`892308907839c1264a860be86cfe0ff24dadf792`. The tracked working tree and reviewed
harness files matched that commit. The previously reviewed uncommitted changes
remained limited to D1-D operator inventory/preflight scripts, their offline tests
and sanitized evidence, and the provisioning preparation document. Production
code, schema, migrations, accepted ADRs and the D1 harness were unchanged.

| Target field                   | Verified value                                                                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full container ID              | `eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`                                                                                                                |
| Name                           | `mp-b2ba-2dfeca7d1fec41d28e210f9c013ead09`                                                                                                                                        |
| Ownership nonce / purpose      | `2dfeca7d1fec41d28e210f9c013ead09` / `mp007-d1d-prepared`                                                                                                                         |
| Docker endpoint / daemon       | `npipe:////./pipe/dockerDesktopLinuxEngine` / `26787845-28d5-4818-bce1-63754faad996`                                                                                              |
| PostgreSQL endpoint            | `127.0.0.1:53780`                                                                                                                                                                 |
| PostgreSQL / system identifier | 16.11 / `7702549985269162023`, independently matched by Docker and SQL.                                                                                                           |
| Image                          | `postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d`, exact configured reference and actual image ID.                                            |
| Manifest                       | Original private 354-byte manifest; SHA-256 `1A1B278032B4FEFA161378872E04554EA1879DD168126D8012F3B81E590D8A07`; restricted ACLs, CID/creation receipt and path ancestry verified. |

The original host configuration, entrypoint/arguments, environment, mounts,
network/ports, local logging and limits passed independent outer checks. Limits
remain 512 MiB memory with equal memory-plus-swap, one CPU, 64 PIDs, 256 MiB tmpfs,
16 connections and one prepared slot. Logging remains local, `1m`, one file,
`compress=false`. The accepted normalized inventory hash
`c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738`
matched repeated captures before the run and the final capture afterward. All
nine historical containers, ten volumes and six networks remained protected;
only the exact owned endpoint/allocation is normalized by the corrected helper.
The helper and previous 64/91/88 validation inputs were unchanged; those offline
suites were not rerun for this execution-only task.

The newly authorized independent preflight ran once and **passed**: exactly five
SELECTs, 22 settings, SCRAM/reject HBA, wrong-password rejection `28P01`, no other
client backends, no unexpected databases/roles and an empty cluster-wide prepared
census. Durability and statistics settings were verified. The fresh preflight
receipt is inside the new execution record, separate from the earlier successful
preflight artifact, which remains byte-for-byte unchanged.

## Exactly one reviewed execution

The new operator wrapper copied the reviewed environment allowlist into
`Invoke-D1Clean`, removed ambient database/PG/Node configuration, bound the exact
private manifest and pinned reviewed files. It invoked this command once:

```powershell
Invoke-D1Clean {
    & pnpm.cmd --filter @market-pigeon/db test:portable-d1 `
        --group prepared `
        --target-file $targetFile `
        --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION `
        --resolve-owned-prepared yes
}
```

`$targetFile` was the verified private manifest for the full ID above. The launcher
and Vitest configuration select only `metadataPortableD1.prepared.d1.ts`, one
test, one worker, no file parallelism, `retry=0`, `bail=1`. A durable create-new
marker was written before dispatch. Existing marker or result files prevent
another invocation. The original provisioning and preflight wrappers were not
rerun or modified. No safe/process group or fault experiment was selected.

## Proof outcome and exact retained tuple

The test reached an acknowledged single PREPARE, closed its originating worker,
passed the original-backend-gone barrier and revalidated the exact prepared
identity after detachment. It then exhausted twenty acknowledged lock-attribution
observations without establishing the full predicate. The test failed with
`D1_BARRIER_PREPARED_TAKEOVER_ATTRIBUTED`. The afterEach cleanup reported
`D1_CLEANUP_UNCERTAIN` and refused destructive cleanup.

The independent post-run read-only audit captured this complete cluster-wide
single prepared tuple:

| Tuple field             | Observed value                           |
| ----------------------- | ---------------------------------------- |
| GID                     | `mp_d1_62d56f9712af4cf88808b9dcc33c2aad` |
| Owner                   | `mp_d1_worker_2fe6f44cff6f`              |
| Database                | `mp_d1_e974d21e67a64086a7ee959402a29ae6` |
| Catalog transaction ID  | `775`                                    |
| Prepared timestamp, UTC | `2026-10-31T08:37:02.005865Z`            |

The harness validated the full worker xid and its low-32-bit catalog match
internally; the full xid and originating PID values are not separately exported.
The remaining tuple is consistent with the single acknowledged run and its
validated detached census. Any future recovery must freshly match every field;
this record alone never authorizes resolution.

| Required proof component                            | Result                                                                                                                                                                                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exactly one acknowledged PREPARE                    | Verified: one `C.PREPARE`, acknowledged in 2.8111 ms.                                                                                                                                                 |
| Exact prepared identity                             | Internally validated before/during detachment; full retained catalog tuple independently recorded above.                                                                                              |
| Originating worker/backend gone                     | Verified by the completed barrier before the detached census and attribution observations.                                                                                                            |
| Blocker PID 0 and complete control-lock attribution | **Not established.** The full predicate did not release the barrier.                                                                                                                                  |
| No successful takeover                              | No successful takeover or authority issuance is evidenced; the replacement has only six admission-prefix dispatches and no rotate/commit. This does not establish the required complete denial proof. |
| Conclusive server rejection                         | **Not established.** Replacement `S.read` is `unknown`, with zero retained server rejections. It was closed after barrier failure; no `55P03`/`57014` acknowledgment was retained.                    |
| Exact owned ROLLBACK PREPARED                       | **Not reached. Zero dispatches.**                                                                                                                                                                     |
| Empty post-resolution global census                 | **Not reached.** One prepared transaction remains.                                                                                                                                                    |
| Probe/checkpoint rollback verification              | **Not reached.**                                                                                                                                                                                      |
| Fresh recovery authority and guarded work           | **Not reached.**                                                                                                                                                                                      |
| Bounded accounting                                  | Captured below, including one unresolved replacement dispatch.                                                                                                                                        |
| Independent cleanup/post-run verification           | Complete read-only census confirms retained prepared work, one fixture database, three roles and zero peer clients. Cleanup is not PASS.                                                              |

The post-run lock sample found a granted prepared transaction-ID `ExclusiveLock`
for xid `775`, PID `NULL`, virtual transaction **`6/2`**. The harness's control
relation predicate uses virtual transaction **`-1/775`**. This representation
discrepancy is a candidate for separately authorized read-only reconciliation.
It does not prove which individual attribution predicates failed: their raw
boolean rows were not exported. The audit's query selected the transaction-ID
lock or the assumed `-1/775` virtual transaction, so it is **not** a complete
prepared relation-lock census. Do not claim relation attribution or blocker PID 0
from that post-run sample, and do not change limits or assertions to obtain PASS.

## Accounting and limits

| Work                   | Captured measurements                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original invocation    | 19 delegated/acknowledged SQL, two attempts; zero unresolved. Setup 39.9462 ms; processing 56.9624 ms; ordinary work 48.1386 ms; cleanup 3.1567 ms. These categories are not additive wall-clock intervals. |
| Replacement invocation | Six delegated SQL, five acknowledged, zero rejected, one unresolved `S.read` at 336.1299 ms; one attempt. Setup 354.8385 ms; processing 344.1670 ms; cleanup 0.7642 ms.                                     |
| Fixture installation   | 39 acknowledged SQL.                                                                                                                                                                                        |
| Observer work          | 29 acknowledged SQL, including twenty attribution polls.                                                                                                                                                    |
| Cleanup                | One acknowledged census; zero owned prepared rollback, database-drop or role-drop dispatches.                                                                                                               |
| Harness total          | **94 client SQL dispatches: 93 acknowledged, one unresolved.** This includes 25 invocation charges and 69 fixture/observer/cleanup dispatches.                                                              |
| Separate operator work | Five preflight SELECTs plus three independent post-run audit SELECTs: **102 dispatches including operator queries**. Docker calls and authentication attempts are separate.                                 |
| Fixture connections    | Eight connection attempts, including three expected wrong-password rejections; these are attempts, not peak concurrent connections.                                                                         |
| Timing                 | Test/hooks 1957 ms; Vitest total 4.26 s; complete launcher 12096.6629 ms; preflight 2022.9501 ms.                                                                                                           |
| Evidence               | Sixteen bounded harness evidence events; sanitized launcher capture 14,371 bytes without overflow.                                                                                                          |
| Internal statistics    | After/delta reporting was not reached. No measured nested SQL, WAL or exclusive CPU total is claimed.                                                                                                       |

The run stopped at the existing twenty-observation attribution limit; no bound was
enlarged. Recorded SQL stayed within the 256 fixture envelope, 192 non-cleanup
allowance and 64 cleanup reservation. Both invocations stayed within their
existing reservations. No deadline or resource limit was relaxed.

Docker point samples showed 71.12 MiB before and 88.71 MiB afterward of the 512 MiB
limit, six PIDs at both samples, and CPU samples 9.87% and 6.09%. These are not
peaks or exclusive per-test CPU/WAL measurements. Host Node processes are outside
Docker cgroups. No Docker configuration, resource or lifecycle action occurred.

## Retention, evidence and next gate

The independent post-run auditor performs at most three SELECTs in read-only
mode and contains no resolution or DDL/DML path. It found one prepared transaction,
the database named above and these three fixture roles:

- `mp_d1_owner_2fe6f44cff6f`
- `mp_d1_admission_2fe6f44cff6f`
- `mp_d1_worker_2fe6f44cff6f`

No other client backend remained. The exact target stayed running/healthy with
zero restarts and unchanged Docker fingerprint. All historical resources and
five historical D1-B/C proof artifacts remained unchanged. The accepted baseline,
original private manifest and prior D1-D evidence were preserved. No credential,
private capability or secret manifest contents were exported.

New operator/evidence files under `tools/mp007-d1d/`:

- `execute-prepared-once-2026-10-31.ps1`: one-shot gated command and sanitized capture; execution SHA-256 `7EF4C122810CCE32F3C5F53CD70B95770FDBDAA51F1300F825B716B01D7EA273`.
- `audit-prepared-readonly.mjs`: bounded independent read-only audit; source SHA-256 `5150DFA081110FF5245CE664CDC8405C747256544B63E6D895E280F48F78A459`.
- `pd1-08-preflight-attempt-2026-10-31.json`: durable marker for this execution's newly authorized preflight.
- `pd1-08-attempt-2026-10-31.json`: durable marker consuming the single prepared-group invocation.
- [pd1-08-execution-2026-10-31.json](../../tools/mp007-d1d/pd1-08-execution-2026-10-31.json): immutable original execution/census/trace record, SHA-256 `F8DEEB9A7FA080A09E72E0F4F27B6B2B7F271B31560112823F6D5221DD232E09`.
- [pd1-08-review-2026-10-31.json](../../tools/mp007-d1d/pd1-08-review-2026-10-31.json): derived structured review, exact tuple, reconciled accounting, source hashes and explicit unproved fields.

PowerShell and JavaScript syntax, command-selection scope, formatting, sanitized
evidence and whitespace checks were performed. The reviewed D1 harness and all
production files remained unchanged. No other D1 group or lifecycle test ran.

**Recommendation: NO-GO for another proof run or operational clearance.** The
next useful work is separately authorized read-only lock-attribution reconciliation
and review of an exact-tuple recovery plan. Any recovery needs a fresh owned-target,
system-ID and complete prepared-tuple check plus separate explicit authorization.
No rollback, fixture removal, retry, forced cleanup or container lifecycle action
was performed after the failed run. Retain the container and all evidence.

Remaining gaps include conclusive prepared control-lock attribution, server-side
takeover rejection, acknowledged owned rollback, post-resolution absence and
effect/checkpoint verification, fresh recovery authority, final fixture cleanup,
internal statistics, complete 94/96 ACQUIRE feasibility and COMMIT PREPARED.
D1 operational clearance, complete D5 feasibility and production B2C-B remain
**NO-GO**. Historical safe 43/43 and process 4/4 results are unchanged and do not
substitute for this prepared proof.

Documentation change report: **Added**
`docs/operations/MP-007-D1-D-FIRST-PREPARED-EXECUTION.md` to preserve the single
authorized runtime result, retained tuple, uncertainty, measurements and recovery
gate. **Updated** `docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md` to
replace its current pre-execution GO with the actual INCONCLUSIVE/retention status
and link this separate report. No accepted ADR, task, Skill or repository
instruction changed. All changes remain uncommitted.
