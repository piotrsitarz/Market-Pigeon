# Authorized read-only Docker network reconciliation. No Docker exec or SQL path.
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $repo
. (Join-Path $PSScriptRoot 'inventory.ps1')
$endpoint='npipe:////./pipe/dockerDesktopLinuxEngine'
$containerId='eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d'
$nonce='2dfeca7d1fec41d28e210f9c013ead09'
$private=Join-Path $env:LOCALAPPDATA ('Temp\mp-d1d-'+$nonce)
$targetFile=Join-Path $private 'target.json'
$acceptedPath=Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json'
$accepted=Read-D1AcceptedInventory $acceptedPath
$fixture=Get-Content (Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json') -Raw|ConvertFrom-Json
$bridgeBefore=@($fixture.networks|Where-Object {$_.Name -ceq 'bridge'})[0]
$bridgeHash=@($accepted.snapshot.networks|Where-Object {$_.name -ceq 'bridge'})[0].sha256
$prior=Get-Content (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw|ConvertFrom-Json
function Assert-Preflight([bool]$Condition,[string]$Code){if(-not $Condition){throw $Code}}
function Write-NewCapture([string]$Path,$Value){
 $bytes=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Value -Depth 45 -Compress))
 Assert-Preflight ($bytes.Length -le 524288) 'D1_CAPTURE_BOUND'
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
 # Docker inventory calls only. The bounded Phase A helper owns read-only
 # Docker control-data calls and the one exact authorized SQL resolution.
 Assert-Preflight ($Arguments[0] -cin @('info','ps','inspect','image','volume','network')) 'D1_READONLY_COMMAND'
 $readState=@{exit=$null}
 $raw=Invoke-D1Clean {$lines=& docker --host $endpoint @Arguments; $readState.exit=$LASTEXITCODE; $lines}
 Assert-Preflight ($readState.exit -eq 0) 'D1_DOCKER_READ_FAILED'
 $text=$raw -join ([Environment]::NewLine)
 Assert-Preflight ($text.Length -le 524288) 'D1_DOCKER_READ_BOUND'
 if($Arguments[0] -ceq 'info'){$script:capturedEngine=ConvertFrom-Json -InputObject $text}
 if($Arguments[0] -ceq 'inspect'){$script:capturedContainers=ConvertFrom-D1DockerArray $text}
 if($Arguments[0] -ceq 'volume' -and $Arguments[1] -ceq 'inspect'){$script:capturedVolumes=ConvertFrom-D1DockerArray $text}
 if($Arguments[0] -ceq 'network' -and $Arguments[1] -ceq 'inspect'){$script:capturedNetworks=ConvertFrom-D1DockerArray $text}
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
Assert-Preflight ((Get-FileHash $acceptedPath -Algorithm SHA256).Hash -ceq 'A4867EF8FA4EDAB826307FFBABB114FDF4521A40803CD73AB0CF5184D904F11B') 'D1_BASELINE_CHANGED'
Assert-Preflight ((Get-FileHash (Join-Path $PSScriptRoot 'inventory.ps1') -Algorithm SHA256).Hash -ceq 'E41EC357A1F9BEF0BC14FF2C42F0B8108BAA776008A7D14AFB8DEF77578E836E') 'D1_COMPARATOR_CHANGED'
Assert-Preflight ((Get-FileHash (Join-Path $PSScriptRoot 'recovery-phase-a-execution-2026-10-31.json') -Algorithm SHA256).Hash -ceq '95455CDA5BEC6D53634297C22BFABF8693D4C7DECDC3106713A0C67FD9B22E63') 'D1_FAILURE_CHANGED'
foreach($iteration in 1..2){Assert-Preflight (-not (Test-Path (Join-Path $PSScriptRoot ('recovery-network-snapshot-'+$iteration+'-2026-10-31.json')))) 'D1_CAPTURE_ALREADY_EXISTS'}
foreach($iteration in 1..2){
 $capture=[ordered]@{event='d1d_readonly_recovery_network_snapshot';capturedUtc=[DateTime]::UtcNow.ToString('o');iteration=$iteration;operatorSha256=(Get-FileHash $PSCommandPath -Algorithm SHA256).Hash;comparatorSha256=(Get-FileHash (Join-Path $PSScriptRoot 'inventory.ps1') -Algorithm SHA256).Hash;sqlConnections=0;sqlDispatches=0;dockerExecInvocations=0;resourcesModified=$false}
 $script:capturedEngine=$null;$script:capturedContainers=@();$script:capturedVolumes=@();$script:capturedNetworks=@()
 try{
  try{
   $normalized=Get-D1OperatorInventory -InvokeDocker ${function:Read-Docker} -ExcludeOwnedContainerId $containerId -OwnershipNonce $nonce -ProtectedContainerIds @($accepted.snapshot.containers.id) -OwnedBridgeBefore $bridgeBefore -ExpectedBridgeSha256 $bridgeHash
   Assert-D1InventoryUnchanged $accepted.snapshot $normalized
   $capture.comparator=[ordered]@{status='PASS';normalizedSha256=(Get-D1InventoryHash $normalized);snapshot=$normalized}
  }catch{
   $code=$_.Exception.Message;if($code -cnotmatch '^D1_[A-Z0-9_]+$'){$code='D1_CAPTURE_COMPARATOR_INCONCLUSIVE'}
   $capture.comparator=[ordered]@{status='DENIED';code=$code}
  }
  Assert-Preflight ($null -ne $script:capturedEngine -and $script:capturedContainers.Count -gt 0 -and $script:capturedNetworks.Count -gt 0) 'D1_CAPTURE_INCOMPLETE'
  $capture.engine=[ordered]@{endpoint=$endpoint;id=$script:capturedEngine.ID;serverVersion=$script:capturedEngine.ServerVersion;osType=$script:capturedEngine.OSType;architecture=$script:capturedEngine.Architecture}
  # Unexcluded diagnostic view; never accepted as a normalized baseline.
  $all=New-D1InventorySnapshot -Containers $script:capturedContainers -Volumes $script:capturedVolumes -Networks $script:capturedNetworks -Endpoint $endpoint -EngineId $script:capturedEngine.ID
  $capture.observed=[ordered]@{sha256=(Get-D1InventoryHash $all);snapshot=$all}
  $capture.networks=@($script:capturedNetworks|Sort-Object Id)
  $owned=@($script:capturedContainers|Where-Object {$_.Id -ceq $containerId})
  Assert-Preflight ($owned.Count -eq 1) 'D1_CAPTURE_TARGET_ABSENT'
  $info=$owned[0]
  $capture.owned=[ordered]@{id=$info.Id;name=$info.Name;created=$info.Created;imageId=$info.Image;configuredImage=$info.Config.Image;labelsMatch=((Get-D1InventoryHash $info.Config.Labels) -ceq (Get-D1InventoryHash $prior.target.labels));entrypointMatch=((Get-D1InventoryHash $info.Config.Entrypoint) -ceq (Get-D1InventoryHash $prior.target.entrypoint));argumentsMatch=((Get-D1InventoryHash $info.Config.Cmd) -ceq (Get-D1InventoryHash $prior.target.cmd));hostConfigMatch=((Get-D1InventoryHash $info.HostConfig) -ceq (Get-D1InventoryHash $prior.target.hostConfig));mountsMatch=((Get-D1InventoryHash $info.Mounts) -ceq (Get-D1InventoryHash $prior.target.mounts));networkSettings=$info.NetworkSettings;state=[ordered]@{status=$info.State.Status;running=$info.State.Running;paused=$info.State.Paused;restarting=$info.State.Restarting;oomKilled=$info.State.OOMKilled;dead=$info.State.Dead;pid=$info.State.Pid;exitCode=$info.State.ExitCode;errorPresent=([string]$info.State.Error -cne '');startedAt=$info.State.StartedAt;finishedAt=$info.State.FinishedAt;restarts=$info.RestartCount;healthStatus=$info.State.Health.Status};containerRecord=(Get-D1ContainerRecord $info)}
  Assert-Preflight ($info.Name -ceq ('/mp-b2ba-'+$nonce) -and $info.Created -ceq $prior.target.created -and $info.Config.Labels.'market-pigeon.b2ba' -ceq $nonce -and $info.Config.Labels.'market-pigeon.purpose' -ceq 'mp007-d1d-prepared') 'D1_CAPTURE_OWNER'
  $image='postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d'
  $imageInfo=ConvertFrom-D1DockerArray (Read-Docker -Arguments @('image','inspect',$image))
  Assert-Preflight ($imageInfo.Count -eq 1 -and $imageInfo[0].Id -ceq ('sha256:'+($image -split '@sha256:')[1]) -and $imageInfo[0].Os -ceq 'linux' -and $imageInfo[0].Architecture -ceq 'amd64' -and $info.Image -ceq $imageInfo[0].Id -and $info.Config.Image -ceq $image) 'D1_CAPTURE_IMAGE'
  foreach($path in @($private,$targetFile,(Join-Path $private 'creation.json'),(Join-Path $private 'container.cid'))){Assert-Private $path}
  $ancestor=Get-Item -LiteralPath $private
  while($null -ne $ancestor){Assert-Preflight (($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1_CAPTURE_ANCESTOR';$ancestor=$ancestor.Parent}
  Assert-Preflight ((Get-Item $targetFile).Length -eq 354 -and (Get-FileHash $targetFile -Algorithm SHA256).Hash -ceq '1A1B278032B4FEFA161378872E04554EA1879DD168126D8012F3B81E590D8A07') 'D1_CAPTURE_MANIFEST'
  Assert-Preflight ((Get-FileHash (Join-Path $private 'creation.json') -Algorithm SHA256).Hash -ceq 'DE25D77D374A8B505B62FC761B40DB857CCA29E9B2D943C92ECE7CE258C54A53' -and ([IO.File]::ReadAllText((Join-Path $private 'container.cid'))).Trim() -ceq $containerId) 'D1_CAPTURE_RECEIPT'
  $manifest=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($targetFile))
  $target=$manifest.target
  Assert-Preflight ($manifest.kind -ceq 'docker' -and $target.containerId -ceq $containerId -and $target.runId -ceq $nonce -and $target.port -eq 53780 -and $target.dockerEndpoint -ceq $endpoint -and $target.user -ceq 'mp_b2ba_verify' -and $target.database -ceq 'mp_b2ba_bootstrap') 'D1_CAPTURE_MANIFEST_TARGET'
  $expectedEnv=@{};foreach($entry in $imageInfo[0].Config.Env){$parts=$entry -split '=',2;$expectedEnv[$parts[0]]=$parts[1]}
  $expectedEnv.POSTGRES_USER=$target.user;$expectedEnv.POSTGRES_DB=$target.database;$expectedEnv.POSTGRES_PASSWORD=$target.password
  $expectedEnv.POSTGRES_HOST_AUTH_METHOD='scram-sha-256';$expectedEnv.POSTGRES_INITDB_ARGS='--auth-local=scram-sha-256 --auth-host=scram-sha-256'
  $actualEnv=@{};foreach($entry in $info.Config.Env){$parts=$entry -split '=',2;Assert-Preflight ($parts.Count -eq 2 -and -not $actualEnv.ContainsKey($parts[0])) 'D1_CAPTURE_ENV';$actualEnv[$parts[0]]=$parts[1]}
  Assert-Preflight ($expectedEnv.Count -eq $actualEnv.Count) 'D1_CAPTURE_ENV'
  foreach($key in $expectedEnv.Keys){Assert-Preflight ($actualEnv.ContainsKey($key) -and $actualEnv[$key] -ceq $expectedEnv[$key]) 'D1_CAPTURE_ENV'}
  $capture.privateArtifacts=[ordered]@{status='PASS';manifestSha256=(Get-FileHash $targetFile -Algorithm SHA256).Hash;manifestBytes=354;aclAndAncestorsVerified=$true;creationReceiptAndCidVerified=$true;environmentMatchesImageAndManifest=$true;credentialContentsExported=$false;cachedImageVerified=$true}
  $capture.captureStatus='COMPLETE_READONLY'
 }catch{
  $code=$_.Exception.Message;if($code -cnotmatch '^D1_[A-Z0-9_]+$'){$code='D1_CAPTURE_INCONCLUSIVE'}
  $capture.captureStatus='INCONCLUSIVE';$capture.failureCode=$code
 }finally{
  $capture.completedUtc=[DateTime]::UtcNow.ToString('o')
  Write-NewCapture (Join-Path $PSScriptRoot ('recovery-network-snapshot-'+$iteration+'-2026-10-31.json')) $capture
  [ordered]@{iteration=$iteration;captureStatus=$capture.captureStatus;comparator=$capture.comparator.status;code=$capture.comparator.code;failureCode=$capture.failureCode;ownedState=$capture.owned.state.status;ownedRunning=$capture.owned.state.running;sqlConnections=0}|ConvertTo-Json -Compress
  $manifest=$null;$target=$null;$expectedEnv=$null;$actualEnv=$null;$info=$null;$script:capturedContainers=@()
 }
}
