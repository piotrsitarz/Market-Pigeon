# MP-007 D1-D — Prepared PostgreSQL provisioning preparation

Updated: 2026-10-31, Europe/Warsaw. Initial inspection: 2026-10-28.
**Current disposition: D1-D target retired and excluded from reuse.** The
evidence-preserving incident is closed without acknowledged rollback, verified
recovery or fixture cleanup. Latest recorded Docker evidence shows the tmpfs
target exited with code 255 and lost its endpoint; current SQL state is unattested.
No restart, replacement, recovery or cleanup is authorized by this document.

See [retirement and test-only oracle repair](MP-007-D1-D-RETIRED-TARGET-AND-ORACLE-REPAIR.md)
for the exact historical tuple, offline correction, unproved requirements and
fresh independently owned target gates. The old recovery plan's conditional GO
is superseded for this retired target. The accepted historical inventory baseline
is unchanged. PD1-08 remains INCONCLUSIVE; D1, full D5 and production B2C-B remain
NO-GO.

## Historical execution status — superseded by retirement

The following dated findings describe the original running environment and are
preserved as history. They do not establish current prepared-state retention,
server availability or permission to reuse the target.

**One PD1-08 invocation completed: INCONCLUSIVE; prepared work remains retained.**

Read-only [lock reconciliation](MP-007-D1-D-PREPARED-LOCK-RECONCILIATION.md) now
confirms a false-negative fixed-VXID join in the oracle and the retained control
relation lock. The [exact-tuple recovery plan](MP-007-D1-D-EXACT-TUPLE-RECOVERY-PLAN.md)
is ready for separate authorization with fresh gates; its cleanup phase is
separately conditional. No recovery or harness correction has been executed.

**Current readiness: NO-GO for rerun, resolution or destructive cleanup without
separate review and recovery authorization.** The separately authorized prepared
group ran once after a fresh independent preflight PASS. Its lock-attribution
barrier failed; PREPARE was acknowledged, but owned rollback and fresh recovery
were not reached. The exact container retains one prepared transaction, its
fixture database and three roles. No peer clients remain. Historical Docker
resources matched the accepted baseline before and after the run. See the
[single-execution report](MP-007-D1-D-FIRST-PREPARED-EXECUTION.md) for the exact
tuple, failure evidence and recovery gate. No retry, manual resolution, forced
cleanup or Docker lifecycle action occurred. Earlier dated gates below are
historical and superseded by this result.
D1 operational clearance, full D5
feasibility and production B2C-B remain **NO-GO**. COMMIT PREPARED is outside
the rollback-only specimen. No architectural deviation is proposed.

## Verified baseline and reviewed implementation

