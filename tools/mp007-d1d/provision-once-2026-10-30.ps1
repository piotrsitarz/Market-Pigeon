# One explicitly authorized provisioning operation. No retry, cleanup, fixture or D1 suite.
param([switch]$ExecuteAuthorized)
$ErrorActionPreference = 'Stop'
if (-not $ExecuteAuthorized) { throw 'D1_EXPLICIT_PROVISIONING_AUTHORIZATION_REQUIRED' }
$repo = 'C:\Users\Administrator\Desktop\playground\Market_Pigeon'
Set-Location -LiteralPath $repo
$recordPath = Join-Path $PSScriptRoot 'provisioning-execution-2026-10-30.json'
$markerPath = Join-Path $PSScriptRoot 'provisioning-attempt-2026-10-30.json'
if ((Test-Path -LiteralPath $recordPath) -or (Test-Path -LiteralPath $markerPath)) {
    throw 'D1_PROVISIONING_ALREADY_RECORDED_NO_RETRY'
}
$runbookPath = Join-Path $repo 'docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md'
$runbookHash = '0F4CA10FE00CD73CA77ABF9A1ACADAD51027B3B9B91042A3916B1EFBB1922B08'
$record = [ordered]@{
    event='mp007_d1d_single_authorized_provisioning'; status='PREPARING'; stage='prerequisites'
    startedAtUtc=[DateTime]::UtcNow.ToString('o'); baseline='892308907839c1264a860be86cfe0ff24dadf792'
    acceptedInventorySha256='c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738'
    runbook=[ordered]@{path='docs/operations/MP-007-D1-D-PROVISIONING-PREPARATION.md';sha256=$runbookHash;recipeBlock=0}
    authorization=[ordered]@{maximumNewContainers=1;provision=$true;privateManifest=$true;readonlyVerifier=$true;fixture=$false;prepared=$false;D1Suites=$false;cleanup=$false;automaticRetry=$false}
    creationDispatches=0; dedicatedPreflightInvocations=0
    operatorWrapperSha256=(Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash
    sourceHashes=@(); historicalEvidence=@(); preflight=[ordered]@{status='NOT_RUN'}
}
$script:verifierExit = $null
$script:verifierBytes = 0
$script:verifierOverflow = $false

function Write-D1EvidenceNew([string]$Path, $Value) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Value -Depth 25 -Compress))
    if ($bytes.Length -gt 262144) { throw 'D1_EVIDENCE_BYTES' }
    $handle = [IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try { $handle.Write($bytes,0,$bytes.Length); $handle.Flush($true) }
    finally { $handle.Dispose() }
}

function Write-D1ProvisionAttempt {
    # Called by the injected marker immediately before the reviewed Docker run.
    $record.stage = 'creation_dispatch'
    $record.creationDispatches = 1
    $record.prerequisites = [ordered]@{
        passedAtUtc=[DateTime]::UtcNow.ToString('o'); inventorySha256=$protectedDigest
        containers=$protectedBefore.containers.Count;volumes=$protectedBefore.volumes.Count;networks=$protectedBefore.networks.Count
        endpoint=$endpoint;engineId=$engine.ID;engineVersion=$engine.ServerVersion
        imageId=$img.Id;imagePlatform=($img.Os+'/'+$img.Architecture)
    }
    $record.requestedIdentity = [ordered]@{name=$containerName;nonce=$nonce;purpose='mp007-d1d-prepared'}
    $record.creationCommandSha256 = Get-D1Hash $dockerArgs
    Write-D1EvidenceNew $markerPath ([ordered]@{
        event='d1d_one_shot_provisioning_authorization_consumed';createdAtUtc=[DateTime]::UtcNow.ToString('o')
        baseline=$record.baseline;maximumDispatches=1;automaticRetry=$false
        nonce=$nonce;name=$containerName;image=$image;endpoint=$endpoint
        commandSha256=$record.creationCommandSha256;runbookSha256=$runbookHash
    })
}

