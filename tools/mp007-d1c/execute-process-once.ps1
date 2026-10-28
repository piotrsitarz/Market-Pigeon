# Operator evidence wrapper. Never changes the reviewed harness or target configuration.
# The CreateNew marker consumes this one-shot authorization before dispatch.
$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\Administrator\Desktop\playground\Market_Pigeon'
Set-Location -LiteralPath $repo
$baseline = '80093cdea12bd8bb5d47c6aa4477d11fdc36208e'
$targetFile = 'C:\Users\Administrator\AppData\Local\Temp\mp-d1-d4c57f8212764b36a98d5f65584c4761\target.json'
$containerId = 'f6da103961361952e9d0531f28c2c71f8c9fe554f93dd38a4f0ebe6cd516af7e'
$nonce = 'd4c57f8212764b36a98d5f65584c4761'
$endpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$image = 'postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
$recordPath = Join-Path $PSScriptRoot 'process-execution-2026-10-28.json'
$markerPath = Join-Path $PSScriptRoot 'process-attempt-2026-10-28.json'
if ((Test-Path -LiteralPath $recordPath) -or (Test-Path -LiteralPath $markerPath)) { throw 'D1C_ALREADY_RECORDED_DO_NOT_REPEAT' }
$record = [ordered]@{
    event = 'mp007_d1c_single_authorized_process_execution'
    status = 'PREPARING'
    baseline = $baseline
    pr40 = @{ merged = $true; verifiedThrough = 'GitHub connector before this wrapper'; mergeCommit = $baseline }
    containerId = $containerId
    ownershipNonce = $nonce
    endpoint = '127.0.0.1:65462'
    systemIdentifier = '7701044041030340647'
    authorization = @{ group = 'process'; maximumInvocations = 1; ownedProofChildrenMaximum = 4; ownedHandleTerminationFallback = $true; safe = $false; prepared = $false; automaticRetry = $false }
    launcherAttempts = 0
    processTelemetry = @{ independentOsEvents = 'UNAVAILABLE'; reason = 'Read-only Win32_ProcessStartTrace subscription returned OS Access denied (0x80041003) before execution'; evidenceBasis = 'Unchanged harness validates IPC and awaits actual Node exit events; no raw PID/exit/IPC/intent or full parent ledgers are exported' }
    captureLimitBytes = 1048576
    startedAtUtc = [DateTime]::UtcNow.ToString('o')
}
$script:lines = [Collections.Generic.List[string]]::new()
$script:captureBytes = 0
$script:captureOverflow = $false
$script:launcherExit = $null

