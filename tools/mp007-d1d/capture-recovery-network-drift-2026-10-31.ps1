# Bounded read-only exact-owned container fields and historical event window. No SQL.
$ErrorActionPreference='Stop'
$endpoint='npipe:////./pipe/dockerDesktopLinuxEngine'
$containerId='eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d'
. (Join-Path $PSScriptRoot 'inventory.ps1')
function Invoke-D1Clean([scriptblock]$Action) {
 $saved=[Environment]::GetEnvironmentVariables('Process')
 $keep=@('PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','ComSpec','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','XDG_RUNTIME_DIR','DOCKER_CONFIG')
 try{foreach($key in @($saved.Keys)){if($key -notin $keep){[Environment]::SetEnvironmentVariable($key,$null,'Process')}};& $Action}
 finally{foreach($key in @([Environment]::GetEnvironmentVariables('Process').Keys)){if(-not $saved.Contains($key)){[Environment]::SetEnvironmentVariable($key,$null,'Process')}};foreach($key in $saved.Keys){[Environment]::SetEnvironmentVariable($key,$saved[$key],'Process')}}
}
function Read-Exact([string[]]$Arguments){
 $state=@{exit=$null}
 $raw=Invoke-D1Clean {$lines=& docker --host $endpoint @Arguments;$state.exit=$LASTEXITCODE;$lines}
 if($state.exit -ne 0){throw 'D1_CAPTURE_DOCKER_READ'}
 $text=$raw -join ([Environment]::NewLine)
 if([Text.Encoding]::UTF8.GetByteCount($text) -gt 524288){throw 'D1_CAPTURE_BOUND'}
 return $text
}
function Field-Diff($Before,$After,[string]$Path=''){
 if($null -eq $Before -and $null -eq $After){return}
 if($null -ne $Before -and $null -ne $After -and (Get-D1InventoryHash $Before) -ceq (Get-D1InventoryHash $After)){return}
 if($Before -is [pscustomobject] -and $After -is [pscustomobject]){
  $keys=@(@($Before.PSObject.Properties.Name)+@($After.PSObject.Properties.Name)|Sort-Object -Unique)
  foreach($key in $keys){
   $pointer=$Path+'/'+$key.Replace('~','~0').Replace('/','~1')
   if($null -eq $Before.PSObject.Properties[$key] -or $null -eq $After.PSObject.Properties[$key]){
    [ordered]@{path=$pointer;beforePresent=($null -ne $Before.PSObject.Properties[$key]);afterPresent=($null -ne $After.PSObject.Properties[$key]);before=$Before.$key;after=$After.$key}
   }else{Field-Diff $Before.$key $After.$key $pointer}
  }
 }else{[ordered]@{path=$Path;before=$Before;after=$After}}
}
$outputPath=Join-Path $PSScriptRoot 'recovery-network-config-drift-2026-10-31.json'
if(Test-Path $outputPath){throw 'D1_CAPTURE_ALREADY_EXISTS'}
$otherId='140c34ce792149c6fc7f3dab1ebf915a3663fa8a0f804232dae1ac62f72ab1be'
$observed=Get-Content (Join-Path $PSScriptRoot 'recovery-network-snapshot-1-2026-10-31.json') -Raw|ConvertFrom-Json
$accepted=Read-D1AcceptedInventory (Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json')
$fixture=Get-Content (Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json') -Raw|ConvertFrom-Json
$prior=Get-Content (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw|ConvertFrom-Json
$forensic=Get-Content (Join-Path $PSScriptRoot 'prepared-lock-reconciliation-execution-2026-10-31.json') -Raw|ConvertFrom-Json
$items=ConvertFrom-D1DockerArray (Read-Exact -Arguments @('inspect',$containerId,$otherId))
if($items.Count -ne 2 -or @($items|Where-Object {$_.Id -cnotin @($containerId,$otherId)}).Count -ne 0){throw 'D1_CAPTURE_ID'}
$comparisons=@(foreach($item in $items){
 $current=Get-D1ContainerRecord $item
 $last=@($observed.observed.snapshot.containers|Where-Object {$_.id -ceq $item.Id})[0]
 if((Get-D1InventoryHash $current) -cne (Get-D1InventoryHash $last)){throw 'D1_CAPTURE_LATE_DRIFT'}
 # Copy full inspect privately. Restore only known historical DNS/network fields
 # to explain the earlier digest; this is forensic reconstruction, never PASS.
 $copy=ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $item -Depth 45 -Compress)
 if($item.Id -ceq $containerId){
  $beforeHost=$prior.target.hostConfig
  $beforeNetworks=$prior.target.networkSettings.Networks
  $beforePorts=$prior.target.networkSettings.Ports
  $expectedDigest=$forensic.attestation.targetRecordSha256
 }else{
  $original=@($fixture.containers|Where-Object {$_.Id -ceq $otherId})[0]
  $beforeHost=$original.HostConfig
  $beforeNetworks=$original.NetworkSettings.Networks
  $beforePorts=$original.NetworkSettings.Ports
  $expectedDigest=@($accepted.snapshot.containers|Where-Object {$_.id -ceq $otherId})[0].configAndNetworkSha256
 }
 $copy.HostConfig.Dns=$beforeHost.Dns
 $copy.NetworkSettings.Networks=$beforeNetworks
 $copy.NetworkSettings.Ports=$beforePorts
 $restored=Get-D1ContainerRecord $copy
 $configMatches=$false
 if($item.Id -ceq $otherId){$configMatches=$restored.configAndNetworkSha256 -ceq $expectedDigest}
 # The owned historical artifact stores the entire container-record digest.
 if($item.Id -ceq $containerId){
  $copy.State.Status='running';$copy.State.FinishedAt='0001-01-01T00:00:00Z';$copy.State.ExitCode=0
  $restored=Get-D1ContainerRecord $copy
  $configMatches=(Get-D1InventoryHash $restored) -ceq $expectedDigest
 }
 [ordered]@{id=$item.Id;currentRecord=$current;hostConfigDifferences=@(Field-Diff $beforeHost $item.HostConfig '/HostConfig');networkDifferences=@(Field-Diff $beforeNetworks $item.NetworkSettings.Networks '/NetworkSettings/Networks');portDifferences=@(Field-Diff $beforePorts $item.NetworkSettings.Ports '/NetworkSettings/Ports');privateInverseReconstructionMatchesHistorical=$configMatches;historicalDigest=$expectedDigest;reconstructedConfigAndNetworkSha256=$restored.configAndNetworkSha256;limitation='Offline inverse reconstruction only; never accepts drift or rewrites an observed or accepted snapshot.'}
 $copy=$null;$item=$null
})
$result=[ordered]@{event='d1d_readonly_recovery_network_config_drift';capturedUtc=[DateTime]::UtcNow.ToString('o');operatorSha256=(Get-FileHash $PSCommandPath -Algorithm SHA256).Hash;comparisons=$comparisons;sqlConnections=0;resourceModifications=0;rawInspectExported=$false}
$bytes=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $result -Depth 35 -Compress))
$handle=[IO.File]::Open($outputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
[ordered]@{reconstructions=@($comparisons|Select-Object id,privateInverseReconstructionMatchesHistorical);sqlConnections=0}|ConvertTo-Json -Compress