try {
    if ((Get-FileHash -LiteralPath $runbookPath -Algorithm SHA256).Hash -cne $runbookHash) { throw 'D1_RUNBOOK_CHANGED' }
    $sourcePins = [ordered]@{
        'tools/mp007-d1d/inventory.ps1'='8F94A01B103668E942FD88AF4B9AD8FF6A075C030BF99A7EDB402D3401F41798'
        'tools/mp007-d1d/accepted-inventory-2026-10-30.json'='A4867EF8FA4EDAB826307FFBABB114FDF4521A40803CD73AB0CF5184D904F11B'
        'tools/mp007-d1d/verify-target.mjs'='0C9EE69130648C00919CC4B67F74C5EC6AC712223A325EC7E47E37460D3C4C4B'
        'packages/db/test/metadataPortableD1PreparedVerifier.ts'='3036A2AF411853E38D7CA23DA4EE97444E1D314B124866FEF0A7A52B02CB9CA5'
        'packages/db/test/metadataPortableD1Support.ts'='2C33AAA363D5FA113DC71DD64B8E002C923344214FA30D8940352D476CBA8D11'
    }
    $record.sourceHashes = @(foreach ($path in $sourcePins.Keys) {
        $digest = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
        if ($digest -cne $sourcePins[$path]) { throw 'D1_REVIEWED_SOURCE_CHANGED' }
        [ordered]@{path=$path;sha256=$digest}
    })
    $record.historicalEvidence = @(foreach ($path in @('tools/mp007-d1b/provisioning-evidence.json','tools/mp007-d1b/safe-rerun-preflight-2026-10-27.json','tools/mp007-d1b/safe-rerun-execution-2026-10-27.json','tools/mp007-d1c/process-attempt-2026-10-28.json','tools/mp007-d1c/process-execution-2026-10-28.json')) {
        [ordered]@{path=$path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash}
    })
    $text = [IO.File]::ReadAllText($runbookPath)
    $blocks = [regex]::Matches($text,'(?ms)^\s*```powershell\r?\n(.*?)^\s*```')
    if ($blocks.Count -ne 4) { throw 'D1_RECIPE_BLOCKS_CHANGED' }
    $recipe = $blocks[0].Groups[1].Value
    $boundary = '# PROVISIONING BOUNDARY: no current authorization. Dispatch at most once.'
    if ([regex]::Matches($recipe,[regex]::Escape($boundary)).Count -ne 1) { throw 'D1_RECIPE_BOUNDARY_CHANGED' }
    # The Docker command and checks are unchanged. Only a durable evidence marker
    # is inserted at its boundary; the user's current grant authorizes this call.
    $recipe = $recipe.Replace($boundary,($boundary + "`nWrite-D1ProvisionAttempt"))
    $tokens=$null; $parseErrors=$null
    $null=[Management.Automation.Language.Parser]::ParseInput($recipe,[ref]$tokens,[ref]$parseErrors)
    if (@($parseErrors).Count -ne 0) { throw 'D1_RECIPE_PARSE' }
    . ([scriptblock]::Create($recipe))

    $record.stage = 'creation_attested'
    $record.creation = [ordered]@{
        acknowledged=$true;containerId=$containerId;name=$containerName;nonce=$nonce;purpose='mp007-d1d-prepared'
        image=$image;imageId=$imageId;port=$port;host='127.0.0.1';endpoint=$endpoint
        dispatchAtUtc=$dispatchAt.ToString('o');acknowledgedAtUtc=$acknowledgedAt.ToString('o')
        returnedIdMatchesCidFile=$true;freshIdOutsideProtectedSet=$true;exactCommandVerified=$true
        exactEnvironmentVerified=$true;entrypointVerified=$true;mountsAndResourcesVerified=$true
        loggingVerified=$true;privateCreationReceipt=$receiptFile
    }
    $record.manifest = [ordered]@{
        path=$targetFile;privateDirectory=$privateDirectory;creationReceipt=$receiptFile;cidFile=$cidFile
        sha256=(Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash
        bytes=(Get-Item -LiteralPath $targetFile).Length;restrictedAcl=$true;currentOperatorOwned=$true
        contentsExported=$false
    }
    $record.protectedAfterCreationSha256 = Get-D1Hash (Get-D1ProtectedInventory $containerId)
    Assert-D1 ($record.protectedAfterCreationSha256 -ceq $record.acceptedInventorySha256) 'D1_PROTECTED_RESOURCE_CHANGED'

    $record.stage = 'bounded_health_observation'
    $healthClock = [Diagnostics.Stopwatch]::StartNew()
    $healthPolls = 0
    do {
        Assert-D1 ($healthPolls -lt 25 -and $healthClock.ElapsedMilliseconds -lt 25000) 'D1_STARTUP_INCONCLUSIVE'
        $healthPolls++
        $info = Get-D1Inspect $containerId
        Assert-D1 ($info.State.Running -eq $true -and $info.RestartCount -eq 0 -and $info.State.OOMKilled -eq $false) 'D1_STARTUP_FAILED'
        if ($info.State.Health.Status -ceq 'healthy') { break }
        Assert-D1 ($info.State.Health.Status -cne 'unhealthy') 'D1_STARTUP_FAILED'
        [Threading.Thread]::Sleep(1000)
    } while ($true)
    $record.health = [ordered]@{healthy=$true;polls=$healthPolls;elapsedMs=$healthClock.Elapsed.TotalMilliseconds;restartCount=0}
    $initialNewTarget = Get-D1ContainerRecord $info
    $record.creation.createdAtUtc = $info.Created
    $record.creation.startedAtUtc = $info.State.StartedAt
    $record.limits = [ordered]@{
        memoryBytes=$info.HostConfig.Memory;memorySwapBytes=$info.HostConfig.MemorySwap
        nanoCpus=$info.HostConfig.NanoCpus;pidsLimit=$info.HostConfig.PidsLimit
        tmpfs=$info.HostConfig.Tmpfs;maxConnections=16;maxPreparedTransactions=1
        logDriver=$info.HostConfig.LogConfig.Type;logOptions=$info.HostConfig.LogConfig.Config
    }
    foreach ($path in @($privateDirectory,$targetFile,$cidFile,$receiptFile)) { Assert-D1Private $path }
    Assert-D1 ((Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash -ceq $record.manifest.sha256) 'D1_MANIFEST_CHANGED'
    $creationReceipt = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($receiptFile))
    Assert-D1 ($creationReceipt.containerId -ceq $containerId -and $creationReceipt.nonce -ceq $nonce -and
        $creationReceipt.manifestSha256 -ceq $record.manifest.sha256) 'D1_PRIVATE_RECEIPT_CHANGED'

    $record.stage = 'dedicated_readonly_preflight'
    $record.dedicatedPreflightInvocations = 1
    $record.preflight = [ordered]@{status='RUNNING';command='pnpm.cmd exec tsx tools/mp007-d1d/verify-target.mjs --target-file <private-manifest>';sqlLimit=5;fixtureInstalled=$false}
    $lines = New-Object 'System.Collections.Generic.List[string]'
    $preflightClock = [Diagnostics.Stopwatch]::StartNew()
    $preflightCallFailed = $false
    try {
        Invoke-D1Clean -Command {
            $savedPreference=$ErrorActionPreference
            $ErrorActionPreference='Continue'
            try {
                & pnpm.cmd exec tsx tools/mp007-d1d/verify-target.mjs --target-file $targetFile 2>&1 | ForEach-Object {
                    $line=$_.ToString()
                    $size=[Text.Encoding]::UTF8.GetByteCount($line)+1
                    if ($script:verifierBytes+$size -le 65536) { $lines.Add($line); $script:verifierBytes+=$size }
                    else { $script:verifierOverflow=$true }
                }
                $script:verifierExit=$LASTEXITCODE
            } finally { $ErrorActionPreference=$savedPreference }
        }
    } catch { $preflightCallFailed=$true }
    $record.preflight.exitCode=$script:verifierExit
    $record.preflight.elapsedMs=$preflightClock.Elapsed.TotalMilliseconds
    $record.preflight.capturedBytes=$script:verifierBytes
    $record.preflight.captureOverflow=$script:verifierOverflow
    if ($preflightCallFailed -or $script:verifierExit -ne 0 -or $script:verifierOverflow) {
        $record.preflight.status='FAIL_OR_INCONCLUSIVE'
        $record.preflight.safeCodes=@($lines | Where-Object {$_ -cmatch '^D1D_READONLY_PREFLIGHT_FAILED$'})
        throw 'D1_READONLY_PREFLIGHT_FAILED'
    }
    $jsonLines=@($lines | Where-Object {$_.StartsWith('{')})
    Assert-D1 ($jsonLines.Count -eq 1) 'D1_PREFLIGHT_RECEIPT'
    $receipt=ConvertFrom-Json -InputObject $jsonLines[0]
    Assert-D1 ($receipt.event -ceq 'd1d_readonly_preflight_passed' -and $receipt.containerId -ceq $containerId -and
        $receipt.runId -ceq $nonce -and $receipt.host -ceq '127.0.0.1' -and $receipt.port -eq $port -and
        $receipt.version -ge 160000 -and $receipt.version -lt 170000 -and
        $receipt.systemIdentifier -cmatch '^\d{10,20}$' -and $receipt.systemIdentifier -cne '7701044041030340647' -and
        $receipt.sqlDispatches -eq 5 -and $receipt.settingsVerified -eq 22 -and
        $receipt.readOnly -eq $true -and $receipt.fixtureInstalled -eq $false -and
        $receipt.passwordRejection -ceq '28P01' -and $receipt.peerBackends -eq 0 -and
        $receipt.census.n -eq 0 -and $receipt.census.databases -eq 0 -and $receipt.census.roles -eq 0) 'D1_PREFLIGHT_RECEIPT'
    $record.preflight.status='PASS'
    $record.preflight.receipt=$receipt

    $record.stage='final_readonly_attestation'
    $info=Get-D1Inspect $containerId
    Assert-D1InventoryUnchanged $initialNewTarget (Get-D1ContainerRecord $info)
    Assert-D1 ($info.State.Running -eq $true -and $info.State.Health.Status -ceq 'healthy' -and $info.RestartCount -eq 0) 'D1_FINAL_TARGET_STATE'
    $protectedAfter=Get-D1ProtectedInventory $containerId
    Assert-D1InventoryUnchanged $protectedBefore $protectedAfter
    $record.protectedAfterPreflightSha256=Get-D1Hash $protectedAfter
    $record.historicalResourcesUnchanged=$true
    $record.protectedCounts=[ordered]@{containers=$protectedAfter.containers.Count;volumes=$protectedAfter.volumes.Count;networks=$protectedAfter.networks.Count}
    $record.newTargetFingerprint=$initialNewTarget.configAndNetworkSha256
    foreach ($source in $record.sourceHashes) { Assert-D1 ((Get-FileHash -LiteralPath $source.path -Algorithm SHA256).Hash -ceq $source.sha256) 'D1_LATE_SOURCE_CHANGED' }
    foreach ($source in $record.historicalEvidence) { Assert-D1 ((Get-FileHash -LiteralPath $source.path -Algorithm SHA256).Hash -ceq $source.sha256) 'D1_HISTORY_CHANGED' }
    foreach ($path in @($privateDirectory,$targetFile,$cidFile,$receiptFile)) { Assert-D1Private $path }
    Assert-D1 ((Get-FileHash -LiteralPath $targetFile -Algorithm SHA256).Hash -ceq $record.manifest.sha256) 'D1_LATE_MANIFEST_CHANGED'
    $record.remaining=[ordered]@{fixtureInstalled=$false;preparedWorkExecuted=$false;D1SuitesExecuted=$false;cleanupExecuted=$false;containerRetainedRunning=$true;PD1_08Readiness='GO_SEPARATE_AUTHORIZATION_REQUIRED';D1Operational='NO_GO';fullD5='NO_GO';productionB2CB='NO_GO'}
    $record.status='PASS_ONE_NEW_TARGET_READONLY_VERIFIED'
    $record.stage='complete'
} catch {
    $code=$_.Exception.Message
    if ($code -cnotmatch '^D1_[A-Z0-9_]+$') { $code='D1_OPERATOR_FAILED' }
    $record.failureCode=$code
    $record.status=if ($record.creationDispatches -eq 0) {'STOPPED_BEFORE_CREATION'} else {'FAIL_OR_INCONCLUSIVE_NO_RETRY'}
    if ($record.preflight.status -ceq 'RUNNING') { $record.preflight.status='INCONCLUSIVE' }
    if ($containerId -cmatch '^[0-9a-f]{64}$') { $record.returnedContainerId=$containerId }
    if ($nonce -cmatch '^[0-9a-f]{32}$') { $record.requestedNonce=$nonce }
    if ($privateDirectory) { $record.privateDirectory=$privateDirectory }
    # Stop here. No failure-path Docker/SQL query, retry, signaling or cleanup.
} finally {
    $record.completedAtUtc=[DateTime]::UtcNow.ToString('o')
    Write-D1EvidenceNew $recordPath $record
    $password=$null; $manifest=$null; $expectedEnv=$null; $actualEnv=$null; $info=$null; $creationReceipt=$null
    Write-Output (ConvertTo-Json -InputObject ([ordered]@{event='d1d_provisioning_operator_result';status=$record.status;creationDispatches=$record.creationDispatches;preflightInvocations=$record.dedicatedPreflightInvocations;failureCode=$record.failureCode;evidence=$recordPath}) -Compress)
}
if ($record.status -cne 'PASS_ONE_NEW_TARGET_READONLY_VERIFIED') { exit 1 }