function Assert-D1([bool]$Condition, [string]$Code) { if (-not $Condition) { throw $Code } }
function Invoke-D1Clean {
    param([scriptblock]$Command, [string]$BootstrapPassword)
    $before = [Environment]::GetEnvironmentVariables('Process')
    $keep = @('PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec',
        'PATHEXT', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP',
        'XDG_RUNTIME_DIR', 'DOCKER_CONFIG')
    try {
        foreach ($name in @($before.Keys)) {
            if ($name -notin $keep) { [Environment]::SetEnvironmentVariable($name, $null, 'Process') }
        }
        if ($BootstrapPassword) { [Environment]::SetEnvironmentVariable('POSTGRES_PASSWORD', $BootstrapPassword, 'Process') }
        & $Command
        if ($LASTEXITCODE -ne 0) { throw 'D1_COMMAND_FAILED' }
    } finally {
        foreach ($name in @([Environment]::GetEnvironmentVariables('Process').Keys)) {
            if (-not $before.Contains($name)) { [Environment]::SetEnvironmentVariable($name, $null, 'Process') }
        }
        foreach ($name in @($before.Keys)) { [Environment]::SetEnvironmentVariable($name, $before[$name], 'Process') }
    }
}
function Read-Preflight {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $output = @(Invoke-D1Clean -Command { & pnpm.cmd exec tsx tools/mp007-d1b/verify-target.mjs --target-file $targetFile })
    $jsonLines = @($output | Where-Object { $_ -match '^\{' })
    Assert-D1 ($jsonLines.Count -eq 1) 'D1C_PREFLIGHT_RECEIPT'
    $receipt = $jsonLines[0] | ConvertFrom-Json
    Assert-D1 ($receipt.event -eq 'd1_readonly_preflight_passed' -and $receipt.containerId -eq $containerId -and $receipt.runId -eq $nonce -and $receipt.host -eq '127.0.0.1' -and $receipt.port -eq 65462 -and $receipt.systemIdentifier -eq '7701044041030340647' -and $receipt.version -eq 160011) 'D1C_PREFLIGHT_IDENTITY'
    Assert-D1 ($receipt.census.n -eq 0 -and $receipt.census.databases -eq 0 -and $receipt.census.roles -eq 0 -and $receipt.peerBackends -eq 0 -and $receipt.readOnly -eq $true -and $receipt.fixtureInstalled -eq $false -and $receipt.sqlDispatches -eq 5 -and $receipt.settingsVerified -eq 22 -and $receipt.passwordRejection -eq '28P01') 'D1C_PREFLIGHT_CENSUS_OR_CONFIG'
    return [pscustomobject]@{status='PASS';exitCode=0;elapsedMs=$clock.Elapsed.TotalMilliseconds;verifiedAtUtc=[DateTime]::UtcNow.ToString('o');receipt=$receipt}
}
function Read-Resources {
    $raw = Invoke-D1Clean -Command { & docker --host $endpoint stats --no-stream --format '{{json .}}' $containerId }
    $os = Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5
    $machine = Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 5
    return [pscustomobject]@{atUtc=[DateTime]::UtcNow.ToString('o');docker=($raw | ConvertFrom-Json);host=@{logicalProcessors=$machine.NumberOfLogicalProcessors;totalPhysicalBytes=$machine.TotalPhysicalMemory;freePhysicalBytes=([long]$os.FreePhysicalMemory*1024)};interpretation='Snapshots, not peaks or exclusive proof CPU/WAL measurements; Docker limits do not constrain host Node processes'}
}

