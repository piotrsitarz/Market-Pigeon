# One separately authorized PD1-08 execution after fresh read-only preflight.
# Existing reviewed harness only: owned fixture, one PREPARE, exact owned rollback
# and bounded cleanup. No provisioning, lifecycle, retry or manual resolution.
param([switch]$ExecuteAuthorized)
$ErrorActionPreference='Stop'
if (-not $ExecuteAuthorized) { throw 'D1_PREFLIGHT_AUTHORIZATION_REQUIRED' }
$repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $repo
$evidencePath=Join-Path $PSScriptRoot 'pd1-08-execution-2026-10-31.json'
$markerPath=Join-Path $PSScriptRoot 'pd1-08-attempt-2026-10-31.json'
$preflightMarkerPath=Join-Path $PSScriptRoot 'pd1-08-preflight-attempt-2026-10-31.json'
if ((Test-Path $evidencePath) -or (Test-Path $markerPath) -or (Test-Path $preflightMarkerPath)) { throw 'D1_PREPARED_ALREADY_RECORDED_NO_RETRY' }
$endpoint='npipe:////./pipe/dockerDesktopLinuxEngine'
$containerId='eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d'
$nonce='2dfeca7d1fec41d28e210f9c013ead09'
$manifestHash='1A1B278032B4FEFA161378872E04554EA1879DD168126D8012F3B81E590D8A07'
$imageId='sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
$image='postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
$private=Join-Path $env:LOCALAPPDATA ('Temp\mp-d1d-'+$nonce)
$targetFile=Join-Path $private 'target.json'
$record=[ordered]@{event='d1d_single_authorized_prepared_execution';startedUtc=[DateTime]::UtcNow.ToString('o');status='PREPARING';stage='source_gates';containerId=$containerId;nonce=$nonce;endpoint=$endpoint;host='127.0.0.1';port=53780;dedicatedPreflightInvocations=0;creationDispatches=0;fixtureInstalled=$false;preparedWorkExecuted=$false;D1SuitesExecuted=$false;cleanupExecuted=$false;sourceHashes=@();preflight=[ordered]@{status='NOT_RUN'};operatorSha256=(Get-FileHash $PSCommandPath -Algorithm SHA256).Hash}
$record.preparedGroupInvocations=0
$record.authorization=[ordered]@{group='prepared';maximumInvocations=1;installOwnedFixture=$true;prepareOne=$true;resolveExactOwnedRollback=$true;boundedOwnedFixtureCleanup=$true;commitPrepared=$false;backendTermination=$false;processGroup=$false;safeGroup=$false;containerLifecycle=$false;retry=$false}
function Assert-Preflight([bool]$Condition,[string]$Code) {if(-not $Condition){throw $Code}}
function Write-NewEvidence([string]$Path,$Value) {
 $bytes=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Value -Depth 45 -Compress))
 Assert-Preflight ($bytes.Length -le 262144) 'D1_EVIDENCE_BOUND'
 $handle=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
}
function Invoke-D1Clean([scriptblock]$Action) {
 $saved=[Environment]::GetEnvironmentVariables('Process')
 $keep=@('PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','ComSpec','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','XDG_RUNTIME_DIR','DOCKER_CONFIG')
 try{foreach($key in @($saved.Keys)){if($key -notin $keep){[Environment]::SetEnvironmentVariable($key,$null,'Process')}};& $Action}
 finally{foreach($key in @([Environment]::GetEnvironmentVariables('Process').Keys)){if(-not $saved.Contains($key)){[Environment]::SetEnvironmentVariable($key,$null,'Process')}};foreach($key in $saved.Keys){[Environment]::SetEnvironmentVariable($key,$saved[$key],'Process')}}
}
function Read-Docker {
 param([string[]]$Arguments)
 # This wrapper is used only for info/list/inspect. The dedicated, separately
 # reviewed verifier owns its read-only Docker exec and five SQL SELECT calls.
 Assert-Preflight ($Arguments[0] -cin @('info','ps','inspect','image','volume','network','stats')) 'D1_READONLY_COMMAND'
 $readState=@{exit=$null}
 $raw=Invoke-D1Clean {$lines=& docker --host $endpoint @Arguments; $readState.exit=$LASTEXITCODE; $lines}
 Assert-Preflight ($readState.exit -eq 0) 'D1_DOCKER_READ_FAILED'
 $text=$raw -join ([Environment]::NewLine)
 Assert-Preflight ($text.Length -le 524288) 'D1_DOCKER_READ_BOUND'
 return $text
}
function Assert-Private([string]$Path) {
 $item=Get-Item -LiteralPath $Path -Force
 Assert-Preflight (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1_PRIVATE_REPARSE'
 $acl=Get-Acl -LiteralPath $Path
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $bad=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])|Where-Object {$_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin @($sid,'S-1-5-18','S-1-5-32-544')})
 Assert-Preflight ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq $sid -and $bad.Count -eq 0) 'D1_PRIVATE_ACL'
 if($item.PSIsContainer){Assert-Preflight $acl.AreAccessRulesProtected 'D1_PRIVATE_INHERITANCE'}
}
function Read-ExactTarget {
 $items=ConvertFrom-D1DockerArray (Read-Docker -Arguments @('inspect',$containerId))
 Assert-Preflight ($items.Count -eq 1 -and $items[0].Id -ceq $containerId) 'D1_TARGET_ID'
 return $items[0] # Private, never exported: Config.Env contains credentials.
}
function Read-Protected {
 return Get-D1OperatorInventory -InvokeDocker ${function:Read-Docker} -ExcludeOwnedContainerId $containerId -OwnershipNonce $nonce -ProtectedContainerIds @($accepted.snapshot.containers.id) -OwnedBridgeBefore $bridgeBefore -ExpectedBridgeSha256 $bridgeHash
}
function Read-ResourceSample {
 $raw=Read-Docker -Arguments @('stats','--no-stream','--format','{{json .}}',$containerId)
 $stats=ConvertFrom-Json -InputObject $raw
 return [ordered]@{capturedUtc=[DateTime]::UtcNow.ToString('o');containerId=$containerId;cpuPercent=$stats.CPUPerc;memoryUsage=$stats.MemUsage;memoryPercent=$stats.MemPerc;pids=$stats.PIDs;networkIo=$stats.NetIO;blockIo=$stats.BlockIO;interpretation='Point sample, not a peak or exclusive per-test hardware measurement. Host Node is outside container cgroups.'}
}
try {
 $pins=[ordered]@{
  'tools/mp007-d1d/inventory.ps1'='E41EC357A1F9BEF0BC14FF2C42F0B8108BAA776008A7D14AFB8DEF77578E836E'
  'tools/mp007-d1d/accepted-inventory-2026-10-30.json'='A4867EF8FA4EDAB826307FFBABB114FDF4521A40803CD73AB0CF5184D904F11B'
  'tools/mp007-d1d/verify-target.mjs'='0C9EE69130648C00919CC4B67F74C5EC6AC712223A325EC7E47E37460D3C4C4B'
  'packages/db/test/metadataPortableD1PreparedVerifier.ts'='3036A2AF411853E38D7CA23DA4EE97444E1D314B124866FEF0A7A52B02CB9CA5'
  'packages/db/test/metadataPortableD1Support.ts'='2C33AAA363D5FA113DC71DD64B8E002C923344214FA30D8940352D476CBA8D11'
  'packages/db/test/runMetadataPortableD1.ts'='12043085122852C9FDCC18E4079CEBB1FA35E74CC37C4A90368D0B8CBBB4736F'
  'packages/db/vitest.portable-d1.config.ts'='EA587305EB2D3C7C2BA9CA633490E77DE86B77DC856FF029424AEFE8D886850A'
  'packages/db/test/metadataPortableD1.prepared.d1.ts'='9C0C92D318133662B243889B07A22B65DC10DE43ACFE3D0987876C9C522AAF7E'
  'packages/db/test/postgresHarness.ts'='0D8B333E7D31B48DCD54B90D6D1B6826903A990BEF40CB6181E49B38C970138B'
  'packages/db/test/dockerTestSupport.ts'='269BA6CD0123DC541675D8A49EFC88BFD5D7DA009603B5F0A4F33BC083BBB2BB'
  'packages/db/package.json'='03B3CBD84C0AFA561A26990555341A2B6FF0A5D94414E7759EDD0BC413CA351E'
  'tools/mp007-d1d/audit-prepared-readonly.mjs'='5150DFA081110FF5245CE664CDC8405C747256544B63E6D895E280F48F78A459'
  'tools/mp007-d1d/preflight-once-2026-10-31.ps1'='D93CC69784814A116BA680FA5AC8151FDA43A1F688C0139BCAD74023C15C8EA8'
  'tools/mp007-d1d/readonly-preflight-execution-2026-10-31.json'='214AC178AFDBB29F971B0E64361B3446CAC9B6752A7E3AFA8CE9E9ECCB642B47'
  'tools/mp007-d1d/fixtures/inventory.sanitized.json'='60A3291C24178209AB58A77490816F8F89F37B32A451123029713101ED255BD4'
  'tools/mp007-d1d/postcreation-inventory-diagnostic-2026-10-30.json'='8119412D0A9F56D00394483DC22681DDE81AC3872867F56A6424F4361D58C638'
 }
 foreach($path in $pins.Keys){$digest=(Get-FileHash $path -Algorithm SHA256).Hash;Assert-Preflight ($digest -ceq $pins[$path]) 'D1_REVIEWED_SOURCE_CHANGED';$record.sourceHashes+=@([ordered]@{path=$path;sha256=$digest})}
 . (Join-Path $PSScriptRoot 'inventory.ps1')
 $head=(& git -c safe.directory=C:/Users/Administrator/Desktop/playground/Market_Pigeon rev-parse HEAD)
 Assert-Preflight ($LASTEXITCODE -eq 0 -and $head -ceq '892308907839c1264a860be86cfe0ff24dadf792') 'D1_HEAD_CHANGED'
 foreach($ref in @('origin/main','FETCH_HEAD')){$sha=(& git -c safe.directory=C:/Users/Administrator/Desktop/playground/Market_Pigeon rev-parse $ref);Assert-Preflight ($LASTEXITCODE -eq 0 -and $sha -ceq $head) 'D1_ORIGIN_CHANGED'}
 $diff=@(& git -c safe.directory=C:/Users/Administrator/Desktop/playground/Market_Pigeon diff --name-only HEAD)
 Assert-Preflight ($LASTEXITCODE -eq 0 -and $diff.Count -eq 0) 'D1_TRACKED_SOURCE_CHANGED'
 $record.head=$head
 $accepted=Read-D1AcceptedInventory (Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json')
 $fixture=Get-Content (Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json') -Raw|ConvertFrom-Json
 $bridgeBefore=@($fixture.networks|Where-Object {$_.Name -ceq 'bridge'})[0]
 $bridgeHash=@($accepted.snapshot.networks|Where-Object {$_.name -ceq 'bridge'})[0].sha256
 Assert-Preflight ((Get-D1InventoryHash $bridgeBefore) -ceq $bridgeHash) 'D1_BEFORE_IMAGE_CHANGED'
 $history=Get-Content (Join-Path $PSScriptRoot 'provisioning-execution-2026-10-30.json') -Raw|ConvertFrom-Json
 $record.historicalArtifacts=@(foreach($entry in $history.historicalEvidence){Assert-Preflight ((Get-FileHash $entry.path -Algorithm SHA256).Hash -ceq $entry.sha256) 'D1_HISTORY_CHANGED';[ordered]@{path=$entry.path;sha256=$entry.sha256}})
 $record.stage='corrected_inventory'
 $before=Read-Protected
 Assert-D1InventoryUnchanged $accepted.snapshot $before
 Assert-D1InventoryUnchanged $before (Read-Protected)
 $record.before=[ordered]@{capturedUtc=[DateTime]::UtcNow.ToString('o');sha256=(Get-D1InventoryHash $before);snapshot=$before;repeatedIdentical=$true}
 $record.stage='independent_target_manifest_attestation'
 $prior=Get-Content (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw|ConvertFrom-Json
 $info=Read-ExactTarget
 $imageInfo=ConvertFrom-D1DockerArray (Read-Docker -Arguments @('image','inspect',$image))
 Assert-Preflight ($imageInfo.Count -eq 1 -and $imageInfo[0].Id -ceq $imageId -and $imageInfo[0].Os -ceq 'linux' -and $imageInfo[0].Architecture -ceq 'amd64') 'D1_IMAGE_CHANGED'
 foreach($path in @($private,$targetFile,(Join-Path $private 'creation.json'),(Join-Path $private 'container.cid'))){Assert-Private $path}
 $ancestor=Get-Item -LiteralPath $private
 while($null -ne $ancestor){Assert-Preflight (($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1_PRIVATE_ANCESTOR';$ancestor=$ancestor.Parent}
 Assert-Preflight ((Get-Item $targetFile).Length -eq 354 -and (Get-FileHash $targetFile -Algorithm SHA256).Hash -ceq $manifestHash) 'D1_MANIFEST_CHANGED'
 Assert-Preflight ((Get-FileHash (Join-Path $private 'creation.json') -Algorithm SHA256).Hash -ceq 'DE25D77D374A8B505B62FC761B40DB857CCA29E9B2D943C92ECE7CE258C54A53') 'D1_CREATION_RECEIPT_CHANGED'
 Assert-Preflight (([IO.File]::ReadAllText((Join-Path $private 'container.cid'))).Trim() -ceq $containerId) 'D1_CID_CHANGED'
 $manifest=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($targetFile))
 Assert-Preflight ((@($manifest.PSObject.Properties.Name|Sort-Object) -join ',') -ceq 'kind,target' -and $manifest.kind -ceq 'docker') 'D1_MANIFEST_KIND'
 $target=$manifest.target
 Assert-Preflight ((@($target.PSObject.Properties.Name|Sort-Object) -join ',') -ceq 'ci,containerId,database,dockerEndpoint,password,port,runId,user' -and
  $target.ci -eq $false -and $target.containerId -ceq $containerId -and $target.runId -ceq $nonce -and $target.port -eq 53780 -and $target.dockerEndpoint -ceq $endpoint -and $target.user -ceq 'mp_b2ba_verify' -and $target.database -ceq 'mp_b2ba_bootstrap' -and $target.password -cmatch '^[0-9a-f]{48}$') 'D1_MANIFEST_TARGET'
 Assert-Preflight ($info.Id -ceq $containerId -and $info.Name -ceq $prior.target.name -and $info.Created -ceq $prior.target.created -and $info.Image -ceq $imageId -and $info.Config.Image -ceq $image) 'D1_TARGET_IDENTITY'
 foreach($field in @('labels','entrypoint','cmd')){Assert-Preflight ((Get-D1InventoryHash $info.Config.$field) -ceq (Get-D1InventoryHash $prior.target.$field)) 'D1_TARGET_CONFIG_CHANGED'}
 foreach($field in @('hostConfig','mounts','networkSettings')){Assert-Preflight ((Get-D1InventoryHash $info.$field) -ceq (Get-D1InventoryHash $prior.target.$field)) 'D1_TARGET_HOST_CONFIG_CHANGED'}
 Assert-Preflight ($info.Config.Labels.'market-pigeon.b2ba' -ceq $nonce -and $info.Config.Labels.'market-pigeon.purpose' -ceq 'mp007-d1d-prepared') 'D1_TARGET_OWNER'
 Assert-Preflight ($info.State.Running -eq $true -and $info.State.Health.Status -ceq 'healthy' -and -not $info.State.OOMKilled -and $info.RestartCount -eq 0 -and $info.State.StartedAt -ceq $prior.target.state.startedAt) 'D1_TARGET_LIFECYCLE_CHANGED'
 $expectedEnv=@{}
 foreach($entry in $imageInfo[0].Config.Env){$parts=$entry -split '=',2;$expectedEnv[$parts[0]]=$parts[1]}
 $expectedEnv.POSTGRES_USER=$target.user;$expectedEnv.POSTGRES_DB=$target.database;$expectedEnv.POSTGRES_PASSWORD=$target.password
 $expectedEnv.POSTGRES_HOST_AUTH_METHOD='scram-sha-256';$expectedEnv.POSTGRES_INITDB_ARGS='--auth-local=scram-sha-256 --auth-host=scram-sha-256'
 $actualEnv=@{}
 foreach($entry in $info.Config.Env){$parts=$entry -split '=',2;Assert-Preflight ($parts.Count -eq 2 -and -not $actualEnv.ContainsKey($parts[0])) 'D1_TARGET_ENV';$actualEnv[$parts[0]]=$parts[1]}
 Assert-Preflight ($expectedEnv.Count -eq $actualEnv.Count) 'D1_TARGET_ENV'
 foreach($key in $expectedEnv.Keys){Assert-Preflight ($actualEnv.ContainsKey($key) -and $actualEnv[$key] -ceq $expectedEnv[$key]) 'D1_TARGET_ENV'}
 # Keep only the credential-free digest from Get-D1ContainerRecord; no Config,
 # environment, manifest content or full target object is persisted or printed.
 $initialTargetHash=Get-D1InventoryHash (Get-D1ContainerRecord $info)
 $record.attestation=[ordered]@{exactOwnership=$true;exactImage=$true;entrypointAndArguments=$true;exactHostConfigMountsNetworks=$true;environmentMatchesImageAndPrivateManifest=$true;runningHealthy=$true;restarts=0;privateAcl=$true;manifestSha256=$manifestHash;manifestBytes=354;credentialContentsExported=$false;targetRecordSha256=$initialTargetHash}
 $expectedEnv=$null;$actualEnv=$null;$manifest=$null;$target=$null;$info=$null
 Assert-Preflight ((Get-FileHash $targetFile -Algorithm SHA256).Hash -ceq $manifestHash) 'D1_LATE_MANIFEST_CHANGED'
 Assert-D1InventoryUnchanged $accepted.snapshot (Read-Protected)
 $record.stage='dedicated_readonly_preflight'
 Write-NewEvidence $preflightMarkerPath ([ordered]@{event='d1d_pd1_08_fresh_preflight_authorization_consumed';dispatchUtc=[DateTime]::UtcNow.ToString('o');containerId=$containerId;nonce=$nonce;manifestSha256=$manifestHash;maximumInvocations=1;retry=$false;operatorSha256=$record.operatorSha256})
 $record.dedicatedPreflightInvocations=1
 $call=@{exit=$null;bytes=0;overflow=$false;lines=(New-Object 'System.Collections.Generic.List[string]')}
 $timer=[Diagnostics.Stopwatch]::StartNew()
 Invoke-D1Clean {
  $savedPreference=$ErrorActionPreference;$ErrorActionPreference='Continue'
  try {& pnpm.cmd exec tsx tools/mp007-d1d/verify-target.mjs --target-file $targetFile 2>&1|ForEach-Object {
    $line=$_.ToString();$bytes=[Text.Encoding]::UTF8.GetByteCount($line)+1
    if($call.bytes+$bytes -le 65536){$call.lines.Add($line);$call.bytes+=$bytes}else{$call.overflow=$true}
   };$call.exit=$LASTEXITCODE
  } finally {$ErrorActionPreference=$savedPreference}
 }
 $record.preflight=[ordered]@{status='FAIL_OR_INCONCLUSIVE';exitCode=$call.exit;elapsedMs=$timer.Elapsed.TotalMilliseconds;capturedBytes=$call.bytes;overflow=$call.overflow}
 Assert-Preflight ($call.exit -eq 0 -and -not $call.overflow -and $call.lines.Count -eq 1) 'D1_READONLY_PREFLIGHT_FAILED'
 $receipt=ConvertFrom-Json -InputObject $call.lines[0]
 Assert-Preflight ($receipt.event -ceq 'd1d_readonly_preflight_passed' -and $receipt.containerId -ceq $containerId -and $receipt.runId -ceq $nonce -and $receipt.host -ceq '127.0.0.1' -and $receipt.port -eq 53780 -and $receipt.version -eq 160011 -and $receipt.systemIdentifier -ceq '7702549985269162023' -and $receipt.sqlDispatches -eq 5 -and $receipt.settingsVerified -eq 22 -and $receipt.readOnly -eq $true -and $receipt.fixtureInstalled -eq $false -and $receipt.passwordRejection -ceq '28P01' -and $receipt.peerBackends -eq 0 -and $receipt.census.n -eq 0 -and $receipt.census.databases -eq 0 -and $receipt.census.roles -eq 0) 'D1_PREFLIGHT_RECEIPT'
 $record.preflight.status='PASS';$record.preflight.receipt=$receipt
 Write-Host 'D1D_FRESH_PREFLIGHT_PASS'
 $record.beforeResources=Read-ResourceSample
 $gateTarget=Read-ExactTarget
 Assert-Preflight ((Get-D1InventoryHash (Get-D1ContainerRecord $gateTarget)) -ceq $initialTargetHash) 'D1_LATE_TARGET_CHANGED'
 Assert-D1InventoryUnchanged $accepted.snapshot (Read-Protected)
 foreach($entry in $record.sourceHashes){Assert-Preflight ((Get-FileHash $entry.path -Algorithm SHA256).Hash -ceq $entry.sha256) 'D1_LATE_SOURCE_CHANGED'}
 Assert-Preflight ((Get-FileHash $targetFile -Algorithm SHA256).Hash -ceq $manifestHash) 'D1_LATE_MANIFEST_CHANGED'
 $secret=(ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($targetFile))).target.password
 Write-NewEvidence $markerPath ([ordered]@{event='d1d_one_prepared_group_authorization_consumed';dispatchUtc=[DateTime]::UtcNow.ToString('o');containerId=$containerId;nonce=$nonce;systemIdentifier='7702549985269162023';group='prepared';maximumInvocations=1;resolveOwnedPrepared='yes';retry=$false;manifestSha256=$manifestHash;operatorSha256=$record.operatorSha256})
 $record.stage='prepared_group'
 $record.preparedGroupInvocations=1
 $record.fixtureInstalled=$null;$record.preparedWorkExecuted=$null;$record.cleanupExecuted=$null;$record.D1SuitesExecuted=@('prepared')
 $record.launcherCommand='Invoke-D1Clean { pnpm.cmd --filter @market-pigeon/db test:portable-d1 --group prepared --target-file <verified-private-manifest> --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION --resolve-owned-prepared yes }'
 $launch=@{exit=$null;bytes=0;overflow=$false;lines=(New-Object 'System.Collections.Generic.List[string]')}
 $launchClock=[Diagnostics.Stopwatch]::StartNew()
 $record.launchStartedUtc=[DateTime]::UtcNow.ToString('o')
 Invoke-D1Clean {
  $savedPreference=$ErrorActionPreference;$ErrorActionPreference='Continue'
  try {& pnpm.cmd --filter @market-pigeon/db test:portable-d1 --group prepared --target-file $targetFile --execute AUTHORIZED_DISPOSABLE_D1_EXECUTION --resolve-owned-prepared yes 2>&1|ForEach-Object {
    $line=$_.ToString().Replace($secret,'[REDACTED]')
    $line=[regex]::Replace($line,'(?i)\b[0-9a-f]{48,128}\b','[REDACTED_HEX]')
    $size=[Text.Encoding]::UTF8.GetByteCount($line)+1
    if($launch.bytes+$size -le 1048576){$launch.lines.Add($line);$launch.bytes+=$size}else{$launch.overflow=$true}
   };$launch.exit=$LASTEXITCODE
  } finally {$ErrorActionPreference=$savedPreference}
 }
 $secret=$null
 $record.execution=[ordered]@{exitCode=$launch.exit;elapsedMs=$launchClock.Elapsed.TotalMilliseconds;completedUtc=[DateTime]::UtcNow.ToString('o');capturedBytes=$launch.bytes;captureOverflow=$launch.overflow;output=@($launch.lines.ToArray())}
 $record.stage='independent_postrun_readonly_audit'
 # Read-only audit is explicitly authorized after this single run, including a
 # failure. It observes retained work; it never resolves or drops anything.
 $auditCall=@{exit=$null;lines=(New-Object 'System.Collections.Generic.List[string]');bytes=0}
 Invoke-D1Clean {
  $savedPreference=$ErrorActionPreference;$ErrorActionPreference='Continue'
  try{& pnpm.cmd exec tsx tools/mp007-d1d/audit-prepared-readonly.mjs --target-file $targetFile 2>&1|ForEach-Object {$line=$_.ToString();$auditCall.bytes+=[Text.Encoding]::UTF8.GetByteCount($line)+1;if($auditCall.bytes -le 65536){$auditCall.lines.Add($line)}};$auditCall.exit=$LASTEXITCODE}finally{$ErrorActionPreference=$savedPreference}
 }
 $record.postrunAudit=[ordered]@{status='INCONCLUSIVE';exitCode=$auditCall.exit;capturedBytes=$auditCall.bytes}
 if($auditCall.exit -eq 0 -and $auditCall.lines.Count -eq 1 -and $auditCall.bytes -le 65536){
  $auditReceipt=ConvertFrom-Json -InputObject $auditCall.lines[0]
  Assert-Preflight ($auditReceipt.event -ceq 'd1d_independent_postrun_audit' -and $auditReceipt.containerId -ceq $containerId -and $auditReceipt.systemIdentifier -ceq '7702549985269162023' -and $auditReceipt.readOnly -eq $true -and $auditReceipt.completeClusterWideCensus -eq $true -and $auditReceipt.resolutionDispatched -eq $false -and $auditReceipt.fixtureDdlDmlDispatched -eq $false -and $auditReceipt.sqlDispatches -ge 2 -and $auditReceipt.sqlDispatches -le 3) 'D1_POSTRUN_AUDIT_RECEIPT'
  $record.postrunAudit.status='COMPLETE';$record.postrunAudit.receipt=$auditReceipt
 }
 $record.afterResources=Read-ResourceSample
 $record.stage='after_attestation'
 $afterTarget=Read-ExactTarget
 Assert-Preflight ((Get-D1InventoryHash (Get-D1ContainerRecord $afterTarget)) -ceq $initialTargetHash -and $afterTarget.State.Running -eq $true -and $afterTarget.State.Health.Status -ceq 'healthy') 'D1_TARGET_CHANGED_AFTER_PREFLIGHT'
 $after=Read-Protected
 Assert-D1InventoryUnchanged $accepted.snapshot $after
 $record.after=[ordered]@{capturedUtc=[DateTime]::UtcNow.ToString('o');sha256=(Get-D1InventoryHash $after);snapshot=$after;historicalResourcesUnchanged=$true}
 foreach($entry in @($record.sourceHashes)+@($record.historicalArtifacts)){Assert-Preflight ((Get-FileHash $entry.path -Algorithm SHA256).Hash -ceq $entry.sha256) 'D1_LATE_SOURCE_CHANGED'}
 Assert-Preflight ((Get-FileHash $targetFile -Algorithm SHA256).Hash -ceq $manifestHash) 'D1_LATE_MANIFEST_CHANGED'
 foreach($path in @($private,$targetFile,(Join-Path $private 'creation.json'),(Join-Path $private 'container.cid'))){Assert-Private $path}
 $record.remaining=[ordered]@{furtherPreparedExecution='NO_GO_REQUIRES_SEPARATE_REVIEW_AND_AUTHORIZATION';D1Operational='NO_GO';fullD5='NO_GO';productionB2CB='NO_GO';containerRetainedRunning=$true;manualResolutionOrCleanupDispatched=$false}
 $record.status=if($launch.exit -eq 0 -and -not $launch.overflow -and $record.postrunAudit.status -ceq 'COMPLETE' -and $auditReceipt.disposition -ceq 'PRISTINE_CLEANUP_VERIFIED'){'PASS_PENDING_EVIDENCE_REVIEW'}else{'FAIL_OR_INCONCLUSIVE_NO_RETRY'}
 $record.stage='complete'
} catch {
 $code=$_.Exception.Message;if($code -cnotmatch '^D1_[A-Z0-9_]+$'){$code='D1_OPERATOR_INCONCLUSIVE'}
 $record.failureCode=$code;$record.status='FAIL_OR_INCONCLUSIVE_NO_RETRY'
 # No failure-path resolution, process signal, retry, lifecycle action or cleanup.
} finally {
 $record.completedUtc=[DateTime]::UtcNow.ToString('o')
 Write-NewEvidence $evidencePath $record
 $expectedEnv=$null;$actualEnv=$null;$manifest=$null;$target=$null;$info=$null;$afterTarget=$null;$secret=$null
 [ordered]@{event='d1d_prepared_operator_result';status=$record.status;stage=$record.stage;failureCode=$record.failureCode;preflightInvocations=$record.dedicatedPreflightInvocations;preflightStatus=$record.preflight.status;preparedGroupInvocations=$record.preparedGroupInvocations;groupExit=$record.execution.exitCode;auditDisposition=$record.postrunAudit.receipt.disposition;evidence=$evidencePath}|ConvertTo-Json -Compress
}
if($record.status -cne 'PASS_PENDING_EVIDENCE_REVIEW'){exit 1}
