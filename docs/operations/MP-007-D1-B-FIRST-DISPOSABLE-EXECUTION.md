# MP-007 D1-B — First disposable PostgreSQL execution preparation

**Current status — 2026-10-27: the single explicitly authorized safe-group rerun
PASS: 43 collected, 43 passed, zero failed/skipped/not run/inconclusive; fixture
cleanup PASS.** Section 14 records the execution and retained statistics. The
historical first run remains **41 PASS / 1 FAIL / 1 NOT RUN**, byte-identical in
its evidence file. No automatic rerun or process/prepared execution occurred.
Section 15 closes the evidence/publication review and prepares a bounded process
plan; that plan has not been executed and publication has not been performed.

Date: 2026-10-26, Europe/Warsaw. The original preparation assessment and first
failed attempt are retained below as history. The latest outcome is in section
14; historical gates/outcomes remain scoped to their original steps. Separate
user authorizations covered infrastructure, read-only verification and each of
the two safe-group attempts. The latest one-shot execution authorization is now
consumed. No process/prepared group or further suite execution is authorized.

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

## 13. Safe-only rerun readiness after PR #39 — 2026-10-27

### Repository and historical evidence

Fetched `origin/main`. `HEAD`, `origin/main` and `FETCH_HEAD` all equal
`7cd04eab727a28a10063d5852566095c47c9ac09`. The GitHub connector independently
confirmed [PR #39](https://github.com/piotrsitarz/Market-Pigeon/pull/39) merged
at 2026-10-27 14:07:38 UTC. The working tree was initially clean; no remaining
uncommitted operational evidence needed reconciliation. The earlier operational
files are now tracked by PR #39.

Corrected support, safe tests, unit tests, launcher, target helpers and preflight
match fetched main. Both accounting specimens call `reportInternal` before
`reconcileInternal`, retain both nesting flags and require `completion.read=1`.
Exact database/role attribution, identity/alias/cardinality/epoch guards and
bounded evidence remain present. Safe config selects only the safe file, one
worker, retry zero and bail one. No harness change or test invocation occurred.

The first execution remains **43 collected / 41 PASS / 1 FAIL / 1 NOT RUN** with
fixture cleanup PASS. Its complete evidence file is byte-identical, SHA-256
`41E335930194AFB8E71D1F618689B8EC05236C79CEF45E1CF00B59B7F79F14B1`.
The new receipt is a separate file:
[`tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json`](../../tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json).
It records source hashes, local inspection diagnostics, sanitized ownership and
preflight receipts, and zero suite launches. No historical outcome was replaced.

### Existing target and independent read-only preflight

| Check                 | Verified result                                                                                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact container       | `f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e`                                                                                                                                        |
| Name / nonce          | `mp-b2ba-d4c57f8212764b36a98d5f65584c4761` / `d4c57f8212764b36a98d5f65584c4761`                                                                                                                           |
| Ownership labels      | `market-pigeon.b2ba` equals nonce; `market-pigeon.purpose=mp007-d1b-safe`                                                                                                                                 |
| Container state       | Running, healthy, restart count zero; same saved immutable image ID                                                                                                                                       |
| Image                 | Existing pinned `postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d`, Linux/amd64                                                                                        |
| Endpoint              | Exactly one published binding: `127.0.0.1:65462` to container 5432; host port 5432 untouched                                                                                                              |
| Manifest              | Same 354-byte private file and hash as the first execution; operator-owned, private ACL inheritance, no unexpected allow rules or reparse points; credentials match Docker identity without printing them |
| Storage / isolation   | Only the owned PGDATA tmpfs, 256 MiB; actual filesystem verified; no bind mount or associated volume; unprivileged bridge, no host PID mode                                                               |
| Limits                | 512 MiB memory and equal memory+swap ceiling, one CPU, 64 PIDs, 16 connections, restart policy `no`                                                                                                       |
| Logging               | `local`, `max-size=1m`, `max-file=1`, `compress=false`                                                                                                                                                    |
| Server                | PostgreSQL 16.11 (`160011`), primary, expected bootstrap database/admin role and PGDATA                                                                                                                   |
| System identifier     | `7701044041030340647`, independently matched between `pg_controldata`, SQL and the user's expected identity                                                                                               |
| Durability            | `synchronous_commit`, `fsync`, `full_page_writes` all `on`                                                                                                                                                |
| Authentication        | SCRAM initialization; all seven HBA rules SCRAM/reject; deliberately incorrect password rejected with SQLSTATE `28P01`                                                                                    |
| Instrumentation       | Only `pg_stat_statements` preloaded, `track=all`, `track_utility=off`, `compute_query_id=on`, no session/local preload                                                                                    |
| Prepared transactions | Disabled (`max_prepared_transactions=0`); zero prepared work cluster-wide                                                                                                                                 |
| Pristine census       | Zero extra databases, zero extra roles, zero other client backends; no D1 fixture database/roles remain                                                                                                   |

The unchanged independent preflight ran **once**, exit zero, 14:54:54–14:54:58 UTC
(15:54:54–15:54:58 Europe/Warsaw), wrapper elapsed **3,434.9734 ms**. It verified
all 22 required settings using **five SELECT dispatches**, with read-only mode
set at connection startup. Its clients closed normally. No DDL, DML, migration,
fixture installation, extension creation, statistics reset, retry, backend signal
or Vitest/proof execution occurred. The script remains SHA-256
`C2E38EC33BFC2C4A83ABA1745BF43E91380EEC1397045B09190B6736462F30CF`.

The added outer PowerShell inspection initially stopped on local command and
representation errors: an unsupported `Split-Path` parameter combination; an
incorrect equality comparison between Docker creation time and the later saved
Docker-run receipt; and a null item counted for an empty mount collection. Each
stopped before SQL. Read-only diagnostics resolved those errors without changing
resource state or the reviewed preflight. Docker creation precedes the saved
receipt by approximately 0.699 seconds. Corrected outer inspection and the
unchanged independent preflight both pass; no target mismatch is being waived.

`Invoke-D1Clean` supplied the established allowlisted environment. No ambient
`PG*`, `DATABASE_URL`, `DIRECT_URL`, RPC credentials, previous `MP_D1_*`,
`NODE_OPTIONS` or `NODE_PATH` reached preflight. No `.env` was read. Every Docker
resource command named this full container ID or its pinned image. No replacement,
restart, stop, removal, daemon change, volume modification or non-owned database
access occurred. Standard bridge networking is not an egress firewall.

### Prepared command — do not execute until explicit rerun approval

From this repository root, with the established `Invoke-D1Clean` helper in
section 3 defined:

```powershell
$targetFile = 'C:\Users\Administrator\AppData\Local\Temp\mp-d1-d4c57f8212764b36a98d5f65584c4761\target.json'
Invoke-D1Clean -Command {
    & pnpm.cmd --filter @market-pigeon/db test:portable-d1 `
        --group safe `
        --target-file $targetFile `
        --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION
}
```

This command was **prepared, not executed**. Do not add process/prepared flags,
enable prepared transactions, bypass attestation, weaken assertions or retry
failed/ambiguous operations. Revalidate target identity, manifest and census at
execution time; this preflight is a point-in-time receipt.

The separately approved attempt must retain complete suite classification,
SQLSTATE evidence, takeover ordering/fencing/stale-authority results,
three-participant atomicity, completion evidence across both flags, exact client
dispatches, all bounded internal statistics frames, runtime/resource measurements
and owned-fixture cleanup receipts. Preserve the original failed run separately.
Missing frames, identity ambiguity, evidence-cap exhaustion, unknown COMMIT or
cleanup uncertainty must stop with an honest failure/inconclusive classification.

**GO for readiness for one separately approved safe-only attempt. Execution is
NOT AUTHORIZED in this step and has not started.** The corrected accounting
oracle and previously skipped six-effect specimen still need runtime validation;
no new proof result or full 94/96-dispatch feasibility is claimed. Restricted
roles will be created and rechecked only during an approved fixture installation.
No cleanup is needed for this read-only step; retain the same container/manifest.
Section 10's ownership-guarded server removal remains a separately authorized act.
D1 operational clearance, full D5 feasibility and production B2C-B remain **NO-GO**.

| Exact path                                                  | Change type in this readiness step | What changed and why                                                                                                                                                  |
| ----------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified                           | Updates current status and appends merge/target/preflight evidence, exact proposed command, local inspection diagnostics and the pending-approval execution boundary. |
| `tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json`      | Added                              | Records the new sanitized readiness receipt and source hashes separately, preserving all historical execution evidence.                                               |

## 14. Single authorized safe-group rerun — 2026-10-27

### Target, authorization and result

The user explicitly authorized exactly one invocation after PR #39. `HEAD`
remained `7cd04eab727a28a10063d5852566095c47c9ac09`; reviewed harness/config/helper
hashes matched before and after execution. The only existing working-tree changes
were section 13's operational report and separate readiness receipt. This step
adds only the execution receipt and updates this report. No harness, production,
schema, migration, accepted B0/ADR, dependency or launcher change occurred.

Fresh outer inspection and independent preflight passed before execution:

- Exact container `f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e`,
  nonce `d4c57f8212764b36a98d5f65584c4761`, ownership/purpose labels, healthy state
  and reviewed image reference/immutable ID matched saved evidence.
- Sole endpoint `127.0.0.1:65462`, PostgreSQL 16.11 (`160011`), system identifier
  `7701044041030340647`; private 354-byte manifest/hash/ACLs unchanged.
- Same tmpfs-only storage and limits: 512 MiB memory and equal memory+swap
  ceiling, one CPU, 64 PIDs, 256 MiB PGDATA tmpfs and 16 PostgreSQL connections.
  No bind/associated volume or host PID/privileged mode; restart policy `no`.
- Durability, SCRAM/HBA and all 22 required settings matched; only
  `pg_stat_statements` preloaded, nested tracking enabled, utilities off, query
  IDs on, bounded local logs with compression explicitly off. Prepared
  transactions remained disabled.
- Fresh independent preflight: exit zero, **2,216.8238 ms**, five read-only
  SELECTs, wrong-password SQLSTATE `28P01`, zero other client backends, extra
  databases, extra roles and prepared transactions. Clients closed normally.

The exact safe-only command in section 13 then ran through `Invoke-D1Clean`.
Its allowlisted environment excluded ambient `PG*`, database/direct/RPC URLs,
`NODE_OPTIONS`, `NODE_PATH` and prior D1 settings; no dotenv or application
singleton selected a target. The launcher and every fixture reattested the owned
target. No process/prepared flags, fault signaling, crash/restart or retry was used.

| Classification                            | Result                                                     |
| ----------------------------------------- | ---------------------------------------------------------- |
| Launcher invocations                      | **1**, exit **0**, normal completion                       |
| Test files                                | **1 passed**                                               |
| Collected / passed                        | **43 / 43**                                                |
| Failed / skipped / not run / inconclusive | **0 / 0 / 0 / 0**                                          |
| Fixture cleanup                           | **PASS**, successful hooks plus independent post-run audit |
| Runtime source changes / automatic reruns | **0 / 0**                                                  |

The retained output is
[`tools/mp007-d1b/safe-rerun-execution-2026-10-27.json`](../../tools/mp007-d1b/safe-rerun-execution-2026-10-27.json).
It includes all sanitized output, per-case timing/classification, source hashes,
fresh target/preflight receipts, full accounting frames, derived summaries,
resource observations and cleanup audit. Capture was **47,760 UTF-8 bytes**, no
overflow, zero credential redactions needed. Output SHA-256 is
`DC356B144C82646FB919DF65B12F9FE32F6E1697BB8B70178BC835F1FD6854E0`.

### PD1-12/18 and exact completion evidence

Both accounting specimens passed. All **22 statistics frames** were retained
with complete part indexes, row counts, scope and epochs. Independent offline
reconstruction of each before/after delta exactly matched the emitted delta,
including integer calls/rows/WAL and execution time. All 28 evidence events total
39,044 bytes; the largest is 3,368 bytes, within unchanged 4 KiB/event,
64-event/64 KiB cumulative bounds. No missing/duplicate/ambiguous record was
accepted and no statistics reset or cap increase was used.

| Specimen                      | Database / owner OID | Before / after / delta rows | Named identities / calls | Statement / row calls | Internal WAL sum | Internal execution-time sum |
| ----------------------------- | -------------------- | --------------------------- | ------------------------ | --------------------- | ---------------- | --------------------------- |
| PD1-12/18 claim               | `24440` / `24472`    | 4 / 33 / 30                 | **15 / 20**              | **3 / 3**             | **3,279 bytes**  | **1.771501 ms**             |
| PD1-18 six-effect observation | `24537` / `24569`    | 30 / 33 / 21                | **10 / 20**              | **6 / 6**             | **10,227 bytes** | **7.212427 ms**             |

These are attributed semantic SQL aggregates, not counts of domain rows,
physical CPU, exhaustive trigger events or whole-suite exclusive WAL/latency.
Unclassified top-level caller/observer rows remain in the raw frames. The full
delta has 40 SQL calls for claim and 37 for observation, including parent/nested
and observer work; those totals are not client dispatches and cannot be summed
as exclusive physical work.

Exact `completion.read` records:

| Field                              | Claim                                           | Six-effect observation |
| ---------------------------------- | ----------------------------------------------- | ---------------------- |
| Query ID                           | `-2394757499116464382`                          | `-4709040670534190113` |
| Database / owner role              | `24440` / `24472`                               | `24537` / `24569`      |
| `toplevel`                         | **true**                                        | **true**               |
| Before calls                       | No entry in the new fixture's baseline snapshot | **1**                  |
| After calls                        | **1**                                           | **2**                  |
| Delta calls / SQL rows / WAL bytes | **1 / 1 / 0**                                   | **1 / 1 / 0**          |
| Delta execution time               | **0.007601 ms**                                 | **0.018402 ms**        |

Both nesting values were collected; no matching `completion.read` row with
`toplevel=false` appears in these snapshots. That absence is not used as a zero
work estimate or fallback success: each oracle requires the positive, uniquely
attributed completion delta above. Other required semantic operations are nested.
Applying the old filter to either retained semantic delta would discard its
completion entry and leave only 19 calls. This run therefore demonstrates the
filter failure mechanism on the newly measured specimens. It does **not** recover
or retroactively prove the flag of the discarded historical first-run row.

Both specimens kept the same statistics epoch
`2026-10-26 18:24:01.608748+00`, with `dealloc=0` before and after. Scope and
operation/query identities remained stable; all named work belonged to the exact
private owner. Claim admission identity ran twice, all other one-call primitives
ran once, and every expected observation primitive, including completion, ran once.
No accounting discrepancy or unexpected PostgreSQL defect surfaced in this batch.

### Fencing, SQLSTATE and atomicity evidence

All relevant cases passed their unchanged assertions:

- A database-observed blocking barrier established that the old control lock
  delayed takeover. The uncommitted probe was invisible. Old COMMIT retained one
  probe; rollback retained none. The commit-schedule replacement had one rejected
  dispatch; the rollback-schedule replacement acknowledged all eight dispatches.
- Takeover generation advanced before stale reconnect. Stale/forged/expired
  authority, direct DML, role escalation and restricted raw-SQL paths were denied,
  with no unexpected protected effect committed in the asserted schedules.
- An earlier SERIALIZABLE snapshot rejected the write guard after takeover.
  One/three participant effects and checkpoint committed together. Last-CAS
  failure left all three probes and prior checkpoint unchanged; fourth-member
  and truncated recovery sets were rejected.
- Missing checkpoint, forced constraint timing, post-checkpoint DML, asynchronous
  durability, duplicate guard/savepoint, statement/row bounds and control-state
  absence/exhaustion cases passed. Installation checked restricted roles, private
  ownership, grants/search paths, memberships and all four guards before bodies.
- The six-effect observation completed with six probes, control revision **23**,
  exact 39-dispatch I/S/C/O ledger and the 20-call internal plan above.

| SQLSTATE evidence                  | Basis and limit                                                                                                                                                  |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `28P01`                            | Direct current preflight and post-run authentication rejection receipts                                                                                          |
| `42501`                            | Passed exact catalog/raw SQL/role/DDL privilege-denial assertions                                                                                                |
| `40001`                            | Passed exact earlier-SERIALIZABLE-snapshot guard rejection assertion                                                                                             |
| `P0001`                            | Passed exact authority, checkpoint, durability, scope and bound denial assertions                                                                                |
| `P0002`                            | Passed exact missing-control assertion                                                                                                                           |
| `P0001` or `22P02`                 | Savepoint case passed its allowed-state regex; exact member was not emitted                                                                                      |
| Commit-schedule takeover rejection | One rejected dispatch measured; exact SQLSTATE not emitted. Reviewed case permits serialization/lock/timeout/deadline rejection; no specific member is invented. |

Expected SQLSTATE evidence other than the direct authentication receipts is
through successful assertions in the unchanged suite. No unexpected SQL
error or unknown COMMIT surfaced. All emitted ledgers show zero unresolved
operations; complete final traces for every invocation were not emitted.

### Dispatch, runtime and resource measurements

| Emitted ledger specimen            | Reserved SQL | Delegated / acknowledged / rejected | Attempts |
| ---------------------------------- | ------------ | ----------------------------------- | -------- |
| Old transaction, commit schedule   | 48           | 16 / 16 / 0                         | 2        |
| Replacement, commit schedule       | 32           | 6 / 5 / 1                           | 1        |
| Old transaction, rollback schedule | 48           | 14 / 14 / 0                         | 2        |
| Replacement, rollback schedule     | 32           | 8 / 8 / 0                           | 1        |
| One-participant claim              | 48           | 18 / 18 / 0                         | 2        |
| Three-participant claim            | 48           | 22 / 22 / 0                         | 2        |
| PD1-12/18 accounting claim         | 24           | **22 / 22 / 0**                     | 2        |
| Six-effect I/S/C/O probe           | 42           | **39 / 39 / 0**                     | 3        |

The exact 22-ID client sequence assertion passed. These eight snapshots total
145 delegated, 144 acknowledged, one rejected and zero unresolved dispatches
**within emitted snapshots only**. Some precede teardown. They are not total-suite
SQL, final per-invocation ledgers or full ACQUIRE/RECOVER protocol measurements.
At report time, claim fixture/observer dispatches were 39/7 and observation
fixture/observer dispatches 39/6; both had zero cleanup dispatches at that point.
Final per-fixture cleanup SQL totals were not emitted.

Execution ran **15:20:52.811–15:21:36.344 UTC** (16:20:52–16:21:36 Europe/Warsaw).
Wrapper elapsed **43,520.9471 ms**, including startup/close but excluding external
preflight/resource sampling. Vitest reported **40.59 s total**, **39.92 s** tests/
hooks (file report 39,917 ms). Reported case times ranged **768–1,388 ms**.
Maximum setup, cleanup, processing and ordinary values in emitted ledgers were
40.7323, 3.0122, 112.2470 and 141.5523 ms respectively; these are not whole-suite
totals or proof of complete selected-profile feasibility.

| Docker observation                           | Memory              | CPU sample | PIDs |
| -------------------------------------------- | ------------------- | ---------- | ---- |
| Before run                                   | 103.3 MiB / 512 MiB | 8.18%      | 6    |
| During run                                   | 111.4 MiB / 512 MiB | 26.96%     | 8    |
| Post-run, during independent read-only audit | 104 MiB / 512 MiB   | 25.45%     | 7    |

These are snapshots, **not peaks**; 111.4 MiB is only the highest sampled memory.
The last sample overlaps the audit's own connection. Hardware CPU time, peak
resources and physical whole-protocol WAL/I/O remain unmeasured. Configured
resource/time/SQL/evidence limits were unchanged.

### Cleanup, historical preservation and onward decision

All cleanup hooks passed. Independent post-run read-only audit passed in
**1,913.9652 ms**, exit zero: same exact target/system identity and configuration,
zero extra databases/roles, zero other clients and zero prepared work. Its five
SELECTs are separate observation, not hidden proof dispatches. Fixture databases
and roles are absent, so their tables/functions are absent; no forced cleanup or
backend signaling occurred. The same owned disposable container and private
manifest remain. No server stop/removal was attempted. The previously recorded
empty first-attempt directory was not re-inspected or removed in this step.

Before/during/after Docker inventory metadata confirmed the eight non-owned
container IDs/names/states unchanged. No non-owned database or volume, host port
5432, Neon staging or production was accessed. No Docker resource was provisioned,
restarted, stopped or removed. No process/prepared group, fault experiment,
deployment, commit, push, PR creation or merge occurred.

The original evidence file remains SHA-256
`41E335930194AFB8E71D1F618689B8EC05236C79CEF45E1CF00B59B7F79F14B1`, retaining
**41 PASS / 1 FAIL / 1 NOT RUN**, its output and cleanup receipts exactly. The
section 13 readiness receipt also remains unchanged. This second-run PASS does
not replace either historical snapshot.

**Safe-group gate: PASS. GO to plan/review the next bounded proof stage; NO-GO
for another execution under this consumed one-shot authorization.** Any next
stage needs its own scoped authorization and preflight. Process/prepared,
PD1-11 expiry-after-lock, PD1-14 U/B_read, full B0 recovery and complete
selected-profile traces remain outstanding. Full 94/96 ACQUIRE, D1 operational
clearance, full D5 feasibility and production B2C-B remain **NO-GO**.

| Exact path                                                  | Change type in this execution step | What changed and why                                                                                                                                                                                     |
| ----------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified                           | Updates latest status and records the single authorized safe rerun, exact accounting/fencing evidence, measurement limits, cleanup and remaining stage gates while preserving historical outcomes.       |
| `tools/mp007-d1b/safe-rerun-execution-2026-10-27.json`      | Added                              | Preserves the separately authorized run's complete sanitized output, classification, raw statistics and source/target/integrity/cleanup evidence without overwriting the first run or readiness receipt. |

## 15. Safe proof closure, proposed evidence PR and process readiness — 2026-10-27

### Safe evidence integrity and publication decision

**Safe-group evidence closure: PASS. Publication safety: GO for the exact scope
below.** This is closure of the bounded safe experiment, not full-protocol D1,
D5 or production acceptance. No test, proof child, PostgreSQL connection, process
signal or infrastructure operation occurred during this review.

Rechecked the retained receipts against baseline
`7cd04eab727a28a10063d5852566095c47c9ac09`, exact container
`f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e`, nonce
`d4c57f8212764b36a98d5f65584c4761`, endpoint `127.0.0.1:65462` and system ID
`7701044041030340647`. Confirmed one invocation, 43/43 PASS, zero failed/skipped/
not run/inconclusive, complete 22-frame accounting, exact positive completion
deltas, stable database/role attribution and cleanup PASS. Reconstructed raw
before/after deltas again and verified output bytes/hash and reviewed source
hashes. Client counts remain the scoped measurements in section 14, not full-suite
SQL or full selected-profile accounting.

Protected evidence files remain byte-identical:

| File                                                                    | SHA-256                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `tools/mp007-d1b/provisioning-evidence.json` — historical first failure | `41E335930194AFB8E71D1F618689B8EC05236C79CEF45E1CF00B59B7F79F14B1` |
| `tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json`                  | `0351A5D84F2196637A65B513A3D3BFFD514F84AEB804C5FEE2A9CFB50B7C0C5B` |
| `tools/mp007-d1b/safe-rerun-execution-2026-10-27.json`                  | `A4468CC00DAE97906384F148AA4616A26B7F9435100B9F39FB39EAD76E6B91FA` |

Publication review covered the three proposed files and the already tracked
historical receipt. Read the existing private manifest only in memory to compare
its actual credential against the artifacts; never printed or copied its
contents. Confirmed its hash remains the recorded value. Found zero actual
bootstrap-secret matches, structured password/secret/capability fields,
48-hex password-shaped tokens, private database/RPC connection URLs, URL userinfo
or unexplained 64-hex values. All 64-hex values resolve to container/image
identities or recorded integrity/source digests. Reviewed aggregate output has
no live authority tuple or request/configuration payload. Synthetic SQL/test
names, role names, provenance UUIDs and generations are not reusable capabilities.

Non-secret operational metadata remains deliberately visible: disposable-target
IDs, local paths including the manifest path, manifest/content/source hashes,
role/database OIDs, timestamps and container inventory metadata already described
in the report. No private `target.json`, real password, raw Docker environment,
connection configuration, `.env` or IPC capability transfer belongs in the PR.
Tracked-file review found no private target manifest or real `.env` included;
`.env.example` is an existing template outside this PR's scope. The first failed
run remains **41 PASS / 1 FAIL / 1 NOT RUN**, not a rewritten success.

### Exact proposed PR — prepared only

- Branch: `docs/mp-007-d1b-safe-proof-results` (proposed, not created).
- Commit: `docs(mp-007): record portable D1 safe proof results`.
- PR title: `docs(mp-007): record verified D1 safe-group evidence`.

| Exact path                                                  | Proposed PR change | Purpose                                                                                                                                              |
| ----------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified           | Records independent readiness, the single successful safe rerun, publication audit and bounded next-stage plan while preserving historical outcomes. |
| `tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json`      | Added              | Preserves the sanitized pre-authorization readiness snapshot separately.                                                                             |
| `tools/mp007-d1b/safe-rerun-execution-2026-10-27.json`      | Added              | Preserves complete sanitized run output, accounting, source/target integrity, measurements and cleanup receipts.                                     |

No other file is proposed. The historical `provisioning-evidence.json`, verifier,
all harness/config/source files, production/schema/migrations, B0/ADRs and lockfile
are excluded from changes. The two new receipts must be committed as reviewed,
without editing their historical snapshots. No file was staged, branch created,
commit made, pushed or PR opened in this step.

Proposed PR description:

> Records the single authorized Portable D1 safe rerun on PR #39's baseline:
> 43/43 PASS, 22 complete accounting frames, both required completion deltas and
> successful owned-fixture cleanup. Preserves the first 41 PASS / 1 FAIL / 1 NOT
> RUN result unchanged. Includes sanitized evidence, scoped SQL/time/resource
> measurements and the next bounded process plan. Wire-level loss, crash-boundary
> schedules, full D1/D5 and production B2C-B remain unproved.
>
> Validation: retained-output hash/byte checks, full frame/delta reconstruction,
> source/history hashes, publication secret audit, formatting and diff checks.
> The prior runtime result is retained evidence; no suite was rerun for closure.

### Existing process-group coverage and limits

Reviewed `metadataPortableD1.process.d1.ts`, `metadataPortableD1Child.ts`, launcher,
group config, callback delivery path, connection/resource reservation and teardown.
Static group size is **four cases**. Expected counts below are source contracts,
not new runtime observations.

| Case                          | Existing schedule and required positive evidence                                                                                                                                                                                                                                                          | Limit of the claim                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PD1-04 admission delivery     | Real admission COMMIT returns to `pg`, then the owner-delivery callback throws. No capability is published, trace remains eight IDs, ledger marks one unresolved owner outcome, observer sees durable INTENT and no probe. Close old owner, then new RECOVER preserves intent and increments generation.  | Same host/controller test process, fresh Invocation object; post-driver callback withholding, not wire-level COMMIT loss or a crash.                                          |
| PD1-03 probe delivery         | Real guarded C COMMIT, then owner callback throws. Observer sees one probe and C checkpoint. After closing old owner, RECOVER preserves intent/probes and dispatches no C replay.                                                                                                                         | Server-acknowledged COMMIT with simulated lost owner delivery; not an unresolved server-side COMMIT or full domain recovery.                                                  |
| PD1-05 surviving stale worker | One independent worker child positively opens old O authority, rolls back and closes before READY. Parent closes old owner, commits takeover, then RELEASE permits reconnect. Old capability must receive `P0001`; exact eight-ID adversary trace, unchanged probes and real exit code zero are required. | Deliberate adversarial reconnect with old authority; not a productive retry or parent-controller crash.                                                                       |
| PD1-15 fresh controllers      | Three sequential fresh Node controller processes: N=1 ACQUIRE/claim, RECOVER/recover, ACQUIRE/admit. Preserve intent/origin through recovery, advance generation, use a new intent on new acquisition, preserve probe provenance and require each real zero exit.                                         | Each prior child heap is gone; parent fixture/credentials and comparison receipts survive. Cooperative exits, one participant, not a whole-system memory-loss/crash schedule. |

The first two cases must be described as **owner-delivery fault simulations**.
`Invocation.executeQuery` awaits `Connection.query` before invoking the optional
delivery callback; they intentionally know server COMMIT succeeded through later
control/probe observation. No exit status is used to infer rollback. Genuine
wire-level acknowledgment loss, abrupt crash at a transaction boundary and full
crash recovery remain pending and must not be presented as measured by this group.

### IPC ordering, exit evidence and cleanup permission

Parent creates each proof child directly with the current Node executable and
reviewed module path, no shell/detach, hidden window, ignored stdout/stderr and
one private IPC channel. The child environment is allowlisted; request/init
payloads carry only the needed fixture credentials (worker only for stale;
worker plus admission for controller), never bootstrap/admin credentials. Old
authority is transferred only for the stale adversary. These live IPC payloads
must never be logged or exported.

`ChildExchange` rejects missing, malformed, oversized, duplicate and out-of-order
messages. Stale progression must be initial → READY → parent RELEASE → exact
denial result. Controller results need matching generation/intent/origin shape,
the exact bounded ledger, no rejected/unresolved work and budget compliance.
`result()` additionally awaits the actual Node `exit` event and requires code
zero with no launch/message error. A result message, successful signal send,
spawn failure or bare `close` event cannot supply success. The existing group
asserts these receipts but does **not** print per-child PID/exit/IPC or ledger
events; future publication can claim passed source assertions, not raw exit
telemetry it did not capture. Separately reviewed test-only instrumentation is
needed if a later objective requires independently exported per-child receipts.

Cleanup flag is mandatory: `--terminate-owned-children yes`. It authorizes the
existing fallback against **only ChildProcess handles returned by this launch**:
SIGTERM, await actual exit up to 500 ms, then SIGKILL and await up to 500 ms.
Confirmed forced cleanup still throws `D1_CHILD_FORCED_CLEANUP`; uncertain exit
throws/stays uncertain and blocks a passing suite. No process-name/PID-pattern
cleanup, arbitrary process-tree kill, PostgreSQL backend termination, server
restart or container removal is permitted. On this Windows host, SIGTERM is
not a promise of cooperative shutdown: Node documents forceful termination for
these supported signals. Normal test exits are cooperative; fallback killing is
failure cleanup, not positive crash-proof evidence.
[Node v24.15.0 child-process contract](https://github.com/nodejs/node/blob/v24.15.0/doc/api/child_process.md#subprocesskillsignal).

### Bounded future execution plan — not authorized or executed here

1. Use the same exact container, nonce, endpoint, system ID and unchanged private
   manifest. Its last successful audit was section 14's cleanup receipt; this
   review makes no fresh live PostgreSQL-state claim. Existing PG16.11 settings,
   disabled prepared transactions and limits support all four process cases
   **without modifying or recreating infrastructure**. Keep the original purpose
   label; changing the CLI group does not change ownership. Reuse is conditional
   on fresh verification immediately before an approved execution.
2. Obtain a separate one-invocation authorization covering process-group fixture
   DDL/DML, the four schedules, four explicit proof-child spawns on a successful
   batch (one stale child plus three sequential controllers), and exact owned-child
   termination fallback if needed. A spawn-only or no-termination approval cannot
   satisfy this launcher's interlock. No prepared/backend/server signaling scope.
3. Recheck HEAD and reviewed harness/child hashes, known operational-only changes,
   manifest identity/privacy/hash, exact Docker image/labels/mounts/limits/port and
   server/system ID. Run the unchanged independent read-only preflight with the
   clean helper. Require zero non-owned clients, extra databases/roles/prepared
   work; SCRAM/durability/instrumentation and `max_prepared_transactions=0`. Stop
   on any mismatch or incomplete check; never replace the container automatically.
4. Record separate sanitized execution evidence and a durable one-attempt marker.
   Run the exact command below once, through `Invoke-D1Clean`. One Vitest worker,
   no file parallelism, retry zero and bail one remain unchanged. Never run safe
   again or prepared as part of this batch. Current source hashes must match
   reviewed main; do not patch the harness to rescue a failure.
5. For normal case completion, require the four cases to pass their database,
   IPC/trace/ledger and real-exit assertions. In the two intentional callback-loss
   schedules, stop the old owner with no handoff/replay and require conclusive
   durable control/probe classification before the separately constructed RECOVER
   invocation. Unexpected unknown COMMIT, ambiguous state, IPC failure, missing
   exit, forced cleanup or any budget/ownership violation means FAIL/INCONCLUSIVE;
   no automatic retry, signal escalation beyond owned fallback or invented PASS.
6. Let reviewed hooks close known children/connections and clean only their owned
   fixture. No forced database DROP or backend killing: fixture teardown checks
   no backend/prepared work before its ordinary owned DROP. Require successful
   hooks plus independent post-run read-only preflight/census. On uncertainty,
   retain the disposable target and report exact remaining owned resources;
   perform no additional destructive cleanup. Preserve the safe/first-run files.

Proposed future command, with section 3's helper and the existing `$targetFile`:

```powershell
Invoke-D1Clean -Command {
    & pnpm.cmd --filter @market-pigeon/db test:portable-d1 `
        --group process `
        --target-file $targetFile `
        --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION `
        --terminate-owned-children yes
}
```

Do not add `--resolve-owned-prepared`, select a second group or start the child
entry point directly. This command is a plan, not authorization to execute.

The infrastructure limits below apply to the **PostgreSQL container**, not the
host Node launcher/controllers. Explicit proof children are host processes, one
active at a time on the normal schedule. Their count, time, IPC and SQL work are
bounded, but the existing spawn has no dedicated host CPU/memory limit or explicit
child heap cap. Host CPU/memory and dependency helper processes were not measured by
the safe run's Docker samples. Do not claim the container's 512 MiB/one-CPU/64-PID
limits cover them. Any requirement for hard host-process limits or exported host
resource/exit telemetry needs separate reviewed controls/measurement before that
stronger proof can receive GO; this evidence PR does not add those controls.

| Bound                  | Existing contract, unchanged                                                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Infrastructure         | 512 MiB/no additional swap; one CPU; 64 PIDs; 256 MiB tmpfs; PostgreSQL connections 16; no persistent volume                                                                                                       |
| Invocation             | SQL 96, attempts 6, ordinary 20 s, terminal 5 s, run 210 s; existing phase/setup/cleanup/processing allocations apply                                                                                              |
| Fixture                | 10 s case deadline; SQL 256 with 64 retained for cleanup; eight parent/child connection slots; no refund just because a child exited                                                                               |
| Child budgets          | Stale: reserve 9, expected adversary trace 8. N=1 controller claim: reserve/delegate 20/18; recover 19/17; admit 9/8. Three controllers reserve 48, delegate 43 as asserted contracts, not measurements.           |
| Connection reservation | Each child reserves two slots permanently for its fixture. Three controllers plus parent admin/observer consume the conservative eight-slot allowance even though children run sequentially.                       |
| Child deadlines        | Parent timer bounded by remaining 10 s fixture time; READY/result waits 3 s, exit wait 1 s; child has 8 s cancellation timer, 3 s init/release bounds and 500 ms connection/query bounds. No added time allowance. |
| IPC/capture            | Validated request 16 KiB, init envelope 20,000 bytes, result/message 8 KiB. Keep bounded sanitized capture; never dump raw IPC or credentials.                                                                     |

No new infrastructure or code fix is identified as necessary for the **existing
four-case cooperative/delivery-simulation group**. Remaining execution gates are
fresh live preflight and explicit spawn/owned-termination authorization. Evidence
limitations must be accepted explicitly: no wire-level loss, abrupt-crash proof,
full memory loss of the supervisor, N=3 process recovery, or exported per-child
telemetry is supplied by this harness. No completeness claim may be added later
based on the group name alone.

**Process readiness: conditional GO for exactly the existing four cases after
separate scoped authorization and fresh preflight. Execution remains NO-GO now.**
Actual crash/wire-loss experiments require their own design, reviewed test changes
and authorization; no such change is included in the proposed evidence PR.
D1 operational clearance, full D5 feasibility and production B2C-B remain **NO-GO**.

| Exact path                                                  | Change type in this closure/readiness step | What changed and why                                                                                                                                                |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/operations/MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md` | Modified                                   | Records evidence/publication integrity, exact three-file proposed PR and a source-reviewed bounded process plan with honest coverage and permission/cleanup limits. |

Both pending JSON receipts and the tracked first-run evidence were reviewed,
not modified in this step. No staging/commit/push/PR, process/prepared/safe suite,
proof child, database connection, process termination or infrastructure change
was performed for this closure/readiness review.