An authorized `git fetch origin main` succeeded, including a fresh fetch on
2026-10-30. `HEAD`, `origin/main` and
`FETCH_HEAD` equal `892308907839c1264a860be86cfe0ff24dadf792`. The initial checkout
was clean. The GitHub connector independently confirmed [PR #42](https://github.com/piotrsitarz/Market-Pigeon/pull/42)
merged at 2026-10-28 18:57:13 Europe/Warsaw with that merge SHA. Its actual six-file
merge was inspected, including support code, prepared test, offline regressions,
typed verifier and verifier entry point. No checkout/reset or global Git setting
was needed; Git used a per-command safe-directory exception.

Review scope: PRODUCT.md, ROADMAP.md, tasks/MP-007.md, accepted stack/resource
boundaries, the [portable D1 design](../architecture/MP-007B2C-B-PORTABLE-D1-DESIGN.md),
the D1-A launcher/config/support and Docker boundary, the [existing disposable
runbook](MP-007-D1-B-FIRST-DISPOSABLE-EXECUTION.md), retained D1-B and D1-C evidence,
and [D1-D hardening](MP-007-D1-D-PREPARED-HARDENING.md). No full architecture
research or runtime proof was repeated.

Retained evidence establishes D1-B safe **43/43 PASS** and D1-C process **4/4
PASS**, with their recorded fixture cleanup. These are historical runs on the
safe-purpose target, before D1-D changed support code. They do not verify the
merged prepared path. The hardening record reports 290 offline tests passed;
none were rerun here. In particular, do not run default tests: the historical
process-lifecycle unit suite can launch and terminate child processes.

PD1-08 and its support implement the following static contracts:

| Requirement              | Merged implementation inspected                                                                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Exact prepared identity  | Capture originating PID, worker, database and full xid before PREPARE; compare low 32 bits with catalog xid; retain exact GID/owner/database/xid/microsecond UTC timestamp.                                                                                        |
| Complete prepared census | Preflight counts all `pg_catalog.pg_prepared_xacts`; runtime selects all databases with `ORDER BY gid LIMIT 2`. With exactly one configured slot, a second row is a refusal, not truncation accepted as complete. Required row count/types/identity must validate. |
| Attributed blocking      | Original backend absent; expected admission role/database/query waiting on a lock; exactly one blocker PID 0; prepared exclusive xid lock, conflicting waiter shared xid lock, and prepared virtual-transaction relation lock on `mp_d1.execution_control`.        |
| No takeover              | Only `D1_SQL_55P03` or `D1_SQL_57014`, exact six-command admission prefix ending in rejected `S.read`, no capability, absent waiter backend, and unchanged durable state establish denial. `D1_DEADLINE` alone is INCONCLUSIVE.                                    |
| Owned rollback only      | Recheck original complete tuple against global census immediately before the single ROLLBACK PREPARED; require server command acknowledgment and empty global census afterward. Resolution uses the fixture database.                                              |
| Durable rollback         | Probe effects absent and complete control state, revision, checkpoint and manifest equal the pre-PREPARE state.                                                                                                                                                    |
| Fresh recovery           | New generation/revision and run/secret, preserved intent/origin/manifest/checkpoint, RECOVERING state and RECOVER profile; actually begin, guard and roll back fresh recovery work.                                                                                |
| Accounting/cleanup       | Final invocation traces/ledgers and fixture charges exported; nine cleanup statements and 38 invocation dispatches required; all fixture SQL acknowledged; no remaining fixture connections/database/roles or cluster-wide prepared work.                          |

Unknown PREPARE/rollback outcomes latch uncertainty. No automatic resolution,
retry, forced database drop, backend termination or container cleanup is added.
Admission takes the control lock before its global prepared-work check and
rechecks in rotation. This is an exclusively owned test cluster, not coordination
against a concurrent privileged administrator.

The dedicated [verifier](../../packages/db/test/metadataPortableD1PreparedVerifier.ts)
requires D1-D purpose and **exactly** `max_prepared_transactions=1`; `0`, `2`,
missing values and noncanonical strings are refused. It verifies local Docker
ownership/storage, resource/log settings, actual PG16 binary/tmpfs, SQL primary
identity and system identifier against `pg_controldata`, SCRAM/reject HBA rules,
wrong-password SQLSTATE 28P01, no peer clients, pristine databases/roles and an
empty global prepared census. Its connection starts read-only and dispatches
five SELECTs, checking 22 settings. It installs nothing.

Important boundary: the verifier does not establish fresh creation or check
manifest ACLs. Its common Docker check allows bounded postgres command arguments
rather than comparing the complete proposed command, and does not independently
pin the actual image ID. The outer checks below supply these controls and reject
native manifests before invoking it. A PASS is target preflight, not proof PASS.
Actual catalog permissions, prepared lock representation, command tags, timeout
ordering, statistics, timings and cleanup remain runtime-unverified. In
particular, the server rejection competes with the existing 500 ms client
deadline; do not enlarge limits to manufacture a result.

## Read-only Docker inventory

The following table preserves the October 28 observation as history. An October
30 read-only retry initially found the pipe unavailable. Later read-only recovery
inspection and reconciliation confirmed a daemon startup at
`2026-10-30T19:09:52.819381100Z`. No agent started or repaired Docker. The accepted
current inventory and changed runtime state are recorded below; do not use this
historical running/port table as a current-state assertion.

Observed Docker Desktop 4.55.0, client/engine 29.1.3, API 1.52, Linux/amd64.
Verified endpoint: `npipe:////./pipe/dockerDesktopLinuxEngine`.
Engine ID: `26787845-28d5-4818-bce1-63754faad996`; 12 CPUs and 16,657,121,280
configured memory bytes, with memory/swap/PID/CPU-quota controls supported.
Configured capacity is not currently free capacity or a peak measurement.

| Existing container                         | Full ID                                                            | State / published port            |
| ------------------------------------------ | ------------------------------------------------------------------ | --------------------------------- |
| `mp-b2ba-d4c57f8212764b36a98d5f65584c4761` | `f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e` | running, healthy; 127.0.0.1:65462 |
| `market_pigeon-postgres-1`                 | `140c34ce792149c6fc7f3dab1ebf915a3663fa8a0f804232dae1ac62f72ab1be` | running, healthy; 127.0.0.1:5432  |
| `market-pigeon-postgres`                   | `d8a1eb51dcbd2dd51fe216d7810df1679f750f0f78ba873240d23e698b4a5ebe` | exited                            |
| `eco-postgres`                             | `6e93503baf4ff62998f29961b7ceac7e20c7f831111b59ac65d63f5577dbe981` | exited                            |
| `odoo-odoo-1`                              | `676c1761e8634ecbc61488a21fc43599079a2747f36780834ff1dbfd3a87f183` | exited                            |
| `odoo-db-1`                                | `7a4292a29de62435bd699470d47215e2cb2e3a7639c1188b85e57112f94c2832` | exited                            |
| `multi-container-app-todo-app-1`           | `995149cd8cecf9c74b25100b0501a8a02bef464f54b6fc4e23aadb478440c329` | exited                            |
| `multi-container-app-todo-database-1`      | `8ecb4dd60ad372e5eb20f0753e008381343a298c1e8a39eebaff69ffdb503f27` | exited                            |
| `welcome-to-docker`                        | `1ae3a23d41e57d79ff6e349c60338a03bbae2694a29e38a10ead1b5c14b45959` | exited                            |

Also present: ten local volumes (six anonymous plus
`market-pigeon-pgdata`, `market_pigeon_market_pigeon_postgres_data`,
`odoo_odoo-data`, `odoo_odoo-db`) and six networks (`bridge`, `host`, `none`,
`market_pigeon_default`, `odoo_default`, `multi-container-app_default`).
All are protected non-owned resources for this operation, including unused ones.

The existing safe/process target has purpose `mp007-d1b-safe`, restart count 0,
creation timestamp `2026-10-26T18:24:00.446240946Z`, and start timestamp
`2026-10-26T18:24:00.534515697Z`. Its command specifies prepared slots **0**;
its current database state was not queried. Do not change it to slots 1. Its
tmpfs/resource/logging configuration already matches the earlier recipe and must
remain unchanged. Do not read or reuse its private manifest or credentials.

The reviewed image is cached:

```text
postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d
```

Inspected image ID is the same `sha256:...`; OS/architecture linux/amd64;
entrypoint `["docker-entrypoint.sh"]`, default command `["postgres"]`.
The image declares `/var/lib/postgresql/data` as a volume; the explicit tmpfs
override must prevent a persistent/anonymous data volume. No image was pulled
or executed here. The new server minor version/system identifier remain unknown.

## Accepted normalized planning baseline — 2026-10-30

The user explicitly accepted the reconciled inventory for planning:

```text
c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738
```

[accepted-inventory-2026-10-30.json](../../tools/mp007-d1d/accepted-inventory-2026-10-30.json)
preserves the exact original sanitized snapshot, accepted hash, source/date,
retained proof-artifact hashes and lifecycle timestamps. Re-serialization with
the operator helper reproduces that hash exactly. The original capture retained
its date and elapsed duration, not an absolute capture timestamp; the record
explicitly leaves that timestamp unknown. No later observation is substituted.

The current planning inventory has the same nine container IDs, ten volume names
and six network names. The D1-B/D1-C target is **exited**, exit 255, finishing at
`2026-10-30T19:09:52.9377446Z`; port 65462 is no longer published. Its ownership,
image and prescribed resource configuration remain separately attributable, but
its tmpfs database is retired from reuse. The ordinary Compose PostgreSQL
container restarted and remains running on loopback port 5432. The current bridge
ID is `2753f603f6f1cc1f6f88e6a592f9a9472bd751dfa6b1d6c604f5027585fe8280`,
created at `2026-10-30T19:09:53.8049009Z`. Daemon logs record stale-sandbox removal
for both formerly running PostgreSQL containers. The reset is evidenced; its
initiating cause and complete old endpoint bytes were not retained.

Five of seven earlier fingerprint mismatches were observation-code errors:
wrapping the ConvertFrom-Json pipeline retained a nested array, collapsing empty
Mounts to null and singleton Mounts to an object during property enumeration.
Correct parsing reproduced those five historical hashes exactly. The other two
also had verified runtime teardown/reattachment. Unordered multi-mount results can
vary between unchanged inspections and must be sorted before hashing.

The import-safe [inventory helper](../../tools/mp007-d1d/inventory.ps1) performs
no I/O when dot-sourced. It copies parsed root arrays into concrete Object arrays,
requires Mounts evidence to be an array, and preserves zero/singleton arrays in
JSON using explicit InputObject serialization. Missing/null/malformed Mounts
refuses inspection; it is never assumed to mean an empty mount list. Mounts sort
ordinally by destination, type, name and source; all mount fields remain hashed.
Command arguments and environment entries retain their order and values.

This is the accepted v1 serialization contract, not a newly substituted digest
scheme. Full Config/HostConfig, image IDs, ownership labels, mount properties,
port bindings and current network data remain protected. Historical network IDs
are observations, not perpetual identities: the old bridge ID is provenance only.
A subsequent reset requires explicit review of a new candidate baseline. During
one provisioning operation, a changed network ID/endpoint is still drift and
causes `D1_INVENTORY_DRIFT_REVIEW_REQUIRED`; it is never silently ignored.

The helper has no baseline-write operation. It verifies the pinned accepted hash
and compares two fresh snapshots before any creation. It refuses every unexpected
change rather than replacing the accepted file. An owned post-creation exception
requires a new full ID outside the protected set, exact nonce/name/purpose/image,
and permits only that ID's membership on bridge. Other resources remain protected.

The offline [test script](../../tools/mp007-d1d/test-inventory.ps1) uses
[sanitized captured fixtures](../../tools/mp007-d1d/fixtures/inventory.sanitized.json),
covering zero/one/two mounts. All fixture environment values are redacted, commands
are synthetic and labels are allowlisted. Their hashes are synthetic and are
never used as live attestation. Tests cover deterministic reordering, array shape,
security-relevant drift, invalid evidence, owned exclusions and baseline integrity.

## Reviewed creation recipe — dispatched once; do not rerun

The October 30 authorization covered exactly one creation, private manifest and
independent read-only verification. That creation grant is consumed. The following
records the reviewed command; it is not permission to rerun it. Never use Compose, `db:up`,
`test:postgres`, Prisma, `.env`, a staging URL or the ordinary PostgreSQL launcher.

This retains the reviewed D1-B environment isolation and Docker settings, changing
only purpose/slot count and adding a fresh CID file. Name/ownership-label prefixes
are legacy harness contract literals, not permission to reuse the old target.

```powershell
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\Users\Administrator\Desktop\playground\Market_Pigeon'
$endpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$image = 'postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
$imageId = 'sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
# Pin reviewed uncommitted operator inputs BEFORE loading any helper code.
$operatorPins = @{
    'tools/mp007-d1d/inventory.ps1' = '8F94A01B103668E942FD88AF4B9AD8FF6A075C030BF99A7EDB402D3401F41798'
    'tools/mp007-d1d/accepted-inventory-2026-10-30.json' = 'A4867EF8FA4EDAB826307FFBABB114FDF4521A40803CD73AB0CF5184D904F11B'
}
foreach ($path in $operatorPins.Keys) {
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -cne $operatorPins[$path]) {
        throw 'D1_OPERATOR_INPUT_CHANGED'
    }
}

function Assert-D1([bool]$Condition, [string]$Code) {
    if (-not $Condition) { throw $Code }
}
function Invoke-D1Clean {
    param([scriptblock]$Command, [string]$BootstrapPassword)
    $before = [Environment]::GetEnvironmentVariables('Process')
    $keep = @('PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','ComSpec',
        'PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP',
        'XDG_RUNTIME_DIR','DOCKER_CONFIG')
    try {
        foreach ($key in @($before.Keys)) {
            if ($key -notin $keep) {
                [Environment]::SetEnvironmentVariable($key,$null,'Process')
            }
        }
        if ($BootstrapPassword) {
            [Environment]::SetEnvironmentVariable('POSTGRES_PASSWORD',$BootstrapPassword,'Process')
        }
        & $Command
        if ($LASTEXITCODE -ne 0) { throw 'D1_COMMAND_FAILED' }
    } finally {
        foreach ($key in @([Environment]::GetEnvironmentVariables('Process').Keys)) {
            if (-not $before.Contains($key)) {
                [Environment]::SetEnvironmentVariable($key,$null,'Process')
            }
        }
        foreach ($key in @($before.Keys)) {
            [Environment]::SetEnvironmentVariable($key,$before[$key],'Process')
        }
    }
}
. (Join-Path (Get-Location).Path 'tools/mp007-d1d/inventory.ps1')
function Invoke-D1InventoryDocker {
    param([string[]]$DockerArguments)
    Invoke-D1Clean -Command { & docker --host $endpoint @DockerArguments }
}
function Get-D1Inspect([string]$Id) {
    Assert-D1 ($Id -match '^[0-9a-f]{64}$') 'D1_BAD_ID'
    $raw = Invoke-D1Clean { & docker --host $endpoint inspect $Id }
    $items = ConvertFrom-D1DockerArray ($raw -join "`n")
    Assert-D1 ($items.Count -eq 1 -and $items[0].Id -ceq $Id) 'D1_INSPECT_ID'
    return $items[0] # Keep private: Config.Env contains the bootstrap password.
}
function Get-D1Hash($Value) {
    return Get-D1InventoryHash $Value
}
function Get-D1ProtectedInventory([string]$ExcludeId = '') {
    if ($ExcludeId) {
        return Get-D1OperatorInventory -InvokeDocker ${function:Invoke-D1InventoryDocker} `
            -ExcludeOwnedContainerId $ExcludeId -OwnershipNonce $nonce -ProtectedContainerIds $protectedIds
    }
    return Get-D1OperatorInventory -InvokeDocker ${function:Invoke-D1InventoryDocker}
}
function Assert-D1Private([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    Assert-D1 (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1_REPARSE'
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $acl = Get-Acl -LiteralPath $Path
    Assert-D1 ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq $sid) 'D1_FILE_OWNER'
    $bad = @($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) |
        Where-Object { $_.AccessControlType -eq 'Allow' -and
            $_.IdentityReference.Value -notin @($sid,'S-1-5-18','S-1-5-32-544') })
    Assert-D1 ($bad.Count -eq 0) 'D1_FILE_ACL'
    if ($item.PSIsContainer) { Assert-D1 $acl.AreAccessRulesProtected 'D1_INHERITANCE' }
}
function Write-D1NewJson([string]$Path, $Value) {
    $payload = [Text.Encoding]::UTF8.GetBytes(($Value | ConvertTo-Json -Depth 12 -Compress))
    Assert-D1 ($payload.Length -le 16384) 'D1_FILE_BYTES'
    $handle = [IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $handle.Write($payload,0,$payload.Length); $handle.Flush($true) }
    finally { $handle.Dispose() }
    Assert-D1Private $Path
}

# Read-only gates. Revalidate the fetched baseline and cached image before mutation.
$gitArgs = @('-c','safe.directory=C:/Users/Administrator/Desktop/playground/Market_Pigeon')
foreach ($ref in @('HEAD','origin/main','FETCH_HEAD')) {
    $sha = & git @gitArgs rev-parse $ref
    Assert-D1 ($LASTEXITCODE -eq 0 -and $sha -ceq '892308907839c1264a860be86cfe0ff24dadf792') 'D1_BASELINE'
}
& git @gitArgs diff --quiet origin/main -- packages/db tools/mp007-d1d/verify-target.mjs pnpm-lock.yaml
Assert-D1 ($LASTEXITCODE -eq 0) 'D1_SOURCE_CHANGED'
$sourceStatus = @(& git @gitArgs status --porcelain --untracked-files=all -- packages/db tools/mp007-d1d/verify-target.mjs pnpm-lock.yaml)
Assert-D1 ($LASTEXITCODE -eq 0 -and $sourceStatus.Count -eq 0) 'D1_SOURCE_CHANGED'
$engine = (Invoke-D1Clean { & docker --host $endpoint info --format '{{json .}}' }) | ConvertFrom-Json
Assert-D1 ($engine.ID -ceq '26787845-28d5-4818-bce1-63754faad996' -and $engine.OSType -ceq 'linux' -and $engine.Architecture -ceq 'x86_64') 'D1_DAEMON_IDENTITY'
Assert-D1 ($engine.MemoryLimit -eq $true -and $engine.SwapLimit -eq $true -and $engine.PidsLimit -eq $true -and $engine.CpuCfsQuota -eq $true) 'D1_DAEMON_LIMITS'
$img = (Invoke-D1Clean { & docker --host $endpoint image inspect --format '{{json .}}' $image }) | ConvertFrom-Json
Assert-D1 ($img.Id -ceq $imageId -and $img.Os -ceq 'linux' -and $img.Architecture -ceq 'amd64') 'D1_IMAGE'
Assert-D1 ((ConvertTo-Json -InputObject @($img.Config.Entrypoint) -Compress) -ceq '["docker-entrypoint.sh"]') 'D1_ENTRYPOINT'
$acceptedFile = Join-Path (Get-Location).Path 'tools/mp007-d1d/accepted-inventory-2026-10-30.json'
$accepted = Read-D1AcceptedInventory $acceptedFile
$protectedBefore = Get-D1ProtectedInventory
Assert-D1InventoryUnchanged $accepted.snapshot $protectedBefore
Assert-D1InventoryUnchanged $protectedBefore (Get-D1ProtectedInventory)
$protectedIds = @($protectedBefore.containers.id)
$protectedDigest = Get-D1Hash $protectedBefore
# Any drift stops before creation; no code updates the accepted baseline.
# Reviewed operator files may remain uncommitted; their exact hashes were pinned above.
$nonce = [guid]::NewGuid().ToString('N')
$containerName = "mp-b2ba-$nonce"
$collisions = @(Invoke-D1Clean { & docker --host $endpoint ps -aq --no-trunc --filter "name=^/$containerName`$" })
$labelCollisions = @(Invoke-D1Clean { & docker --host $endpoint ps -aq --no-trunc --filter "label=market-pigeon.b2ba=$nonce" })
Assert-D1 ($collisions.Count -eq 0 -and $labelCollisions.Count -eq 0) 'D1_IDENTITY_COLLISION'
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
Assert-D1 ($tempRoot -match '^[A-Za-z]:\\' -and -not $tempRoot.StartsWith('\\')) 'D1_LOCAL_TEMP'
$ancestor = Get-Item -LiteralPath $tempRoot -Force
while ($null -ne $ancestor) {
    Assert-D1 (($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1_TEMP_REPARSE'
    $ancestor = $ancestor.Parent
}
$privateDirectory = Join-Path $tempRoot "mp-d1d-$nonce"
Assert-D1 (-not (Test-Path -LiteralPath $privateDirectory)) 'D1_DIRECTORY_COLLISION'
$null = New-Item -ItemType Directory -Path $privateDirectory
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true,$false)
$acl.SetOwner($me)
foreach ($sid in @($me.Value,'S-1-5-18','S-1-5-32-544')) {
    $principal = New-Object Security.Principal.SecurityIdentifier($sid)
    $rule = New-Object Security.AccessControl.FileSystemAccessRule(
        $principal,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
    $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $privateDirectory -AclObject $acl
Assert-D1Private $privateDirectory
$targetFile = Join-Path $privateDirectory 'target.json'
$cidFile = Join-Path $privateDirectory 'container.cid'
$receiptFile = Join-Path $privateDirectory 'creation.json'
foreach ($file in @($targetFile,$cidFile,$receiptFile)) {
    Assert-D1 (-not (Test-Path -LiteralPath $file)) 'D1_FILE_COLLISION'
}
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$randomBytes = New-Object byte[] 24
try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
$password = [BitConverter]::ToString($randomBytes).Replace('-','').ToLowerInvariant()
$pgArgs = @('postgres',
    '-c','synchronous_commit=on','-c','fsync=on','-c','full_page_writes=on',
    '-c','shared_preload_libraries=pg_stat_statements',
    '-c','pg_stat_statements.track=all','-c','pg_stat_statements.track_utility=off',
    '-c','compute_query_id=on','-c','session_preload_libraries=','-c','local_preload_libraries=',
    '-c','log_parameter_max_length=0','-c','log_parameter_max_length_on_error=0',
    '-c','log_statement=none','-c','log_min_duration_statement=-1',
    '-c','log_min_duration_sample=-1','-c','log_transaction_sample_rate=0',
    '-c','log_min_error_statement=panic','-c','password_encryption=scram-sha-256',
    '-c','max_prepared_transactions=1','-c','max_connections=16',
    '-c','max_wal_size=64MB','-c','min_wal_size=32MB')
$dockerArgs = @('run','--detach','--pull','never','--restart','no',
    '--cidfile',$cidFile,'--name',$containerName,
    '--label',"market-pigeon.b2ba=$nonce",'--label','market-pigeon.purpose=mp007-d1d-prepared',
    '--network','bridge','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql/data:rw,size=256m',
    '--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','64',
    '--log-driver','local','--log-opt','max-size=1m','--log-opt','max-file=1',
    '--log-opt','compress=false','--env','POSTGRES_USER=mp_b2ba_verify',
    '--env','POSTGRES_DB=mp_b2ba_bootstrap','--env','POSTGRES_PASSWORD',
    '--env','POSTGRES_HOST_AUTH_METHOD=scram-sha-256',
    '--env','POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256 --auth-host=scram-sha-256',
    '--health-cmd','pg_isready -h 127.0.0.1 -U mp_b2ba_verify -d mp_b2ba_bootstrap',
    '--health-interval','1s','--health-timeout','2s','--health-retries','20',$image) + $pgArgs

# PROVISIONING BOUNDARY: historical single dispatch; authorization is consumed.
$dispatchAt = [DateTimeOffset]::UtcNow
$containerId = (Invoke-D1Clean -BootstrapPassword $password -Command {
    & docker --host $endpoint @dockerArgs
}).Trim()
$acknowledgedAt = [DateTimeOffset]::UtcNow
Assert-D1 ($containerId -match '^[0-9a-f]{64}$' -and $containerId -cnotin $protectedIds) 'D1_FRESH_ID'
Assert-D1Private $cidFile
Assert-D1 (([IO.File]::ReadAllText($cidFile)).Trim() -ceq $containerId) 'D1_CREATION_RECEIPT'
$info = Get-D1Inspect $containerId
$createdAt = [DateTimeOffset]::Parse($info.Created)
Assert-D1 ($createdAt -ge $dispatchAt -and $createdAt -le $acknowledgedAt) 'D1_FRESH_TIMESTAMP'
Assert-D1 ($info.Name -ceq "/$containerName" -and $info.Config.Labels.'market-pigeon.b2ba' -ceq $nonce -and $info.Config.Labels.'market-pigeon.purpose' -ceq 'mp007-d1d-prepared') 'D1_OWNERSHIP'
Assert-D1 ($info.Config.Image -ceq $image -and $info.Image -ceq $imageId -and $info.RestartCount -eq 0) 'D1_IMAGE_OR_RESTART'
Assert-D1 ((ConvertTo-Json -InputObject @($info.Config.Cmd) -Compress) -ceq (ConvertTo-Json -InputObject $pgArgs -Compress)) 'D1_COMMAND'
Assert-D1 ((ConvertTo-Json -InputObject @($info.Config.Entrypoint) -Compress) -ceq '["docker-entrypoint.sh"]') 'D1_ENTRYPOINT'
$bindings = @($info.NetworkSettings.Ports.'5432/tcp')
Assert-D1 (@($info.NetworkSettings.Ports.PSObject.Properties).Count -eq 1 -and $bindings.Count -eq 1 -and $bindings[0].HostIp -ceq '127.0.0.1') 'D1_PORT_MAPPING'
$port = 0
Assert-D1 ([int]::TryParse($bindings[0].HostPort,[ref]$port) -and $port -ge 1024 -and $port -le 65535 -and $port -notin @(5432,65462)) 'D1_PORT'
$limits = $info.HostConfig
Assert-D1 ($limits.Memory -eq 536870912 -and $limits.MemorySwap -eq 536870912 -and $limits.NanoCpus -eq 1000000000 -and $limits.PidsLimit -eq 64 -and $limits.RestartPolicy.Name -ceq 'no') 'D1_RESOURCES'
Assert-D1 ($limits.Privileged -eq $false -and $limits.NetworkMode -ceq 'bridge' -and $limits.PidMode -ceq '' -and @($limits.Binds | Where-Object { $null -ne $_ }).Count -eq 0 -and @($limits.VolumesFrom | Where-Object { $null -ne $_ }).Count -eq 0) 'D1_ISOLATION'
$mounts = @($info.Mounts | Where-Object { $null -ne $_ })
Assert-D1 (@($limits.Tmpfs.PSObject.Properties).Count -eq 1 -and $limits.Tmpfs.'/var/lib/postgresql/data' -ceq 'rw,size=256m' -and $mounts.Count -le 1 -and @($mounts | Where-Object { $_.Type -cne 'tmpfs' -or $_.Destination -cne '/var/lib/postgresql/data' }).Count -eq 0) 'D1_STORAGE'
Assert-D1 ($limits.LogConfig.Type -ceq 'local' -and $limits.LogConfig.Config.'max-size' -ceq '1m' -and $limits.LogConfig.Config.'max-file' -ceq '1' -and $limits.LogConfig.Config.compress -ceq 'false') 'D1_LOGGING'

# Environment must equal the cached image defaults plus exactly these overrides.
$expectedEnv = @{}
foreach ($entry in $img.Config.Env) { $split = $entry.IndexOf('='); $expectedEnv[$entry.Substring(0,$split)] = $entry.Substring($split+1) }
$expectedEnv.POSTGRES_USER = 'mp_b2ba_verify'
$expectedEnv.POSTGRES_DB = 'mp_b2ba_bootstrap'
$expectedEnv.POSTGRES_PASSWORD = $password
$expectedEnv.POSTGRES_HOST_AUTH_METHOD = 'scram-sha-256'
$expectedEnv.POSTGRES_INITDB_ARGS = '--auth-local=scram-sha-256 --auth-host=scram-sha-256'
$actualEnv = @{}
foreach ($entry in $info.Config.Env) { $split = $entry.IndexOf('='); Assert-D1 ($split -gt 0) 'D1_ENV'; $key = $entry.Substring(0,$split); Assert-D1 (-not $actualEnv.ContainsKey($key)) 'D1_DUPLICATE_ENV'; $actualEnv[$key] = $entry.Substring($split+1) }
Assert-D1 ($actualEnv.Count -eq $expectedEnv.Count) 'D1_ENV'
foreach ($key in $expectedEnv.Keys) { Assert-D1 ($actualEnv.ContainsKey($key) -and $actualEnv[$key] -ceq $expectedEnv[$key]) 'D1_ENV' }

$manifest = @{ kind = 'docker'; target = @{
    containerId = $containerId; port = $port; user = 'mp_b2ba_verify';
    password = $password; database = 'mp_b2ba_bootstrap'; runId = $nonce;
    ci = $false; dockerEndpoint = $endpoint
} }
Write-D1NewJson $targetFile $manifest
Write-D1NewJson $receiptFile @{
    event = 'd1d_fresh_creation_acknowledged'; baseline = '892308907839c1264a860be86cfe0ff24dadf792';
    containerId = $containerId; nonce = $nonce; name = $containerName;
    created = $info.Created; dispatchAt = $dispatchAt.ToString('o'); acknowledgedAt = $acknowledgedAt.ToString('o');
    image = $image; imageId = $imageId; endpoint = $endpoint; port = $port;
    protectedInventorySha256 = $protectedDigest;
    acceptedPlanningInventorySha256 = $accepted.acceptedSnapshotSha256;
    operatorHelperSha256 = $operatorPins['tools/mp007-d1d/inventory.ps1'];
    manifestSha256 = (Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash
}
$password = $null; $manifest = $null; $info = $null; $expectedEnv = $null; $actualEnv = $null
[Array]::Clear($randomBytes,0,$randomBytes.Length)
$afterIds = @(Invoke-D1Clean { & docker --host $endpoint ps -aq --no-trunc })
Assert-D1 ($afterIds.Count -eq $protectedIds.Count+1 -and $containerId -cin $afterIds) 'D1_CONTAINER_SET'
Assert-D1InventoryUnchanged $protectedBefore (Get-D1ProtectedInventory $containerId)
# Persist protectedBefore (hashes/state only) in a separate private evidence file if needed.
# STOP. No SQL verifier, fixture, proof or cleanup is part of this block.
```

Do not automatically retry if `docker run` fails, hangs or returns a malformed
receipt. A returned error is not proof that no container exists. Inspect the
exact generated name/nonce read-only; do not adopt a discovered ID into a new
manifest or remove it. Preserve uncertainty for review. Docker name reservation,
fresh CID-file creation, the preexisting ID exclusion and creation-time window
prevent successful creation from adopting an existing identity. A failure at
any later check leaves the new target unapproved; it does not trigger cleanup.

Treat stderr/PowerShell exceptions as private until sanitized; do not export
native error objects, raw inspect output, database logs, environment maps or the
credential-bearing manifest. The password is supplied through process environment,
not literal arguments. Docker administrators can read it from container metadata;
the isolation boundary assumes a trusted local operator/daemon.

The recipe is operator-controlled, with no retry loop, scheduler or automatic
restart. CLI stalls require an uncertainty stop; this recipe adds no process-kill
watchdog. Do not interpret a tool yield as completion or launch a second attempt.
The existing verifier's Docker calls have 5 s subprocess timeouts/512 KiB output
caps, and its target-verification wait is 45 s. Those are distinct from container
resource limits and are not physical database/process termination guarantees.

## Protected inventory comparison and private preflight

Before the provisioning boundary, capture a private bounded inventory (at most
32 containers, 32 volumes and 16 networks; overflow is a blocker). Inspect by
validated full IDs. For each existing container retain a SHA-256 over canonical
JSON of `Id`, `Name`, `Created`, `Image`, `Config`, `HostConfig`, `Mounts`,
`NetworkSettings.Networks` and `NetworkSettings.Ports`, plus running/status,
restart count and start timestamp. Hash credential-bearing configuration only
in memory; export no raw configuration. Record exact volume names and network IDs
and fingerprints of their static configuration and existing memberships.

Use the imported helper, not an ad hoc ConvertFrom-Json pipeline. Its snapshot
matches the accepted v1 schema, including lifecycle fields, and sorts full mount
objects before hashing. A capture permits at most seven read-only Docker calls,
512 KiB per response, 2 MiB aggregate and a 45 s observation envelope. The injected
Docker invocation must propagate failures. These are operator observation bounds;
they do not introduce a process-termination watchdog or change proof limits.

Immediately afterward require the same preexisting container identities,
configuration hashes, running states, restart counts and start timestamps; no
removed or substituted container. Require identical volume inventory/configuration
and network inventory/configuration. The only permitted membership difference is
the new returned full ID joining `bridge`; preserve all old endpoints. Container
inventory may add exactly that one ID. Compare both directions, not merely that
the old resources still exist. Stop on any change, including externally caused
changes; do not repair other resources. Health-history timestamps and workload
counters naturally change and are not immutable configuration.

After provisioning, and only under separately authorized read-only PostgreSQL
verification:

1. Recheck baseline/reviewed code, trusted local endpoint and daemon identity,
   private directory, manifest, CID file and creation receipt. Require protected
   ACLs on the directory, current operator ownership and no unexpected allow ACEs
   on any file. Inspect every path ancestor for reparse points. Use the exact
   recorded absolute local path; reject UNC/native targets, extra manifest keys,
   symlinks, oversized files and receipt/hash mismatches. Do not discover a target
   from `.env`, ambient PG settings, names, port 5432 or existing manifests.
2. Parse the manifest offline first. Require `kind=docker`, `ci=false`, the
   recorded returned full ID, nonce, port, bootstrap user/database and fixed pipe.
   The manifest has only the two top-level keys and eight nested keys shown.
   No URL, image, system ID or authorization field belongs inside it. Match its
   SHA-256 to the creation receipt immediately before verifier dispatch.
3. Repeat the outer Docker attestations, including exact image ID, complete
   postgres arguments, environment, mounts, one loopback mapping and resource
   limits. Require running/healthy and restart count zero. Health may be polled
   for at most 25 s; no restart or reconfiguration on failure. The health probe
   establishes readiness, not authenticated SQL identity. Provisioning naturally
   starts initdb/PostgreSQL; it does not authorize an operator SQL connection.
4. Invoke only the dedicated verifier in the sanitized environment:

   ```powershell
   Invoke-D1Clean -Command {
       & pnpm.cmd exec tsx tools/mp007-d1d/verify-target.mjs --target-file $targetFile
   }
   ```

5. Require zero exit and one bounded `d1d_readonly_preflight_passed` record matching
   this ID/nonce/port, primary PG16, system identifier, five SELECTs, 22 settings,
   `readOnly=true`, `fixtureInstalled=false`, password rejection 28P01, no peers,
   and census `n=databases=roles=0`. Bind the new system ID/version to the creation
   receipt in a separate sanitized preflight artifact. It must differ from the
   safe/process system ID `7701044041030340647`. Preserve the original creation
   receipt unchanged. Never substitute old runtime evidence or a missing result.
6. Recheck manifest/code hashes and protected inventory after preflight. Close
   all operator SQL clients. A failed/partial/timeout result is NO-GO; do not
   install extensions, edit HBA, change limits or retry to obtain PASS.

The SQL verifier proves configured preload/tracking, not extension installation
or runtime statistics fidelity. The separately authorized fixture creates
`pg_stat_statements` in its private database, verifies its roles/grants/guards and
performs the actual statistical proof. No preparatory Prisma migration or
extension installation is needed or authorized.

## Prepared execution prerequisites and limits

Provisioning alone cannot authorize PD1-08. A later explicit one-shot grant must
cover fixture DDL, prepared work and rollback of the **exact original owned GID**,
with the complete captured tuple and successful cleanup evidence. Require fresh
D1-D preflight, manifest/creation receipt binding, unchanged reviewed harness,
exclusive cluster ownership and no other observer clients. No concurrent
privileged administrator or unrelated prepared work is permitted.

The future command shape, **not authorized or executed**, is:

```powershell
Invoke-D1Clean -Command {
    & pnpm.cmd --filter @market-pigeon/db test:portable-d1 `
        --group prepared --target-file $targetFile `
        --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION --resolve-owned-prepared yes
}
```

No `--terminate-owned-children`, safe/process rerun, manual broad resolution,
COMMIT PREPARED, automatic failure-path rollback or container removal. The launch
phrase is an interlock, not permission. Select exactly the prepared test file,
one worker, no parallel files, retry 0, bail 1. Require the single PD1-08 and
all hooks to pass, no skipped/unhandled/inconclusive work, exact acknowledgment
and cleanup accounting, and independent postrun read-only absence verification.
Unknown outcomes preserve the target and evidence for review.

| Boundary          | Ceiling / expected evidence                                                                                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container         | One CPU; 512 MiB RAM; memory+swap also 512 MiB; 64 PIDs; 256 MiB PGDATA tmpfs; 16 server connections; restart=no.                                                                                                 |
| Docker logging    | local driver, max-size=1m, max-file=1, compress=false; driver overhead is additional. No daemon settings changes.                                                                                                 |
| PostgreSQL        | Exactly one prepared slot; fsync/full_page_writes/synchronous_commit on; SCRAM local/host/password encryption; prescribed pg_stat_statements settings. WAL size is a checkpoint target, not a hard storage quota. |
| Invocation        | 96 SQL, six attempts; 210 s run; 2 s setup+cleanup, 1.5 s setup, 3 s processing, 20 s ordinary, 5 s terminal; C 3 s, O/F/R 4 s.                                                                                   |
| Fixture           | Eight connections, 256 total SQL with 64 reserved cleanup, 10 s case, 20 polls/barrier and maximum 3 s barrier. Prepared-attribution observation remains 400 ms.                                                  |
| Expected PD1-08   | Invocation SQL 19 + 6 + 13 = 38; install 39; observer at most 82; exact resolution 3; destructive cleanup/final audit 6; at most 168 total. Static estimates, not measurements.                                   |
| Launcher/evidence | 45 s target check, 15 s runner startup, <=120 s suite inside 240 s envelope, 5 s close; report cap 64 events/65,536 bytes/4,096 per event; outer capture <=1 MiB.                                                 |

Container limits do not constrain host Node/Vitest memory. tmpfs is disposable,
not durable restart storage: a stopped/restarted target loses its evidence and
cannot be reused. Durability enabled within this specimen does not establish
crash/persistent-storage durability. Ordinary bridge networking is not an egress
firewall; staging exclusion comes from explicit loopback/OS-to-SQL identity,
credentials and clean environment. No cloud/RPC credentials enter the container.

Docker's [resource documentation](https://docs.docker.com/engine/containers/resource_constraints/)
confirms equal positive memory/memory-swap values disable container swap;
its [network example](https://docs.docker.com/engine/network/links/)
documents random loopback publication and its [local logging reference](https://docs.docker.com/engine/logging/drivers/local/)
documents explicit compression disabling. PostgreSQL's [prepared catalog](https://www.postgresql.org/docs/16/view-pg-prepared-xacts.html)
defines the retained tuple; [blocking diagnostics](https://www.postgresql.org/docs/16/functions-info.html)
document prepared blocker PID zero. These sources support static review, not
runtime observations on this uncreated target.

## Owned cleanup rules and remaining gates

No cleanup is currently authorized. Fixture cleanup is part of a later separately
authorized proof and uses only acknowledged-created fixture resources, no FORCE
or signaling, global empty prepared census, no fixture backends and final absence
audit. A lost PREPARE/rollback/DDL response forbids destructive fixture cleanup.

Container cleanup needs a separate exact-target grant. Reattest returned full ID,
original creation timestamp/CID receipt, name, nonce, purpose, image, mounts and
protected-resource exclusion. With known empty prepared work and approved fixture
cleanup, stop only that ID under separate authorization, require inspected stopped
state, then use plain `docker --host $endpoint rm $containerId` and confirm its
absence with a successful exact-ID inventory query. Never use force, `--volumes`,
`cleanupOwned`, prune, Compose down, name/PID/wildcard removal, or another target's
manifest. Unknown prepared state is a blocker to routine stop/removal, even though
the container is disposable. Failure does not authorize broader cleanup.

After confirmed removal, validate the resolved private directory equals exactly
`Join-Path $tempRoot "mp-d1d-$nonce"`, is a strict child of the intended temp root,
has no reparse ancestors, and contains only this operation's expected private
files. Delete exact files/directory using native PowerShell literal paths only
under cleanup authorization. Retain sanitized evidence and recompare protected
Docker resources. No recursive move/delete command is proposed here.

The earlier pipe-availability blocker was resolved by independently observed
Docker recovery. The normalized October 30 inventory is accepted for planning;
no historical network-ID equality is required across that reviewed reset. At that
planning stage no Docker-resource blocker was identified. The later post-creation
inventory failure is now a blocker; the earlier GO is superseded. Every new
attempt would need a fresh authorization and reviewed matching inventory.
New drift requires a separate candidate and explicit review, never edits to the
accepted record by the capture/comparison helper. The old D1-B/D1-C container
remains excluded from reuse and no restoration is proposed. The single creation
authorization is consumed; verification continuation, cleanup or replacement
requires separate authorization. Sandbox escalation was used for the explicitly
authorized creation, private-manifest metadata and read-only work; no automatic
approval rejection occurred.
The new nonce, credentials, port and private manifest now exist for the exact
target in the execution record below. Its PostgreSQL system identifier has not
been verified. The failed inventory comparison is a current blocker and the
earlier planning GO does not authorize proceeding past it.
Any unresolved inventory, freshness, ACL, image, mapping, ownership or census
ambiguity is a blocker at its gate, not permission to continue or repair it.

Normalization validation: the standalone operator script passed **64/64 offline
checks**, including twenty repeated/reordered snapshots, security-field mutations,
invalid evidence and baseline-preservation checks. No Pester installation or D1
suite is needed. Its Docker invoker is a memory-only stub. Run from this root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/mp007-d1d/test-inventory.ps1
```

The completed helper was also validated read-only against Docker at
`2026-10-30T19:35:07.8305258Z`: two fresh captures were identical and both matched
the accepted planning hash exactly, with nine containers, ten volumes and six
networks. This is a later validation timestamp, not the unknown absolute time of
the original accepted capture. No baseline file was rewritten and no resource
was changed or PostgreSQL connection opened.

The ExecutionPolicy flag applies only to that child PowerShell process; no host
execution-policy setting is changed. Parse both PowerShell files and every fenced
PowerShell block without executing the provisioning block. Format-check this
Markdown and both JSON files; whitespace-check all changed operator files. No
production TypeScript or D1 harness change requires application test execution.
Those normalization checks preceded the authorized creation. The subsequent
single creation and its stop are recorded below. No PostgreSQL connection, D1
suite, prepared work, backend/process termination, schema change, commit, push,
PR mutation, deployment or cleanup occurred in that provisioning attempt.

## Single authorized provisioning attempt — 2026-10-30

All prerequisites passed immediately before dispatch at
`2026-10-30T19:47:50.3684468Z`: HEAD and reviewed source/operator hashes, the
accepted `c6908c...5738` inventory (nine containers, ten volumes, six networks),
fixed local pipe/daemon identity, cached pinned image and required resource-control
support. Two fresh normalized snapshots matched before creation.

The [one-shot wrapper](../../tools/mp007-d1d/provision-once-2026-10-30.ps1) executed
the first reviewed recipe block with a durable marker inserted immediately before
Docker dispatch. It made exactly one creation dispatch. The original runbook SHA
at execution was `0F4CA10FE00CD73CA77ABF9A1ACADAD51027B3B9B91042A3916B1EFBB1922B08`;
the wrapper records that value. This later documentation update does not alter the
original receipt. The wrapper refuses existing marker/evidence files; do not
delete them or bypass its guard to obtain another attempt.

| Identity / result          | Observed evidence                                                                                                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full returned container ID | `eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`                                                                                                                       |
| Name                       | `mp-b2ba-2dfeca7d1fec41d28e210f9c013ead09`                                                                                                                                               |
| Ownership nonce / purpose  | `2dfeca7d1fec41d28e210f9c013ead09` / `mp007-d1d-prepared`                                                                                                                                |
| Created / acknowledged     | `2026-10-30T19:47:50.493597546Z` / `2026-10-30T19:47:50.7816419Z`                                                                                                                        |
| Port                       | `127.0.0.1:53780`                                                                                                                                                                        |
| Image                      | The exact reviewed PostgreSQL 16 digest; configured reference and actual image ID matched.                                                                                               |
| Creation attestation       | Full ID/CID file, creation window, ownership, exact command/entrypoint, image, environment, mounts, resource limits and logging checks completed before the private receipt was written. |
| Manifest                   | 354-byte private `target.json`, operator-owned; no unexpected allow ACEs or reparse point; credentials never exported.                                                                   |
| Stop                       | Post-creation protected-inventory comparison raised `D1_INVENTORY_DRIFT_REVIEW_REQUIRED`.                                                                                                |
| Dedicated verifier         | **NOT RUN**, zero invocations. PostgreSQL version, system identifier and SQL settings/census remain unverified.                                                                          |

Private directory:
`C:\Users\Administrator\AppData\Local\Temp\mp-d1d-2dfeca7d1fec41d28e210f9c013ead09`.
The manifest hash is
`1A1B278032B4FEFA161378872E04554EA1879DD168126D8012F3B81E590D8A07`.
The private creation receipt binds its ID, nonce, image, port and manifest hash.
Only that sanitized receipt and filesystem/ACL metadata were read after the stop;
the credential-bearing manifest contents were not reread for reporting.

Retained sanitized evidence:

- [provisioning-attempt-2026-10-30.json](../../tools/mp007-d1d/provisioning-attempt-2026-10-30.json): durable one-shot dispatch marker.
- [provisioning-execution-2026-10-30.json](../../tools/mp007-d1d/provisioning-execution-2026-10-30.json): original failure record, source hashes, prerequisite snapshot hash and zero preflight count; retained byte-for-byte.
- [provisioning-local-receipt-review-2026-10-30.json](../../tools/mp007-d1d/provisioning-local-receipt-review-2026-10-30.json): later local receipt/ACL review, configured settings and explicit unverified fields.

The failed comparison retained its code but did not export the full failed
snapshot or field diff. Its cause is unresolved; do not claim it was harmless or
that historical resources passed the post-creation equality check. No further
Docker or PostgreSQL calls followed the mandatory stop, so the new container's
subsequent runtime/health state was not rechecked. No intentional command changed
any preexisting resource, and none was restored, stopped, removed or restarted.
Independent unchanged-resource verification remains incomplete.

**NO-GO for PD1-08.** Separately authorized read-only reconciliation of this exact
target and successful dedicated D1-D preflight are required before reconsidering
proof readiness. Do not create a replacement, retry startup or perform cleanup
without separate authorization. The accepted planning baseline and old safe/process
environment remain separately attributable; neither is silently replaced.

Documentation change report: **Updated the existing uncommitted**
`docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md` to replace the stale
availability gate and order-sensitive fingerprint recipe with the accepted
planning baseline, normalized operator helper, explicit drift refusal and offline
validation; subsequently updated it to record the single authorized creation,
failed inventory gate, private-manifest status and current NO-GO. No accepted ADR, task, Skill, repository instruction, hardening or
historical proof-evidence document changed.

## Read-only post-creation reconciliation — 2026-10-30

This later review supersedes the unresolved-cause status above. It does not
overwrite the accepted planning baseline, original dispatch marker or failure
receipt. HEAD remains `892308907839c1264a860be86cfe0ff24dadf792`.

Two fresh read-only normalized captures, completed at
`2026-10-30T19:57:51.5442253Z` and `2026-10-30T19:59:21.2595429Z`, reproduced
the failed comparison with identical protected-snapshot hash
`1e98ba0d1bbc9a1655976f4dc746e1906a6c8dfa415307f262d112120fe55ed5`.
Both used the exact reviewed Linux Engine pipe and daemon ID. The full original
failed snapshot was not exported, so its transient contents cannot be reconstructed;
the diagnosis below is an exact reproduction against the accepted before-image.
The bounded historical events query returned no matching events and supplies no
additional lifecycle corroboration.

All nine historical container records and ten volume records match individually,
including their protected configuration hashes and lifecycle fields. The exact
network identity sets also match. Five networks match completely. The bridge
retains its ID, creation timestamp, driver, IPAM configuration, options, labels and
every other configuration field. Its complete original inspection object in the
sanitized fixture hashes to the accepted bridge hash
`1f4336876bc023ce972624277a714c2ead9e7875c123cdb618d96cc9c97217ba`;
thus this before-image is independently authenticated despite the fixture's
synthetic container fields. Its exact three differences are:

| Bridge field                                                                  | Accepted before                      | Current after                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Containers.eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d` | Absent; bridge membership was empty. | The exact new owned container, endpoint `4645c41ef97af71e10d8c27d506e1a793b5dd04123115e33085c0a6bf84f1010`, MAC `16:02:5d:b2:5c:89`, IPv4 `172.17.0.2/16`, no IPv6. |
| `Status.IPAM.Subnets["172.17.0.0/16"].IPsInUse`                               | `3`                                  | `4`                                                                                                                                                                 |
| `Status.IPAM.Subnets["172.17.0.0/16"].DynamicIPsAvailable`                    | `65533`                              | `65532`                                                                                                                                                             |

The new endpoint's network ID, endpoint ID, MAC and IPv4 assignment independently
match exact-ID container inspection. No pre-existing bridge endpoint was changed;
there was none. All endpoints on the other five networks remain protected by
their unchanged complete hashes. No unexpected container, volume, network, mount,
port or ownership change was found. The old safe/process container remains exited
with code 255, with its original protected record unchanged and excluded from reuse.
All five historical proof-artifact hashes remain unchanged and attributable to
their original environment.

The operator helper removes the exact owned `Containers` entry but retains the
two allocation counters. Its resulting bridge hash is
`66ba49403ebaffe87248dd7989dee222267bb6dcffa414e490d54dde42a7a6a4`.
That omission explains the reproduced rejection; this is accounting for an
expected new IPv4 endpoint, not another array/mount serialization defect.
The complete raw current bridge hash is
`92e47e563b1904f402e34a35d89ee2640addd64d2fea9a67b776c96c42a56b62`.

An offline, narrowly bounded demonstration requires the exact endpoint and exact
`+1/-1` counter deltas before applying inverse accounting. Removing that endpoint,
subtracting its one used allocation and restoring its one available allocation
reproduces the full original bridge hash and the entire accepted inventory hash
`c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738`.
No field is dropped and no new baseline is accepted. **91/91 offline checks pass**,
including ten repeated projections and rejection of fourteen mutations to network
identity, configuration, endpoint identity/membership and allocation/status fields.
This demonstration is evidence for a proposed correction, not an installed
replacement comparator. The original helper still fails closed and is unchanged.

The minimal proposed operator correction is to attest the exact owned endpoint
against the exact-ID container inspection, require the complete pre-existing
endpoint set and immutable network configuration unchanged, and verify exactly
one matching IPv4 allocation on this known subnet before inverse accounting in a
copy. Continue hashing every remaining field, including status metadata. Deny
unexpected endpoints, subnet/schema changes, counter deltas, static configuration
changes or ownership ambiguity. Require no change at all on other networks.
Persist the full sanitized failed candidate and field differences on future
denials. Do not ignore bridge hashes, omit all `Status`, replace the accepted
baseline, or relax protected-container identity/configuration checks.

The new target remains exactly
`eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`,
name `mp-b2ba-2dfeca7d1fec41d28e210f9c013ead09`, ownership nonce
`2dfeca7d1fec41d28e210f9c013ead09`, purpose `mp007-d1d-prepared`.
All fifteen independent target checks pass: full ID/CID/receipt, ownership,
configured and actual pinned image/platform, exact entrypoint and PostgreSQL
arguments, image-default environment plus reviewed SCRAM bootstrap overrides,
storage, isolation, limits, logging, mapping, network cross-attestation and state.
It is running with zero restarts and Docker health `healthy`; the exact port is
`127.0.0.1:53780`. Limits remain 512 MiB RAM and equal memory-plus-swap,
one CPU, 64 PIDs and 256 MiB tmpfs PGDATA. Logging remains local, `1m`, one file,
`compress=false`. No bind or persistent-volume mount exists. PostgreSQL arguments
retain durability, instrumentation, prepared slots `1` and connections `16`.
These are Docker configuration checks, not verified PostgreSQL runtime settings.

The private manifest retains its original 354-byte length/hash and restricted
operator-owned ACLs; the private directory, CID and creation receipt have no
unexpected allow ACEs or reparse points. No credential values or health logs were
exported. PostgreSQL version, system identifier, authentication behavior, clients,
roles/databases, complete prepared census and runtime settings still require the
dedicated preflight. No operator PostgreSQL connection or preflight occurred.

Evidence and reproducible offline analysis:

- [postcreation-inventory-diagnostic-2026-10-30.json](../../tools/mp007-d1d/postcreation-inventory-diagnostic-2026-10-30.json): authenticated before-image, current networks, first protected snapshot and allowlisted target inspection.
- [postcreation-target-attestation-2026-10-30.json](../../tools/mp007-d1d/postcreation-target-attestation-2026-10-30.json): second identical snapshot, fifteen target checks and private-file ACL/hash checks.
- [postcreation-reconciliation-2026-10-30.json](../../tools/mp007-d1d/postcreation-reconciliation-2026-10-30.json): individual before/after resource records, exact field diff, source hashes, strict inverse accounting, limitations and all 91 check results.
- [test-postcreation-reconciliation.ps1](../../tools/mp007-d1d/test-postcreation-reconciliation.ps1): offline-only analysis of those captured sanitized files; no Docker or SQL calls. It regenerates only its derived reconciliation report.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/mp007-d1d/test-postcreation-reconciliation.ps1
```

**Reconciliation PASS; no current unexplained Docker-resource blocker. NO-GO for
read-only preflight execution under the unchanged operator procedure:** the
reviewed minimal comparison correction and its regression checks remain required,
followed by a fresh inventory and target/manifest attestation under separate
preflight authorization. The original one-shot creation wrapper must not be rerun.
No replacement, cleanup, database connection, fixture or D1 suite is authorized by
this reconciliation. PD1-08, D1 operational clearance, full D5 feasibility and
production B2C-B remain **NO-GO**.

Automatic approval review rejected one proposed inspection command because of a
potential credential-export risk in its evidence object. It did not execute.
The successful replacement persisted explicit non-secret fields and verification
booleans. No action remains blocked by automatic review; no extra user approval
was requested for the safer read-only alternative.

Documentation change report: **Updated the existing uncommitted**
`docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md` to record the reproduced
field-level cause, unchanged-resource and exact-target evidence, proposed bounded
IPAM-accounting correction, validation and remaining preflight execution gate.
The provisioning recipe and comparator were not changed. No ADR, task, Skill,
repository instruction, production code, schema or proof harness changed.

## Comparator correction and single read-only preflight — 2026-10-31

The explicit October 31 authorization covered only the bounded operator correction,
offline validation and one independent read-only preflight on the existing full ID
`eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`.
This section supersedes the earlier pending-comparison/preflight gates. HEAD
remained `892308907839c1264a860be86cfe0ff24dadf792`; production files and the
dedicated verifier/harness stayed unchanged.

`inventory.ps1` now requires an authenticated raw bridge before-image and its
expected hash for owned exclusion. It validates the exact full ID, ownership
nonce/purpose/image, sole bridge membership, endpoint name/ID/MAC/IPv4 against
independent exact-ID container inspection, unique endpoint/allocation identity,
the reviewed single IPv4 subnet and exactly one used/available allocation delta.
Missing, duplicate, foreign, malformed or ambiguous evidence denies execution.
The correction is deliberately bounded to `172.17.0.0/16`, gateway `172.17.0.1`,
with IPv6 disabled; another network shape requires review rather than inference.

Normalization deep-copies the observed bridge, removes only the exact owned
endpoint and applies the inverse `IPsInUse -1`, `DynamicIPsAvailable +1` adjustment.
The complete resulting network must equal its authenticated original hash before
the complete protected snapshot is compared against the unchanged accepted
baseline. Every remaining field, endpoint, subnet, configuration, route option,
volume, container identity/configuration, mount, limit and binding stays protected.
Neither observed input nor accepted baseline is mutated. The reviewed helper hash
is `E41EC357A1F9BEF0BC14FF2C42F0B8108BAA776008A7D14AFB8DEF77578E836E`.

Offline validation passed:

- **64/64** original inventory tests; the owned fixture now represents a complete
  Docker endpoint and its actual allocation counters.
- **91/91** reconciliation checks; the original helper pin remains in the immutable
  receipt, while this authorized revision has its own explicit expected hash.
  The validation writes a new October 31 report, preserving the October 30 report.
- **88/88** targeted allocation checks, including twenty repeated projections,
  authenticated baseline reproduction, invalid/reserved IPs, endpoint mismatches,
  duplicates, foreign endpoints, counter types/deltas, network/status drift and
  preservation of inputs on denial.
- PowerShell parsing of all five relevant scripts, plus formatting and whitespace
  checks. These offline checks invoked no Docker, PostgreSQL or lifecycle suite.

The separate [preflight-only wrapper](../../tools/mp007-d1d/preflight-once-2026-10-31.ps1)
does not call the consumed provisioning wrapper. Before any database access it
verified reviewed source/HEAD, two identical corrected inventory snapshots, the
authenticated before-image, all five historical proof artifacts, cached pinned
image, exact original target configuration and lifecycle, original CID/creation
receipt, manifest schema/hash, private ACLs and path ancestors, and exact container
environment against image defaults plus the private manifest. No credentials were
exported. The original provisioning recipe remains historical and must not be
rerun; its old source pins intentionally do not select this new helper revision.

The wrapper writes a durable create-new marker immediately before its sole verifier
dispatch and refuses an existing marker or execution receipt. Its failure path
performs no additional Docker/SQL call, retry, signaling, lifecycle action or
cleanup. The process environment is allowlisted; no ambient database URL, PG
variables, Node preload or `.env` launcher selects the target. The dedicated
verifier's read-only Docker inspection/`pg_controldata` and five SELECTs are the
only database verification path.

The single verifier dispatch occurred at `2026-10-31T08:27:22.4881174Z`; the complete
operation finished at `2026-10-31T08:27:28.7017747Z`. The verifier took 5350.0903 ms
and returned one complete 517-byte receipt with exit code zero:

| Check                  | Verified result                                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container              | Exact authorized full ID, name `mp-b2ba-2dfeca7d1fec41d28e210f9c013ead09`, nonce `2dfeca7d1fec41d28e210f9c013ead09`, purpose `mp007-d1d-prepared`.                                                   |
| Endpoint               | `127.0.0.1:53780` through the fixed reviewed Linux Engine pipe/daemon.                                                                                                                               |
| PostgreSQL             | **16.11**, primary; system identifier **`7702549985269162023`** independently matched between Docker control data and SQL, distinct from the old safe/process cluster.                               |
| Settings               | All **22** verified, including prepared slots **1**, connections **16**, durability, SCRAM password encryption, `pg_stat_statements` preload/tracking and session read-only mode.                    |
| Authentication         | Wrong password rejected with `28P01`; all seven HBA rules passed the SCRAM/reject check.                                                                                                             |
| Census                 | No other client backend; zero cluster-wide prepared work, unexpected databases or unexpected roles. No fixture installed.                                                                            |
| Accounting             | Exactly **one** dedicated invocation and **five SELECT dispatches**, complete unambiguous PASS receipt, no overflow.                                                                                 |
| Limits/storage/logging | Original 512 MiB memory/equal memory-plus-swap, one CPU, 64 PIDs, 256 MiB tmpfs PGDATA and local logging `1m`, one file, `compress=false`; exact original host configuration/mounts/ports unchanged. |
| Historical resources   | All nine original container records, ten volumes and six networks matched the accepted `c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738` hash both before and after preflight.      |
| Private artifacts      | Original manifest hash/354-byte length, CID and creation receipt verified; restricted ACLs retained; no credential export.                                                                           |
| Final target state     | Original target fingerprint unchanged, running/healthy, zero restarts. Old safe/process target remains excluded from reuse.                                                                          |

This confirms preload/tracking configuration; fixture-owned extension installation
and runtime statistics proof remain part of a later separately authorized fixture
and PD1-08 run. No extension, fixture, prepared transaction, D1 suite, backend/process
termination or Docker-resource modification occurred in this preflight operation.

New sanitized records:

- [owned-allocation-validation-2026-10-31.json](../../tools/mp007-d1d/owned-allocation-validation-2026-10-31.json): all 88 targeted check results and reviewed helper hash.
- [postcreation-reconciliation-validation-2026-10-31.json](../../tools/mp007-d1d/postcreation-reconciliation-validation-2026-10-31.json): all 91 reconciliation check results, source hashes and reproduced original baseline.
- [readonly-preflight-attempt-2026-10-31.json](../../tools/mp007-d1d/readonly-preflight-attempt-2026-10-31.json): immutable one-invocation marker.
- [readonly-preflight-execution-2026-10-31.json](../../tools/mp007-d1d/readonly-preflight-execution-2026-10-31.json): immutable execution receipt, authenticated target checks, before/after protected snapshots, PostgreSQL receipt and readiness gates. Preserve it byte-for-byte.

**GO for separately authorized PD1-08; no unresolved target/preflight blocker was
found.** This grants no fixture or proof execution now. A subsequent authorized
proof still needs fresh target/inventory/manifest checks and the reviewed bounded
rollback-only harness. COMMIT PREPARED remains outside this proof. D1 operational
clearance, full D5 feasibility and production B2C-B remain **NO-GO**.

Documentation change report: **Updated**
`docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md` to replace the current
pending gate with the actual comparator correction, offline results, single
read-only preflight evidence and separately authorized PD1-08 readiness. Earlier
failure history, accepted baseline and original evidence were preserved. No ADR,
task, Skill or repository-instruction document changed.