try {
    $gitArgs = @('-c', "safe.directory=$($repo.Replace('\','/'))")
    foreach ($ref in @('HEAD','origin/main','FETCH_HEAD')) {
        $sha = & git @gitArgs rev-parse $ref
        Assert-D1 ($LASTEXITCODE -eq 0 -and $sha -eq $baseline) 'D1C_BASELINE_MISMATCH'
    }
    & git @gitArgs diff --quiet origin/main -- packages/db pnpm-lock.yaml tools/mp007-d1b
    Assert-D1 ($LASTEXITCODE -eq 0) 'D1C_REVIEWED_FILES_CHANGED'
    $expectedHashes = [ordered]@{
        'packages/db/test/metadataPortableD1Support.ts'='6317BD19A62F5559BDFEFFC5A9804783A9D1FE4B7613892D8E1FB0167C0EE0A5'
        'packages/db/test/metadataPortableD1.process.d1.ts'='E300B83406D3936627D97600ECE6171E8C472BA881B644EEA2C71D25A492A323'
        'packages/db/test/metadataPortableD1Child.ts'='D794F8885451DBA7FE9973EBD74CB3FC384604B62F676D4BFF0018E0E29661DA'
        'packages/db/test/runMetadataPortableD1.ts'='12043085122852C9FDCC18E4079CEBB1FA35E74CC37C4A90368D0B8CBBB4736F'
        'packages/db/test/postgresHarness.ts'='0D8B333E7D31B48DCD54B90D6D1B6826903A990BEF40CB6181E49B38C970138B'
        'packages/db/test/dockerTestSupport.ts'='269BA6CD0123DC541675D8A49EFC88BFD5D7DA009603B5F0A4F33BC083BBB2BB'
        'packages/db/vitest.portable-d1.config.ts'='EA587305EB2D3C7C2BA9CA633490E77DE86B77DC856FF029424AEFE8D886850A'
        'tools/mp007-d1b/verify-target.mjs'='C2E38EC33BFC2C4A83ABA1745BF43E91380EEC1397045B09190B6736462F30CF'
    }
    $record.sources = @($expectedHashes.Keys | ForEach-Object {
        $hash = (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash
        Assert-D1 ($hash -eq $expectedHashes[$_]) 'D1C_HARNESS_HASH_MISMATCH'
        [pscustomobject]@{file=$_;sha256=$hash}
    })
    $record.history = @('tools/mp007-d1b/provisioning-evidence.json','tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json','tools/mp007-d1b/safe-rerun-execution-2026-10-27.json') | ForEach-Object { [pscustomobject]@{file=$_;sha256=(Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash} }
    $processText = Get-Content -Raw -LiteralPath 'packages/db/test/metadataPortableD1.process.d1.ts'
    Assert-D1 (([regex]::Matches($processText,'(?m)^\s*it\("')).Count -eq 4) 'D1C_CASE_COUNT'
    $record.selection = @{cases=@('PD1-04','PD1-03','PD1-05','PD1-15');testFile='test/metadataPortableD1.process.d1.ts';workers=1;fileParallelism=$false;retry=0;bail=1;onlyReviewedProcessFile=$true}
    $operatorSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $targetDir = [IO.Path]::GetDirectoryName($targetFile)
    foreach ($itemPath in @($targetDir,$targetFile)) {
        $item = Get-Item -LiteralPath $itemPath -Force
        Assert-D1 (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1C_MANIFEST_REPARSE'
        $acl = Get-Acl -LiteralPath $itemPath
        Assert-D1 ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq $operatorSid) 'D1C_MANIFEST_OWNER'
        $bad = @($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin @($operatorSid,'S-1-5-18','S-1-5-32-544') })
        Assert-D1 ($bad.Count -eq 0) 'D1C_MANIFEST_ACL'
        if ($itemPath -eq $targetDir) { Assert-D1 $acl.AreAccessRulesProtected 'D1C_MANIFEST_PARENT_INHERITANCE' }
    }
    $manifestHash = (Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash
    Assert-D1 ((Get-Item -LiteralPath $targetFile).Length -eq 354 -and $manifestHash -eq '1CEA2D7FCA8D88579EBC36E4DA4F3479A3435B97166F785A476D5F2245AFDCFD') 'D1C_MANIFEST_HASH'
    $manifest = Get-Content -Raw -LiteralPath $targetFile | ConvertFrom-Json
    Assert-D1 ($manifest.kind -eq 'docker' -and $manifest.target.containerId -eq $containerId -and $manifest.target.runId -eq $nonce -and $manifest.target.port -eq 65462 -and $manifest.target.dockerEndpoint -eq $endpoint -and $manifest.target.ci -eq $false) 'D1C_MANIFEST_TARGET'
    $rawInspect = Invoke-D1Clean -Command { & docker --host $endpoint inspect $containerId }
    $info = @($rawInspect | ConvertFrom-Json)[0]
    Assert-D1 ($info.Id -eq $containerId -and $info.Name -eq "/mp-b2ba-$nonce" -and $info.Config.Labels.'market-pigeon.b2ba' -eq $nonce -and $info.Config.Labels.'market-pigeon.purpose' -eq 'mp007-d1b-safe') 'D1C_OWNERSHIP'
    Assert-D1 ($info.Created -eq '2026-10-26T18:24:00.446240946Z' -and $info.Config.Image -eq $image -and $info.Image -eq $image.Substring(12) -and $info.State.Running -eq $true -and $info.State.Health.Status -eq 'healthy' -and $info.RestartCount -eq 0) 'D1C_CONTAINER_IDENTITY'
    $envMap = @{}
    foreach ($entry in $info.Config.Env) { $split=$entry.IndexOf('=');$envMap[$entry.Substring(0,$split)]=$entry.Substring($split+1) }
    Assert-D1 ($envMap.POSTGRES_USER -eq $manifest.target.user -and $envMap.POSTGRES_DB -eq $manifest.target.database -and $envMap.POSTGRES_PASSWORD -ceq $manifest.target.password -and $envMap.POSTGRES_HOST_AUTH_METHOD -eq 'scram-sha-256' -and $envMap.POSTGRES_INITDB_ARGS -eq '--auth-local=scram-sha-256 --auth-host=scram-sha-256') 'D1C_CONTAINER_CREDENTIALS'
    $allowedEnv=@('PATH','GOSU_VERSION','LANG','PG_MAJOR','PG_VERSION','PG_SHA256','DOCKER_PG_LLVM_DEPS','PGDATA','POSTGRES_USER','POSTGRES_DB','POSTGRES_PASSWORD','POSTGRES_HOST_AUTH_METHOD','POSTGRES_INITDB_ARGS')
    Assert-D1 (@($envMap.Keys | Where-Object { $_ -notin $allowedEnv }).Count -eq 0) 'D1C_CONTAINER_ENV'
    $bindings=@($info.NetworkSettings.Ports.'5432/tcp')
    Assert-D1 (@($info.NetworkSettings.Ports.PSObject.Properties).Count -eq 1 -and $bindings.Count -eq 1 -and $bindings[0].HostIp -eq '127.0.0.1' -and $bindings[0].HostPort -eq '65462') 'D1C_PORT'
    $mounts=@($info.Mounts | Where-Object { $null -ne $_ })
    Assert-D1 ($info.HostConfig.Privileged -eq $false -and $info.HostConfig.NetworkMode -eq 'bridge' -and $info.HostConfig.PidMode -eq '' -and @($info.HostConfig.Binds | Where-Object { $null -ne $_ }).Count -eq 0 -and @($info.HostConfig.VolumesFrom | Where-Object { $null -ne $_ }).Count -eq 0 -and $mounts.Count -le 1 -and @($mounts | Where-Object { $_.Type -ne 'tmpfs' -or $_.Destination -ne '/var/lib/postgresql/data' }).Count -eq 0) 'D1C_ISOLATION'
    Assert-D1 ($info.HostConfig.Memory -eq 536870912 -and $info.HostConfig.MemorySwap -eq 536870912 -and $info.HostConfig.NanoCpus -eq 1000000000 -and $info.HostConfig.PidsLimit -eq 64 -and $info.HostConfig.RestartPolicy.Name -eq 'no' -and @($info.HostConfig.Tmpfs.PSObject.Properties).Count -eq 1 -and $info.HostConfig.Tmpfs.'/var/lib/postgresql/data' -eq 'rw,size=256m') 'D1C_LIMITS'
    $imageJson=Invoke-D1Clean -Command { & docker --host $endpoint image inspect --format '{{json .}}' $image }
    $imageInfo=$imageJson | ConvertFrom-Json
    Assert-D1 ($imageInfo.Os -eq 'linux' -and $imageInfo.Architecture -eq 'amd64' -and $imageInfo.Id -eq $info.Image) 'D1C_PLATFORM'
    $record.outerVerification=@{status='PASS';atUtc=[DateTime]::UtcNow.ToString('o');manifestBytes=354;manifestHash=$manifestHash;manifestPrivate=$true;manifestOwnerMatches=$true;parentAclProtected=$true;noReparsePoints=$true;exactImage=$true;platform='linux/amd64';ownership=$true;mountsAndLimits=$true;healthy=$true;restartCount=0;containerEnvironmentAllowlisted=$true;executionEnvironment='Reviewed allowlist; no dotenv; no ambient PG/database/RPC/Node-option configuration'}
    $record.beforeResources=Read-Resources
    $record.preflight=Read-Preflight
    Write-Host ('D1C_FRESH_PREFLIGHT_PASS '+($record.preflight | ConvertTo-Json -Depth 5 -Compress))
    # Recheck immutable local inputs at the final dispatch boundary.
    foreach ($source in $record.sources) { Assert-D1 ((Get-FileHash -LiteralPath $source.file -Algorithm SHA256).Hash -eq $source.sha256) 'D1C_LATE_SOURCE_CHANGE' }
    Assert-D1 ((Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash -eq $manifestHash) 'D1C_LATE_MANIFEST_CHANGE'
    $marker=[IO.File]::Open($markerPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try {
        $markerText=@{event='d1c_one_shot_authorization_consumed';createdAtUtc=[DateTime]::UtcNow.ToString('o');baseline=$baseline;containerId=$containerId;group='process';maximumInvocations=1;automaticRetry=$false} | ConvertTo-Json -Compress
        $bytes=[Text.Encoding]::UTF8.GetBytes($markerText)
        $marker.Write($bytes,0,$bytes.Length)
        $marker.Flush($true)
    } finally { $marker.Dispose() }
    $record.launcherAttempts=1
    $record.launchStartedAtUtc=[DateTime]::UtcNow.ToString('o')
    $record.launcherCommand='pnpm.cmd --filter @market-pigeon/db test:portable-d1 --group process --target-file <verified-private-manifest> --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION --terminate-owned-children yes'
    $launchClock=[Diagnostics.Stopwatch]::StartNew()
    $launchFailure=$false
    try {
        Invoke-D1Clean -Command {
            $savedPreference=$ErrorActionPreference
            $ErrorActionPreference='Continue'
            try {
                & pnpm.cmd --filter @market-pigeon/db test:portable-d1 `
                    --group process `
                    --target-file $targetFile `
                    --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION `
                    --terminate-owned-children yes 2>&1 | ForEach-Object {
                        $line=$_.ToString()
                        $line=$line.Replace($manifest.target.password,'[REDACTED]')
                        $line=[regex]::Replace($line,'(?i)\b[0-9a-f]{48,128}\b','[REDACTED_HEX]')
                        $count=[Text.Encoding]::UTF8.GetByteCount($line)+1
                        if ($script:captureBytes+$count -le 1048576) { $script:lines.Add($line);$script:captureBytes+=$count;Write-Host $line }
                        else { $script:captureOverflow=$true }
                    }
                $script:launcherExit=$LASTEXITCODE
            } finally { $ErrorActionPreference=$savedPreference }
        }
    } catch { $launchFailure=$true }
    $record.execution=@{exitCode=$script:launcherExit;helperFailed=$launchFailure;elapsedMs=$launchClock.Elapsed.TotalMilliseconds;completedAtUtc=[DateTime]::UtcNow.ToString('o');output=@($script:lines.ToArray());capturedBytes=$script:captureBytes;captureOverflow=$script:captureOverflow}
    # Observation only, even after failure. No retry, backend signaling or manual repair.
    try { $record.cleanupAudit=Read-Preflight } catch { $record.cleanupAudit=@{status='INCONCLUSIVE';code='D1C_POSTRUN_PREFLIGHT_FAILED'} }
    try { $record.afterResources=Read-Resources } catch { $record.afterResources=@{status='INCONCLUSIVE';code='D1C_POSTRUN_RESOURCE_SAMPLE_FAILED'} }
    Assert-D1 ((Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash -eq $manifestHash) 'D1C_POSTRUN_MANIFEST_CHANGED'
    foreach ($source in $record.sources) { Assert-D1 ((Get-FileHash -LiteralPath $source.file -Algorithm SHA256).Hash -eq $source.sha256) 'D1C_POSTRUN_SOURCE_CHANGED' }
    foreach ($source in $record.history) { Assert-D1 ((Get-FileHash -LiteralPath $source.file -Algorithm SHA256).Hash -eq $source.sha256) 'D1C_HISTORY_CHANGED' }
    $record.integrity=@{reviewedHarnessUnchanged=$true;manifestUnchanged=$true;historicalSafeEvidenceUnchanged=$true}
    $record.status=if ($script:launcherExit -eq 0 -and -not $launchFailure -and -not $script:captureOverflow -and $record.cleanupAudit.status -eq 'PASS') { 'LAUNCHER_PASS_PENDING_EVIDENCE_REVIEW' } else { 'FAIL_OR_INCONCLUSIVE_NO_RETRY' }
} catch {
    $code=$_.Exception.Message
    if ($code -notmatch '^D1[A-Z0-9_]*$') { $code='D1C_OPERATOR_CHECK_FAILED' }
    $record.failureCode=$code
    $record.status=if ($record.launcherAttempts -eq 0) { 'STOPPED_BEFORE_EXECUTION' } else { 'FAIL_OR_INCONCLUSIVE_NO_RETRY' }
} finally {
    $record.completedAtUtc=[DateTime]::UtcNow.ToString('o')
    $json=$record | ConvertTo-Json -Depth 15
    [IO.File]::WriteAllText($recordPath,$json,[Text.UTF8Encoding]::new($false))
    $manifest=$null;$envMap=$null;$rawInspect=$null;$info=$null
    Write-Host ('D1C_OPERATOR_RECORD '+$record.status+' attempts='+$record.launcherAttempts+' path='+$recordPath)
}
if ($record.status -ne 'LAUNCHER_PASS_PENDING_EVIDENCE_REVIEW') { exit 1 }
