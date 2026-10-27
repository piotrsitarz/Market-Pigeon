# MP-007 D1-B — First disposable PostgreSQL execution preparation

**Current status — 2026-10-27: test-only accounting correction prepared offline;
the first authorized safe-group result remains FAIL: 41 passed, 1 failed,
1 not run out of 43 collected tests.** No suite retry occurred. Section 12 records
the correction, offline validation and remaining uncertainty; section 11 preserves
the original execution and measurement limits. Container/fixture state is known
only from the last recorded audit, with no PostgreSQL or Docker access in this
correction step. Further execution requires review and separate authorization.

Date: 2026-10-26, Europe/Warsaw. The original preparation assessment and first
failed attempt are retained below as history. The current outcome is in section
11; historical gates/outcomes remain scoped to their original steps. Subsequent
user authorization covered infrastructure/read-only verification and then exactly
one safe-group execution. No process/prepared group or further suite execution
is authorized.

No architectural deviation is adopted. B0 and accepted ADR-001–004 remain
controlling; PR #37 remains a proposed logical fencing revision. D1 operational
clearance, D5 complete-protocol feasibility and production B2C-B remain **NO-GO**.
Even a passing safe group would provide only private-fixture evidence.

## 1. Verified repository baseline

`git fetch origin main` succeeded. `origin/main` and `FETCH_HEAD` are
`9d9940c935ede3a2d2b7d0ef16d9e87f0830f5d1`, the merge of
[PR #38](https://github.com/piotrsitarz/Market-Pigeon/pull/38).
The GitHub connector independently confirmed `merged: true`, merge SHA and
2026-10-26 18:25:25 Europe/Warsaw merge time. The checkout remains
`test/mp-007-portable-d1a-harness` at
`43a99dca838ed4fa84d8b6d52cc6bd74c28f8c97`; its tracked file contents equal
fetched main. The checkout was initially clean. No branch switch/reset was needed.
Per-command Git safe-directory configuration was used; global configuration was
not changed. Fetch and read-only Docker access succeeded with sandbox escalation.

Reviewed PRODUCT, ROADMAP, tasks/MP-007, tasks/NEXT, B0, ADR-001–004, persistence
design/closure/feasibility, the portable design from
[PR #37](https://github.com/piotrsitarz/Market-Pigeon/pull/37), and the D1-A
launcher, support, three group files, unit contracts, Docker boundary, old launcher
and Vitest discovery contracts. The prepared census correction from `43a99dc` is
present. Historical observations, complete three-participant scope, authority
separation and unchanged resource ceilings remain required.

## 2. Docker availability and requirements

Observed Docker Desktop 4.55.0, client/engine 29.1.3, API 1.52, Linux/amd64 engine,
12 CPUs and 16,657,121,280 bytes configured engine memory. This is engine capacity,
not a measurement of currently free memory. Node `v24.15.0`, pnpm `11.27.0` and
installed workspace dependencies are available.

Verified local endpoint:

```text
npipe:////./pipe/dockerDesktopLinuxEngine
```

The exact harness-pinned image is already cached and is Linux/amd64:

```text
postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d
```

Its inspected image ID is the same SHA-256; entrypoint is
`["docker-entrypoint.sh"]` and command `["postgres"]`. Running server minor version
is still unverified; the harness requires `160000 <= server_version_num < 170000`.
No image pull or image execution was performed.

Existing container `market_pigeon-postgres-1`, ID
`140c34ce792149c6fc7f3dab1ebf915a3663fa8a0f804232dae1ac62f72ab1be`, publishes
127.0.0.1:5432 and uses a persistent named volume. **Do not reuse, connect to, stop
or remove it.** It is not a D1 target. Do not use root Compose, `db:up`,
`test:postgres`, Prisma commands, or the ordinary `runPostgres.ts` launcher.

Docker access is denied in the restricted execution identity and works through
the inspected operator/escalated context. Future preflight and proof must use a
context with the same local-pipe access. Never substitute a remote endpoint.

## 3. Corrected provisioning recipe — recorded; do not rerun this completed step

The single authorized replacement is now provisioned. This block records its
recipe; another provisioning operation needs separate authorization. Use one
operator PowerShell session at this repository root. The following helper supplies an allowlisted process environment
and restores the caller environment afterward. It does not read or edit `.env`.
No inherited `PG*`, database/RPC URL, `NODE_OPTIONS`, `NODE_PATH`, CI or previous
`MP_D1_*` setting reaches the commands. Only provisioning gets the new bootstrap
password. The new credentials never appear literally in command arguments.

```powershell
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\Users\Administrator\Desktop\playground\Market_Pigeon'

function Invoke-D1Clean {
    param([scriptblock]$Command, [string]$BootstrapPassword)
    $before = [Environment]::GetEnvironmentVariables('Process')
    $keep = @('PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec',
        'PATHEXT', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP',
        'XDG_RUNTIME_DIR', 'DOCKER_CONFIG')
    try {
        foreach ($name in @($before.Keys)) {
            if ($name -notin $keep) {
                [Environment]::SetEnvironmentVariable($name, $null, 'Process')
            }
        }
        if ($BootstrapPassword) {
            [Environment]::SetEnvironmentVariable('POSTGRES_PASSWORD', $BootstrapPassword, 'Process')
        }
        & $Command
        if ($LASTEXITCODE -ne 0) { throw 'D1_COMMAND_FAILED' }
    } finally {
        foreach ($name in @([Environment]::GetEnvironmentVariables('Process').Keys)) {
            if (-not $before.Contains($name)) {
                [Environment]::SetEnvironmentVariable($name, $null, 'Process')
            }
        }
        foreach ($name in @($before.Keys)) {
            [Environment]::SetEnvironmentVariable($name, $before[$name], 'Process')
        }
    }
}

$dockerEndpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$image = 'postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
$runId = [guid]::NewGuid().ToString('N')
$containerName = "mp-b2ba-$runId"
$privateDirectory = Join-Path ([IO.Path]::GetTempPath()) "mp-d1-$runId"
if (Test-Path -LiteralPath $privateDirectory) { throw 'D1_DIRECTORY_COLLISION' }
$null = New-Item -ItemType Directory -Path $privateDirectory

# Private, inherited ACL for the future credential-bearing manifest.
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$acl.SetOwner($me)
foreach ($sid in @($me.Value, 'S-1-5-18', 'S-1-5-32-544')) {
    $identity = New-Object Security.Principal.SecurityIdentifier($sid)
    $rule = New-Object Security.AccessControl.FileSystemAccessRule(
        $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $privateDirectory -AclObject $acl

$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
    $bytes = New-Object byte[] 24
    $rng.GetBytes($bytes)
    $password = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
} finally { $rng.Dispose() }

# The fixed user/database/name/label are legacy test-target contract literals.
# Admission and worker roles/passwords are separately generated by the harness.
$dockerArgs = @(
    'run', '--detach', '--pull', 'never', '--restart', 'no',
    '--name', $containerName, '--label', "market-pigeon.b2ba=$runId",
    '--label', 'market-pigeon.purpose=mp007-d1b-safe',
    '--network', 'bridge', '--publish', '127.0.0.1::5432',
    '--tmpfs', '/var/lib/postgresql/data:rw,size=256m',
    '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '64',
    '--log-driver', 'local', '--log-opt', 'max-size=1m', '--log-opt', 'max-file=1',
    '--log-opt', 'compress=false',
    '--env', 'POSTGRES_USER=mp_b2ba_verify',
    '--env', 'POSTGRES_DB=mp_b2ba_bootstrap', '--env', 'POSTGRES_PASSWORD',
    '--env', 'POSTGRES_HOST_AUTH_METHOD=scram-sha-256',
    '--env', 'POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256 --auth-host=scram-sha-256',
    '--health-cmd', 'pg_isready -h 127.0.0.1 -U mp_b2ba_verify -d mp_b2ba_bootstrap',
    '--health-interval', '1s', '--health-timeout', '2s', '--health-retries', '20',
    $image, 'postgres',
    '-c', 'synchronous_commit=on', '-c', 'fsync=on', '-c', 'full_page_writes=on',
    '-c', 'shared_preload_libraries=pg_stat_statements',
    '-c', 'pg_stat_statements.track=all', '-c', 'pg_stat_statements.track_utility=off',
    '-c', 'compute_query_id=on',
    '-c', 'session_preload_libraries=', '-c', 'local_preload_libraries=',
    '-c', 'log_parameter_max_length=0', '-c', 'log_parameter_max_length_on_error=0',
    '-c', 'log_statement=none', '-c', 'log_min_duration_statement=-1',
    '-c', 'log_min_duration_sample=-1', '-c', 'log_transaction_sample_rate=0',
    '-c', 'log_min_error_statement=panic', '-c', 'password_encryption=scram-sha-256',
    '-c', 'max_prepared_transactions=0', '-c', 'max_connections=16',
    '-c', 'max_wal_size=64MB', '-c', 'min_wal_size=32MB'
)

# PROVISIONING BOUNDARY: execute once only under explicit provisioning authorization.
$containerId = (Invoke-D1Clean -BootstrapPassword $password -Command {
    & docker --host $dockerEndpoint @dockerArgs
}).Trim()
if ($containerId -notmatch '^[0-9a-f]{64}$') { throw 'D1_CONTAINER_ID_UNCERTAIN' }
$portsJson = Invoke-D1Clean -Command {
    & docker --host $dockerEndpoint inspect --format '{{json .NetworkSettings.Ports}}' $containerId
}
$bindings = @((ConvertFrom-Json $portsJson).'5432/tcp')
if ($bindings.Count -ne 1 -or $bindings[0].HostIp -ne '127.0.0.1') {
    throw 'D1_PORT_UNVERIFIED'
}
$port = [int]$bindings[0].HostPort
if ($port -lt 1024 -or $port -gt 65535 -or $port -eq 5432) { throw 'D1_PORT_UNVERIFIED' }

$targetFile = Join-Path $privateDirectory 'target.json'
$manifest = @{
    kind = 'docker'
    target = @{
        containerId = $containerId; port = $port
        user = 'mp_b2ba_verify'; password = $password
        database = 'mp_b2ba_bootstrap'; runId = $runId
        ci = $false; dockerEndpoint = $dockerEndpoint
    }
}
$json = ConvertTo-Json -InputObject $manifest -Depth 4 -Compress
if ([Text.Encoding]::UTF8.GetByteCount($json) -gt 16384) { throw 'D1_TARGET_BYTES' }
[IO.File]::WriteAllText($targetFile, $json, (New-Object Text.UTF8Encoding($false)))
$password = $null
$manifest = $null
$json = $null
[Array]::Clear($bytes, 0, $bytes.Length)
```

This is a manually started finite local exception, not a new Docker requirement
for application development. No persistent volume, host bind mount, custom
entrypoint, privileged container, host PID/network mode or alternate PGDATA is
used. `--pull never` prevents an implicit pull. The kernel chooses an unused
loopback port; a collision/error fails rather than reusing port 5432.

Both local and host initdb authentication must be SCRAM: setting only
`POSTGRES_HOST_AUTH_METHOD` leaves unsuitable local rules. Do not replace an
unverified HBA with permissive rules. Startup-only
[`pg_stat_statements`](https://www.postgresql.org/docs/16/pgstatstatements.html)
preload and nested tracking are required; the harness creates its extension in
each private database. `max_prepared_transactions=0` deliberately excludes
prepared-group execution. The WAL size setting is a checkpoint target, not a
hard disk quota; the 256 MiB tmpfs is the storage ceiling.

The Docker bridge retains ordinary Docker networking. Staging isolation here is
enforced by the harness's fixed 127.0.0.1 connection, OS/container-to-SQL identity
binding, explicit credentials and environment isolation; this is not a claim of
host/container egress firewalling. No cloud credential or URL is supplied. Docker
random loopback publication and resource controls follow the
[Docker documentation](https://docs.docker.com/engine/containers/run/).

## 4. Target manifest and verification procedure

The generated manifest has **only** the `kind` and nested target keys shown above;
`ci` must be false. There is no URL or inferred `.env` target. Never add native
target fields, authorization flags, expected system ID, image, role credentials
or extra metadata: the validator rejects additional keys. The Docker system ID is
independently obtained from `pg_controldata`, then matched to SQL. Keep the manifest
under its private absolute local path, below 16,384 UTF-8 bytes; never print,
commit, attach or copy it into evidence. The original preparation generated no
credentials; the replacement now has a private manifest at the path in section 10.

After separately authorized provisioning, before proof writes:

```powershell
Invoke-D1Clean -Command {
    & pnpm.cmd exec tsx tools/mp007-d1b/verify-target.mjs --target-file $targetFile
}
```

The [prepared read-only script](../../tools/mp007-d1b/verify-target.mjs) reuses
`verifyTarget`, but does not instantiate a fixture or invoke Vitest. It checks:

1. Ambient configuration rejection, bounded manifest and Docker-only target.
2. Exact image/name/nonce label/64-character ID, loopback port and environment
   identity, health, PG16 binary, actual tmpfs, default entrypoint/PGDATA,
   no privileged/host PID/network or other mounts, and proposed resource limits.
3. SQL system ID equal to the container's `pg_controldata`, expected bootstrap
   database/admin role, primary PG16 server, actual data directory and durability.
4. One deliberately wrong password rejected with server SQLSTATE `28P01`,
   exclusively SCRAM/reject HBA rules, zero other client backends, zero prepared
   work anywhere in the cluster, and no additional databases/roles.
5. All required logging/preload/statistics/settings values, including disabled
   prepared transactions. The SQL session sets `default_transaction_read_only=on`
   at connection startup and performs at most five SELECT dispatches, with no
   DDL, DML, extension creation, reset, retry or signaling.

The preflight closes its clients. Require its zero exit status and bounded success
record before continuing. Do not leave psql, Studio or another observer connected.
Failure, timeout or incomplete evidence is NO-GO, never an empty census or PASS.
The script passed once against the replacement, as recorded in section 10.
That result does not establish any D1 fixture or proof behavior.

The launcher independently repeats OS target verification. Each test fixture
rechecks SQL identity, password authentication, exclusivity, pristine census and
HBA **before DDL**. Its diagnostics are checked after private database creation;
the separate preflight above moves those diagnostics ahead of all proof DDL.

Restricted worker roles cannot exist on a pristine target before the fixture.
Their boundary is reviewed statically now and checked by `roles.verify` during
each fixture installation, before the test body: separate NOLOGIN object owner,
LOGIN admission and LOGIN worker identities; independent random admission/worker
passwords; no memberships; no superuser/CREATEDB/CREATEROLE/replication/BYPASSRLS;
no worker control-table access, admission-function EXECUTE, DDL/TEMP/trigger
authority; fixed SECURITY DEFINER ownership/search paths/grants; all four guards
enabled. Wrong worker/admission passwords must also fail. The safe group exercises
raw-SQL bypass denials. Actual role enforcement remains unproved until execution.

## 5. Safe-group command — executed once; do not rerun without new authorization

The first authorized attempt used this exact unchanged launcher command after
successful target revalidation. A future rerun requires new authorization and
fresh target preflight; the failed suite must not be retried automatically.

```powershell
Invoke-D1Clean -Command {
    & pnpm.cmd --filter @market-pigeon/db test:portable-d1 `
        --group safe `
        --target-file $targetFile `
        --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION
}
```

The phrase is an explicit launcher interlock, not permission supplied by this
document. Do not pass `--terminate-owned-children` or
`--resolve-owned-prepared`. Do not select `process` or `prepared`. The launcher
never provisions a server or reads dotenv. Its config selects exactly
`test/metadataPortableD1.safe.d1.ts`, one worker, no file parallelism, no retries
and bail after one failure. A pass requires one passed module, at least one test,
every test passed and zero unhandled errors; skipped/partial/failed suites do not
pass. Capture sanitized suite/evidence output, exit code and cleanup disposition;
do not collect raw Docker inspection, database logs or connection configurations.

## 6. Resource and cleanup boundaries

One container, one primary, one fixture at a time. Hard container ceilings:
512 MiB memory with no container swap, one CPU, 64 PIDs, 256 MiB PGDATA tmpfs,
16 server connections and bounded local-driver logs (one 1 MiB file plus driver
overhead). No persistent PostgreSQL storage. Host Node/Vitest memory is not
cgroup-capped by these container limits. No automatic restart or scheduler.
The local driver must have explicit `compress=false`, `max-file=1` and
`max-size=1m`; preflight verifies all three values before opening SQL connections.
No daemon-wide logging configuration change is permitted.

Unchanged harness ceilings: 96 invocation SQL dispatches, six transaction
attempts, 210,000 ms invocation run, 20,000 ms ordinary work, 5,000 ms terminal,
2,000 ms combined setup/cleanup, 1,500 ms setup and 3,000 ms shared processing;
C 3,000 ms, O/F/R 4,000 ms. Fixture limits include eight concurrent connections,
256 fixture SQL, 64 cleanup SQL, 20 observation polls, 3,000 ms barriers and
10,000 ms fixture/case admission. Per connection: 500 ms connection/statement/lock
timeouts and 1,000 ms idle-in-transaction timeout. These are distinct meters;
fixture work is not hidden inside the 96-dispatch invocation count.

Launcher limits: 45 s target verification, 15 s runner startup, at most 120 s suite
work inside its 240 s accounting envelope and 5 s close. This is cooperative
bounded execution, not an OS watchdog or a guarantee of physical COMMIT/process
termination. Evidence reporting is capped at 64 events/65,536 serialized bytes,
4,096 per event. SQL statistics provide nested execution/WAL aggregates, not
exhaustive trigger events, peak memory or hardware CPU proof.

Fixture cleanup closes only owned connections, requires zero remaining fixture
backends/prepared work, then drops its acknowledged-created random database and
roles. It uses **no FORCE**, backend signaling, prepared resolution or process
termination. Unknown CREATE/cleanup outcomes cannot authorize destructive cleanup
or a passing suite. Safe tests do not create prepared transactions; prepared
capacity is also disabled at the server.

The original failed object was removed under its separate explicit authorization
and the checks in section 10. Replacement cleanup is **not authorized or performed
in this step**. Its exact procedure is in section 10. The existing
`cleanupOwned` helper uses force/volume removal and must not be used for this
controlled operation. Require a separately authorized stopped state and plain
exact-ID removal, with absence confirmation. Never run Docker prune, Compose down,
wildcard removal, DROP DATABASE FORCE or PID-based cleanup. Preserve an uncertain
cleanup result for review; never retry broadly.

On provisioning CLI failure, do not assume absence or blindly retry: inspect the
exact generated name/nonce/image to resolve ownership first. No DB cleanup against
another target. A later run gets a fresh nonce/container/credentials/manifest.
After confirmed removal, delete only the private manifest directory after checking
its resolved path equals the intended temp-root `mp-d1-<runId>` and is not a
reparse point. Retain only sanitized evidence. No cleanup command was executed.

## 7. Blockers and fixes

- Execution authorization is deliberately absent. No live target exists, so
  actual server/worker identity and cleanup cannot yet be attested.
- Use the operator context with local Docker pipe access; the restricted identity
  cannot perform target inspection. There was no automatic approval rejection.
- The ordinary PostgreSQL test launcher/default container settings are unsuitable
  for D1 HBA/logging/statistics attestation. Use the exact separate setup above;
  no production or harness source change is proposed.
- The read-only preflight and setup are statically checked proposals, with no
  runtime pass implied. First runtime failure stops execution; preserve sanitized
  evidence and review a narrow test-only fix before trying again. Do not raise
  limits to obtain PASS.

No confirmed production-code/schema blocker was identified by preparation.
Remaining D1 coverage (process/prepared groups, expiry after lock acquisition,
U/B_read, wire-level loss, crash boundaries, full selected-profile traces and full
94/96 three-participant feasibility) is outside this first batch. Safe-only PASS
cannot clear D1, D5 or B2C-B.

## 8. Decision and change report

**GO for review of this concrete safe-only plan. NO-GO for provisioning or
execution in the current authorization scope.** After separate authorization,
successful disposable-target preflight and mandatory per-fixture role checks are
still required. D1 operational clearance and production B2C-B remain **NO-GO**.

| Exact path                                                  | Change type                         | What changed and why                                                                                                                                             |
| ----------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Added                               | Records verified baseline, Docker observations, exact proposed setup/manifest/safe command, verification, limits, cleanup and gates for review before execution. |
| `tools/mp007-d1b/verify-target.mjs`                         | Added, non-production review script | Supplies bounded read-only target/configuration verification before any proof DDL; it has not connected to a server.                                             |

No existing Markdown, ADR, task, Skill, instruction, production source, schema,
migration, package or CI file was changed. Validation is limited to formatting,
JavaScript syntax, PowerShell parsing and static contract checks. Database/proof
tests and full build/lint/typecheck/test runs were not performed under this
preparation-only scope.

## 9. Authorized provisioning attempt — 2026-10-26

The user subsequently authorized creation of exactly one new disposable PG16
container and independent read-only verification, explicitly excluding proof
execution, fixture installation, backend/worker termination, existing-resource
changes, staging/production, deployment and Git publication. This superseded
only the earlier infrastructure authorization gate. No proof was authorized.

Local HEAD and origin/main were both verified at
`9d9940c935ede3a2d2b7d0ef16d9e87f0830f5d1`, with equal tracked contents. The complete
plan, unchanged preflight and imported verification helpers were reviewed before
creation. Preflight code has at most five SELECT dispatches on a session whose
startup option is `default_transaction_read_only=on`; its selected Docker path
has no DDL, DML, migration, fixture installation, suite invocation or cleanup.

One `docker run` attempt failed with:

```text
failed to initialize logging driver: compression cannot be enabled when max file count is 1
```

The prepared plan missed this logging constraint. The Docker object exists, but
PostgreSQL never started. A subsequent read-only inspection was restricted to the
exact newly generated name, then its verified full ID. No start/retry, configuration
change, connection, preflight, fixture, proof or cleanup followed the failure.

| Evidence                             | Observed result                                                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Container name                       | `mp-b2ba-c5cefb2149904caeaaed3d126144c41a`                                                                       |
| Full container ID                    | `4d84d69e9e41857f0d98c8c04231a481a203fbf552550be13a4824eaffcdbc80`                                               |
| Ownership label                      | `market-pigeon.b2ba=c5cefb2149904caeaaed3d126144c41a`                                                            |
| Purpose label                        | `market-pigeon.purpose=mp007-d1b-safe`                                                                           |
| Image reference and actual image ID  | Match the exact pinned SHA-256 in section 2                                                                      |
| Runtime state                        | `created`, running false, PID 0, never-started timestamp                                                         |
| PostgreSQL version/system identifier | Not available; no running server to verify                                                                       |
| Port                                 | Requested random 127.0.0.1 binding; no runtime port assigned                                                     |
| Manifest                             | Not created; setup stopped before valid target construction                                                      |
| Preflight                            | **INCONCLUSIVE / NOT RUN**                                                                                       |
| Fixtures/proof/prepared work         | Not executed or installed                                                                                        |
| Existing resources                   | No operations targeted them; inventory retained the eight prior IDs/names/ports and added only this owned object |

Inspected creation settings retain memory 536,870,912 bytes, equal memory+swap
ceiling, NanoCPUs 1,000,000,000, PID limit 64, tmpfs `rw,size=256m`, bridge network,
loopback-only requested port, no host PID namespace, no privilege, no other mounts
and restart policy `no`. The 16-connection ceiling, durability, SCRAM and statistics
settings were supplied as planned, but their server runtime enforcement remains
unverified because startup failed. No credentials or manifest contents are in the
[sanitized evidence](../../tools/mp007-d1b/provisioning-evidence.json).

The narrow proposed correction is an explicit `--log-opt compress=false` while
retaining `max-file=1` and `max-size=1m`. Docker documents compression as enabled
by default and supports that option:
[local logging driver](https://docs.docker.com/engine/logging/drivers/local/).
This correction was **not applied**. A later reviewed plan/preflight must verify
the explicit option before any separately authorized replacement attempt. No
resource ceiling increase or daemon-wide logging change is proposed.

The unstarted owned object remains present. Its removal and any replacement need
separate authorization and exact ownership checks; do not provision another object
or silently resume this failed attempt. The safe command in section 5 is only a
future proposal: `$targetFile` has no valid value for this attempt. A successfully
provisioned target and passing read-only preflight must precede a separately
authorized safe-group step. D1 operational clearance and production B2C-B remain
**NO-GO**.

| Exact path                                                  | Change type in this provisioning step | What changed and why                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Updated prepared artifact             | Adds a current STOPPED banner and this execution record so the failed setup cannot be mistaken for a runnable or verified target. |
| `tools/mp007-d1b/provisioning-evidence.json`                | Added                                 | Retains only sanitized ownership, failure, state and creation-limit evidence for the single owned object.                         |

`tools/mp007-d1b/verify-target.mjs` is unchanged. No production source, schema,
migration, package, ADR, task, Skill, instruction or CI file was changed. No
database/proof tests, commit, push, PR or deployment was performed.

## 10. Logging correction and controlled replacement — 2026-10-26

The user authorized the explicit compression correction, removal of the one
verified unstarted failed container, creation of one replacement and read-only
target verification. D1 proof, fixture installation, proof DDL/DML, process/backend
faults, prepared transactions, staging/production and Git publication remain
prohibited. No architecture, harness, schema or production change is adopted.

Before removal, reinspect full ID
`4d84d69e9e41857f0d98c8c04231a481a203fbf552550be13a4824eaffcdbc80` and compare
the original name, nonce and purpose labels, pinned image reference/actual image
ID, resource settings, command and mount/volume configuration against the saved
evidence and reviewed plan. Require `created`, running false, PID 0 and a
never-started timestamp. Any mismatch stops without removal. Remove only that ID
with plain `docker rm` (no force and no volume option), then confirm absence from
a successful exact-ID inventory query. Do not touch other resources.

Only after confirmed removal, execute the corrected section 3 setup once with a
fresh nonce and credentials. Preserve original attempt/removal evidence when
updating `tools/mp007-d1b/provisioning-evidence.json`. Reinspect the replacement's
identity, requested limits, logging and manifest ACLs before invoking only section
4's read-only preflight in an allowlisted environment. If provisioning/preflight
fails, record INCONCLUSIVE or FAIL as supported and stop; do not rerun tests,
reprovision again or destructively clean up the replacement.

The verification change adds only the explicit compression predicate and bounded
non-secret success receipt fields. It adds no SQL, fixture or suite invocation.
It still performs at most five SELECT dispatches with read-only startup options.
The `safe` authority object inside the script is used only for target-validation
interlocks; it does not start a suite or authorize proof execution.

### Completed result

The original ID was checked against saved name/nonce/purpose, image reference and
actual image ID, never-started state, full command, limits, mount/volume and port
configuration. The first two guard passes stopped without mutation because the
PowerShell inspection result had an extra retained array wrapper; `@($null)` also
counted an absent projected mount as one item. Read-only diagnostics established
the decoding issue. The corrected pass decoded the one actual container object,
required the mount field and verified zero mounts/associated volumes, no binds or
volumes-from, and exactly the planned tmpfs. All identity/state/resource checks
passed before plain exact-ID removal. A second state check immediately before
removal again required `created`, running false, PID 0 and never-started time.
No force or volume option was used. Successful inventory confirmed absence and
unchanged other eight container IDs/names/states/ports.

Exactly one fresh replacement was created, with no provisioning retry. Its image
reference and actual image ID match the pinned SHA-256. Independent preflight
finished with exit 0 at **2026-10-26 19:25:06 Europe/Warsaw**.

| Evidence                    | Verified value                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Repository HEAD/origin/main | `9d9940c935ede3a2d2b7d0ef16d9e87f0830f5d1`                                                                                    |
| Removed original full ID    | `4d84d69e9e41857f0d98c8c04231a481a203fbf552550be13a4824eaffcdbc80` — absence confirmed                                        |
| Replacement full ID         | `f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e`                                                            |
| Replacement name            | `mp-b2ba-d4c57f8212764b36a98d5f65584c4761`                                                                                    |
| Ownership nonce label       | `market-pigeon.b2ba=d4c57f8212764b36a98d5f65584c4761`                                                                         |
| Purpose label               | `market-pigeon.purpose=mp007-d1b-safe`                                                                                        |
| Runtime PostgreSQL version  | `160011` / PostgreSQL 16.11                                                                                                   |
| Verified endpoint           | `127.0.0.1:65462` only                                                                                                        |
| System identifier           | `7701044041030340647`, container `pg_controldata` equals SQL `pg_control_system()`                                            |
| Logging                     | Driver `local`, `max-size=1m`, `max-file=1`, explicit `compress=false`                                                        |
| Limits                      | 512 MiB memory, equal memory+swap ceiling, one CPU, 64 PIDs, 256 MiB actual tmpfs and 16 PostgreSQL connections               |
| Durability                  | `synchronous_commit=on`, `fsync=on`, `full_page_writes=on`, writable primary                                                  |
| Instrumentation             | Only `pg_stat_statements` preloaded, `track=all`, `track_utility=off`, query IDs enabled; no extension installed by preflight |
| Authentication              | Wrong password rejected with `28P01`; seven valid SCRAM/reject HBA rules; SCRAM password encryption                           |
| Pristine census             | Zero prepared transactions cluster-wide, zero extra databases, zero extra roles and zero other client backends                |
| Read-only work              | Five SELECT dispatches, 22 settings matched, read-only session startup, clients closed before PASS receipt                    |
| Private manifest            | 354 bytes, owner verified; ACL access limited to owner/SYSTEM/Administrators; protected parent inheritance; no reparse points |
| Preflight result            | **PASS**, exit code 0                                                                                                         |
| Proof status                | No fixture, roles/functions, extension, migration, proof DDL/DML or D1 suite installed/executed                               |

Private target file location (path only; never print its contents):

```text
C:\Users\Administrator\AppData\Local\Temp\mp-d1-d4c57f8212764b36a98d5f65584c4761\target.json
```

For a later separately authorized safe batch, define only `Invoke-D1Clean` from
section 3, set `$targetFile` to that existing absolute path and use section 5.
**Do not rerun the provisioning block to recover the helper or target path.**
Runtime worker/admission separation and transactional fencing remain unproved;
those fixture checks belong to the separately authorized safe group. Infrastructure
readiness is **GO for requesting that safe-only step**; execution remains **NO-GO
without separate authorization**. D1 operational clearance, full D5 feasibility
and production B2C-B remain **NO-GO**.

Replacement cleanup is a future separately authorized action: verify the recorded
full ID/name/nonce/purpose/image and mounts; require the operator-approved stopped
state, then remove only that exact ID without force or volume deletion and prove
absence. If it is still running, removal is blocked until separate authorization
to stop that owned PostgreSQL server. Do not use the legacy force-removal helper
for this controlled operation. No unrelated container/volume, broad name pattern,
Docker prune or daemon setting is in scope.

After a future separately authorized graceful stop, exact-ID ownership/mount
reverification and confirmed `exited`, running false, PID 0, the only removal
command is:

```text
docker --host npipe:////./pipe/dockerDesktopLinuxEngine rm f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e
```

This command has **not** been run. Confirm absence by a successful inventory query
for that full ID. After confirmed removal, only the exact private directory above
may be deleted after resolving it under the operator temp root and excluding
reparse points. Do not delete any Docker volume. The running replacement remains
present for the user's next decision; no post-preflight SQL or cleanup was run.

| Exact path                                                  | Change type                  | What changed and why                                                                                                          |
| ----------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified                     | Corrects the per-container logging option and records strict original removal, one-replacement and future cleanup boundaries. |
| `tools/mp007-d1b/verify-target.mjs`                         | Modified verification only   | Requires explicit local-log `compress=false` and emits bounded sanitized verification evidence without adding database work.  |
| `tools/mp007-d1b/provisioning-evidence.json`                | Updated operational evidence | Preserves original failure/removal and records the single replacement and preflight outcome without credentials.              |

## 11. First safe-group execution — 2026-10-26

The user explicitly authorized only `safe` on the exact replacement, including
bounded fixture/role installation, SQL experiments, observation and owned-fixture
cleanup. Process/prepared groups, server restart, process/backend faults,
staging/production, production/schema/ADR changes and publication stayed excluded.
That one authorized launch is complete. No rerun or implementation fix followed.

### Target and baseline

HEAD and origin/main remained `9d9940c935ede3a2d2b7d0ef16d9e87f0830f5d1`.
Working harness/application sources matched HEAD. The launcher, support, safe
suite, Docker boundary, PostgreSQL harness, opt-in config, package and lockfile
SHA-256 identities were recorded before execution and rechecked unchanged after.
The read-only verifier also retained its previously reviewed hash.

Exact target ID `f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e`,
name `mp-b2ba-d4c57f8212764b36a98d5f65584c4761`, nonce/purpose, immutable image,
healthy state, mounts, resource/logging limits and loopback port were reverified.
The same private manifest path, administrative ACL and digest were checked without
printing contents. Fresh independent preflight passed: PG16.11,
`127.0.0.1:65462`, system ID `7701044041030340647`, 22 settings, SCRAM and pristine
census. Prepared transactions remained disabled. `Invoke-D1Clean` excluded ambient
DATABASE_URL, DIRECT_URL, PG*, prior MP_D1, NODE_OPTIONS/NODE_PATH and RPC settings;
neither launcher nor selected harness loads dotenv. Other resource inventory was
unchanged. The section 5 launcher command was executed exactly once.

### Result, SQLSTATEs and fencing observations

Vitest 3.2.7 selected one safe module, one worker, retry 0 and bail 1:

```text
Test Files  1 failed (1)
Tests       1 failed | 41 passed (43)
Duration    42.34s (tests 40.22s)
D1_SUITE_NOT_PASSED
```

Classification: **FAIL**. Forty-two tests executed; the last six-effect
three-participant observation specimen was not run after bail. No suite retry,
process/prepared experiment, unknown-write retry or manual database repair occurred.

Passed runtime assertions establish these bounded private-fixture observations:

- Old control lock and invisible uncommitted claim blocked takeover until old
  COMMIT or ROLLBACK. The commit schedule ended with a rejected replacement
  statement; the rollback schedule admitted the replacement.
- Takeover generation advanced before stale reconnect. Stale/forged/expired
  authority, direct DML, role escalation and restricted raw-SQL paths were denied.
  No unauthorized committed effect was observed in the passed cases.
- Earlier SERIALIZABLE snapshot rejected the guard. One/three participant effects
  and checkpoint committed together; last-CAS failure rolled back all three;
  fourth-participant and truncated recovery manifests were denied.
- Missing checkpoint, protected DML after checkpoint, constraint timing,
  asynchronous durability, duplicate phase, savepoint, statement/row bounds and
  missing/exhausted control cases passed.
- Installation checks verified separate restricted roles, private owner,
  memberships, grants/search paths and enabled guards before executed test bodies.

| SQLSTATE evidence                  | Basis and limit                                                                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `28P01`                            | Direct wrong-password rejection receipt in independent preflight/audit                                                                          |
| `42501`                            | Passed exact assertions for catalog/raw-SQL/privilege denials                                                                                   |
| `40001`                            | Passed exact assertion for snapshot established before takeover                                                                                 |
| `P0001`                            | Passed exact assertions for stale/forged/expired authority and guard/checkpoint/scope denials                                                   |
| `P0002`                            | Passed exact assertion for missing control state                                                                                                |
| `P0001` or `22P02`                 | Savepoint case passed its allowed-state regex; exact member not emitted                                                                         |
| Commit-schedule takeover rejection | One rejected dispatch measured; exact SQLSTATE not emitted. Source permits serialization/lock/timeout rejection; no specific member is invented |

Apart from the direct preflight receipt, SQLSTATE evidence is through successful
assertions in the unchanged suite. No unexpected PostgreSQL error surfaced. The
failed accounting assertion itself has **no PostgreSQL SQLSTATE**. PowerShell
stderr wrapper markers in the output are not additional database exceptions.
No unknown COMMIT surfaced; the emitted ledger snapshots had zero unresolved
operations. Full final traces for every invocation were not emitted.

### Accounting failure and root-cause assessment

`PD1-12/18` failed at `packages/db/test/metadataPortableD1.safe.d1.ts:510`:
expected one `completion.read` call, found zero in the retained `toplevel=false`
subset. All other IDs in that assertion loop had one call. The emitted rows also
showed three statement guards, three row trackers and two admission identity checks.
Client dispatch-ID and control revision 9 assertions passed before this failure.

The confirmed defect is incomplete accounting/evidence: the test filters out
top-level rows before reporting and asserting semantic internal work.
**Source-supported explanation, not a retained runtime-row observation:** PG16.11
uses executor nesting for its statistics flag; transaction-end processing fires
deferred triggers after statement execution. Completion SQL can therefore carry
`toplevel=true` and be discarded. See the version-pinned
[statistics implementation](https://github.com/postgres/postgres/blob/REL_16_11/contrib/pg_stat_statements/pg_stat_statements.c#L1186),
[deferred-trigger commit path](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/access/transam/xact.c#L2041)
and [transaction completion](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/tcop/postgres.c#L1220).
The full before/after delta was not retained, so this run does not prove the actual
flag/count of the omitted row. Passed missing-checkpoint/durability cases prevent
interpreting zero in this subset as proof that the completion trigger did not run.

A separately reviewed test-only fix should retain all bounded delta rows and
reconcile semantic operations across nesting flags, while still requiring expected
completion/guard counts, unique identities, unchanged epochs and no unexplained
work. Include the operation ID in assertion context. Do not skip the check, invent
a count, raise limits or change server settings to force PASS. No fix was applied.
The complete safe group and final observation specimen need new authorization.

### Measured accounting and limits

Five evidence events emitted seven client-ledger snapshots:

| Specimen                              | Reserved SQL | Delegated / acknowledged / rejected | Attempts |
| ------------------------------------- | ------------ | ----------------------------------- | -------- |
| Old transaction, commit schedule      | 48           | 16 / 16 / 0                         | 2        |
| Replacement, commit schedule          | 32           | 6 / 5 / 1                           | 1        |
| Old transaction, rollback schedule    | 48           | 14 / 14 / 0                         | 2        |
| Replacement, rollback schedule        | 32           | 8 / 8 / 0                           | 1        |
| One-participant claim                 | 48           | 18 / 18 / 0                         | 2        |
| Three-participant claim               | 48           | 22 / 22 / 0                         | 2        |
| Three-participant accounting specimen | 24           | 22 / 22 / 0                         | 2        |

These snapshots total 106 delegated, 105 acknowledged, one rejected and zero
unresolved dispatches **within those snapshots only**. Some precede teardown;
these are not total suite SQL, final invocation ledgers or full 94/96 ACQUIRE.
Maximum recorded setup, cleanup, processing and ordinary values were 59.0503,
3.0830, 85.0469 and 95.5011 ms respectively, again only for emitted snapshots.

The accounting specimen retained 14 nested statistics rows: 19 recorded calls,
3,279 summed WAL bytes and 4.614328 ms summed execution time. Its completion call
was missing from that subset, so the complete accounting gate failed. These sums
are not hardware CPU, exhaustive trigger events or whole-protocol WAL/latency.
At report time its fixture ledger had 39 fixture and seven observer dispatches,
all acknowledged, 22 invocation charges and no cleanup dispatches yet. Final
aggregate teardown counts were not emitted.

The launch ran 19:50:05–19:50:55 Europe/Warsaw on 2026-10-26. Wrapper elapsed time
was 49,977.679 ms, including startup/close, excluding external resource samples.
Vitest reported 42.34 s total and 40.22 s tests/hooks. Executed case times were
732–1,331 ms. The helper rejected native exit 1 after normal failure completion;
no process fault or forced termination was injected.

Limits remained 512 MiB/no container swap, one CPU, 64 PIDs, 256 MiB tmpfs and
16 connections. Before/after samples were 71.36/103.2 MiB memory, 0.00/8.76% CPU
and six PIDs each. These are **not peaks**. Complete suite/final per-invocation
SQL, maximum-work observation, peak resources and hardware CPU remain unmeasured.
Sanitized output retained 14,943 bytes with no overflow or credential redactions.

### Cleanup and onward decision

Existing hooks cleaned up owned fixtures. Independent read-only post-suite audit
passed in 1,956.359 ms: same target identity, zero extra databases/roles, zero
other client backends and zero prepared transactions. No fixture database,
role, table/function or prepared work remains. The audit's five SELECTs are
separate observation, not hidden proof dispatches. Other eight container inventory
entries remained unchanged. No destructive cleanup or rerun followed the failure.

The same running disposable container and private manifest remain. Section 10's
exact-ID cleanup procedure still requires separate server-stop/removal permission.
Metadata-only inventory also confirmed the original failed attempt's private temp
directory remains empty, and the replacement's private temp directory contains
only its manifest. Neither directory was deleted; exact paths are in the evidence.
No non-owned database or volume, Neon staging or production was accessed or
mutated. Process/prepared groups, complete B0 recovery, U/B_read, expiry after lock
acquisition and full-profile D5 remain outside this measured batch.

**NO-GO for subsequent proof stages** pending review of the accounting defect,
separately authorized test-only correction and a newly authorized safe-group run.
D1 operational clearance, complete D5 feasibility and production B2C-B remain
**NO-GO**. The 41 passes are retained positive observations, not a passing suite.

| Exact path                                                  | Change type in this execution step | What changed and why                                                                                                                           |
| ----------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified                           | Updates current status and records exact execution, failure, evidence limits, root-cause assessment, cleanup and onward NO-GO.                 |
| `tools/mp007-d1b/provisioning-evidence.json`                | Modified                           | Adds fresh target/preflight and harness hashes, sanitized single-launch output, measured ledgers/statistics, parsed outcome and cleanup audit. |

Verifier, D1 harness, production code/schema, accepted B0/ADRs, migrations,
package/lockfile, CI and repository instructions are unchanged. No process/prepared
suite, fault injection, prepared transaction, deployment, commit, push, PR or merge
was performed. Documentation/evidence changes remain uncommitted.

## 12. PD1-12/18 accounting correction — offline only, 2026-10-27

### Confirmed defect and remaining uncertainty

The two accounting specimens collected both `toplevel` values, then discarded
`toplevel=true` before evidence emission and semantic operation assertions. This
is a confirmed lossy filter and reporting defect. It conflates executor nesting
with semantic ownership of work. The original filtered evidence cannot establish
the omitted row's actual identity, flag or count. The specific explanation that
the historical completion SELECT had `toplevel=true` remains source-supported,
not a recovered runtime observation. No missing counter is interpreted as zero
work, successful completion or a passing proof.

PostgreSQL 16 semantics verified against official documentation and **REL_16_11**:

- `track=all` includes function SQL. Statistics keys contain database, role,
  normalized query ID and nesting flag. Query text represents one normalized
  entry; comments alone do not create independent operation identities. Text can
  be absent, and failed execution need not increment `calls`.
  [PG16 statistics documentation](https://www.postgresql.org/docs/16/pgstatstatements.html).
- Ordinary function/row/statement-trigger SQL executes under executor nesting.
  `ExecutorRun` and `ExecutorFinish` increment/decrement that depth; storage sets
  `toplevel` from whether the current depth is zero. `ExecutorEnd` stores successful
  execution measurements. Utility tracking has a separate conditional nesting
  path; changing `track_utility` is not an accounting repair.
  [PG16.11 implementation](https://github.com/postgres/postgres/blob/REL_16_11/contrib/pg_stat_statements/pg_stat_statements.c#L933).
- Constraint triggers can defer until transaction end, unlike normal statement
  triggers. The fixture's `phase_completion` is an initially deferred row
  constraint, queued only when the phase opens.
  [Trigger timing](https://www.postgresql.org/docs/16/sql-createtrigger.html).
- Commit processing calls `AfterTriggerFireDeferred()` before durable commit.
  The normal command path completes the portal before calling transaction-end
  processing. Thus completion SQL can execute with zero executor nesting and
  be recorded as `toplevel=true`, including with the configured utility tracking
  disabled. This conclusion follows from the source paths, not a new experiment.
  [Deferred commit processing](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/access/transam/xact.c#L2029),
  [Command completion](https://github.com/postgres/postgres/blob/REL_16_11/src/backend/tcop/postgres.c#L1194).

The original assertion failure has no SQLSTATE. It does not establish a
PostgreSQL execution failure or an absent completion operation. Conversely,
successful COMMIT and earlier negative completion cases do not replace the
required positive completion measurement in this specimen.

| Possible missing-entry cause                                                                                                                | Assessment and required handling                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nesting filter discards deferred work                                                                                                       | Confirmed code defect; exact historical flag/count unavailable. Collect and reconcile both flags.                                                                                                                           |
| Completion never executed: trigger absent/disabled, opening event not queued, wrong timing, different branch or transaction never completed | Not proved by the filtered result. Keep fixture/ACL/trigger checks and require exactly one measured completion call after acknowledged COMMIT.                                                                              |
| Missing extension/preload, wrong tracking, query IDs disabled/zero, changed instrumentation or insufficient statistics visibility           | Fail closed on instrumentation and typed identity checks. Existing target/installation attestation remains mandatory; no server setting changes.                                                                            |
| Failed execution, error/rollback, timeout, disconnect or unknown COMMIT                                                                     | Statistics are not proof of a successful transaction. Existing dispatch/error/uncertainty handling stays in force; no collection retry or write retry is added.                                                             |
| Wrong database/role, wrong before/after window or concurrent unexpected participant                                                         | Capture current database and four exact role OIDs; require stable scope and private-owner attribution. Existing ordered specimen and target isolation remain mandatory.                                                     |
| Reset, targeted counter reset, eviction, truncation, malformed/partial result, dropped row, counter regression or incomplete output capture | Verify response cardinality, 128-row sentinel, epochs, key survival, lossless integers and monotonic counters. Missing required work or incomplete evidence blocks a clean verdict. No missing row becomes a zero estimate. |
| Representative text absent/redacted, malformed or multiple tags, normalization merges, hash collision or operation/query identity drift     | Require one valid marker and a known operation; reject unclassified owner/nested work, wrong roles, identity splits/aliases and wrong counts. Comments are attribution labels, not independent PostgreSQL fingerprints.     |
| Observation before completion or an unsupported statistics-visibility assumption                                                            | Capture only after awaited COMMIT; retain both raw snapshots and delta. PGSS executor-end storage is distinct from asynchronous cumulative-statistics views. No polling, sleep or optimistic fallback is added.             |

Offline analysis cannot exclude every instrumentation/execution alternative for
the historical specimen. A new authorized run must retain complete bounded raw
aggregate evidence before assigning an accounting verdict. PostgreSQL internals
without their own tracked SQL entries, failed work, physical CPU and inclusive
versus nested timing are not made exhaustive by these operation counts.

### Correction and unchanged safety requirements

`metadataPortableD1Support.ts` now provides a shared semantic oracle for both
specimens. The claim plan still requires all 15 operation identities and 20
calls: completion once; statement/row work three times each; admission identity
twice; every other required operation once. The six-effect observation requires
all 10 identities and 20 calls: completion once; statement/row work six times
each; every other phase operation once. It now checks each operation explicitly,
in addition to the existing total and dispatch assertions.

Both flags are retained. Classified work must belong to the exact private owner.
An operation has one stable query ID across snapshots/flags; one query ID cannot
silently label different operations. Exact `(role,queryid,toplevel)` duplicates,
unknown operations, unexpected plan work, missing or excess calls, changed scope,
epochs/eviction and invalid or contradictory counters reject the verdict. The
old rejection of every unclassified nested statement remains, and unclassified
private-owner work also rejects at `toplevel=true`. Unclassified top-level
caller/observer aggregates are retained separately and do not become client
dispatch counts.

The reader still makes **three SELECT observer dispatches per snapshot**. It adds
scope/configuration projections and rejects multiple/malformed operation markers,
without filtering either flag. Protected fixture SQL, roles/functions/triggers,
client SQL sequence, reservations, authority/fencing checks, cleanup, launcher,
target attestation, resource/time limits and all process/prepared behavior are
unchanged. No new protected SQL operation or budget allowance is introduced.
The observer projections and JSON evidence add bounded diagnostic work; its new
runtime cost is unmeasured. Expected operation counts are not new measurements.

Before reconciliation, `reportInternal` emits fixed aggregate projections for
`before`, `after` and (when computable) `delta`. Frames include database/role OIDs,
epochs, all counters/flags, total row count, part index and total parts, including
an explicit empty frame. They contain no SQL text, parameters, role passwords,
connection details or unexpected result fields. Preserve every frame in future
sanitized evidence; missing parts, capture overflow or missing required rows
cannot support a clean verdict. Frames remain within the existing 4 KiB event,
64-event and 64 KiB cumulative evidence limits; exhaustion stops rather than
raising a cap or discarding rows. Invalid raw records are rejected without
printing their contents. Reset/identity/missing-operation failures do not cause
automatic retries or a fallback count.

### Offline regression and validation

New regressions use independent expected specimen records. They cover either
completion nesting flag; the historical incorrect filter; every missing operation;
zero/excess completion; duplicate keys and cross-flag overcount; split/aliased or
drifting query identity; incorrect owner/caller attribution; unexplained nested
or owner work; counter types/contradictions; changed scopes/epochs; lost rows;
partial/duplicate/truncated query responses; absent instrumentation; sanitized,
bounded, reconstructable frames; evidence emitted before a failure; and no
collection retry. Database connection and process creation are mocked to throw
in the D1 unit file. No D1 runtime group is discoverable in the selected offline
Vitest configuration.

Baseline remains `9d9940c935ede3a2d2b7d0ef16d9e87f0830f5d1`.
Final offline validation:

| Command                                                                                                                                                                                                                                                                           | Result                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm.cmd exec prettier --check packages/db/test/metadataPortableD1Support.ts packages/db/test/metadataPortableD1.safe.d1.ts packages/db/test/metadataPortableD1.unit.test.ts docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md`                                          | PASS                                                                               |
| `pnpm.cmd --filter @market-pigeon/db lint`                                                                                                                                                                                                                                        | PASS                                                                               |
| `pnpm.cmd --filter @market-pigeon/db exec tsc --noEmit -p tsconfig.test.json`                                                                                                                                                                                                     | PASS, strict mode inherited from the repository base configuration                 |
| `pnpm.cmd --filter @market-pigeon/db exec vitest run test/metadataPortableD1.unit.test.ts test/postgresHarness.unit.test.ts test/dockerTestSupport.unit.test.ts test/metadataOperator.unit.test.ts --config vitest.config.ts --configLoader native --pool=threads --maxWorkers=1` | PASS: 167 tests in four files, including 107 D1 offline tests (33 new regressions) |
| `git diff --check` with per-command safe-directory configuration                                                                                                                                                                                                                  | PASS                                                                               |

The historical `tools/mp007-d1b/provisioning-evidence.json` remains byte-identical,
SHA-256 `41E335930194AFB8E71D1F618689B8EC05236C79CEF45E1CF00B59B7F79F14B1`.
Its **41 PASS / 1 FAIL / 1 NOT RUN**, sanitized runtime output and cleanup evidence
remain historical evidence, not a successful corrected run. No PostgreSQL/Docker
connection, D1 execution, fixture installation, production/schema/ADR change,
commit, push or PR creation occurs in this step.

### Review and onward gate

**Independent PR review is required before another proof execution** because
the reviewed harness's accounting oracle and evidence contract changed. Prepare
that review separately; this step does not create a PR. The correction is ready
for review subject to the recorded offline checks. A safe-group rerun remains
**NO-GO now**, pending review and fresh explicit authorization, with full target
reattestation at execution time. No fresh target state is asserted by offline
checks. Process/prepared execution, D1 operational clearance, D5 full-protocol
feasibility and production B2C-B remain **NO-GO**.

| Exact path                                                  | Change type in this correction step | What changed and why                                                                                                                                                                       |
| ----------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/db/test/metadataPortableD1Support.ts`             | Modified                            | Collects complete scoped statistics, reconciles semantic operation identities across flags, rejects incomplete/ambiguous evidence and emits bounded sanitized raw aggregate frames.        |
| `packages/db/test/metadataPortableD1.safe.d1.ts`            | Modified                            | Uses the shared mandatory oracle and emits full statistics evidence before verdicts in both accounting specimens; preserves exact dispatch/state/atomicity assertions.                     |
| `packages/db/test/metadataPortableD1.unit.test.ts`          | Modified                            | Adds offline regressions for positive attribution and all missing/duplicate/incomplete/filter failure paths.                                                                               |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified                            | Updates current status and appends a separately dated diagnosis, source semantics, uncertainty, validation, accounting impact and review/rerun gates while preserving historical outcomes. |
