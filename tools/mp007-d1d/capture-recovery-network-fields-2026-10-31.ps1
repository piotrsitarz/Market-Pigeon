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
$outputPath=Join-Path $PSScriptRoot 'recovery-network-target-fields-2026-10-31.json'
if(Test-Path $outputPath){throw 'D1_CAPTURE_ALREADY_EXISTS'}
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
$prior=Get-Content (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw|ConvertFrom-Json
$items=ConvertFrom-D1DockerArray (Read-Exact -Arguments @('inspect',$containerId))
if($items.Count -ne 1 -or $items[0].Id -cne $containerId -or $items[0].Config.Labels.'market-pigeon.b2ba' -cne '2dfeca7d1fec41d28e210f9c013ead09'){throw 'D1_CAPTURE_ID'}
$info=$items[0]
# Do not export raw inspect, Config.Env, health output or process arguments.
$differences=@(Field-Diff $prior.target.hostConfig $info.HostConfig '/HostConfig')
foreach($entry in $differences){
 if($entry.path -match '(?i)password|secret|token|credential|auth'){
  $entry.before=[ordered]@{redacted=$true;sha256=(Get-D1InventoryHash $entry.before)}
  $entry.after=[ordered]@{redacted=$true;sha256=(Get-D1InventoryHash $entry.after)}
 }
}
$rawEvents=Read-Exact -Arguments @('events','--since','2026-10-31T19:10:50Z','--until','2026-10-31T19:12:00Z','--filter','type=container','--filter',('container='+$containerId),'--format','{{json .}}')
$eventLines=@($rawEvents -split '\r?\n'|Where-Object {$_ -ne ''})
if($eventLines.Count -gt 128){throw 'D1_CAPTURE_EVENT_BOUND'}
$events=@(foreach($line in $eventLines){$e=ConvertFrom-Json -InputObject $line;[ordered]@{type=$e.Type;action=$e.Action;id=$e.Actor.ID;time=$e.time;timeNano=$e.timeNano;name=$e.Actor.Attributes.name;image=$e.Actor.Attributes.image;exitCode=$e.Actor.Attributes.exitCode}})
$result=[ordered]@{event='d1d_readonly_recovery_network_target_fields';capturedUtc=[DateTime]::UtcNow.ToString('o');containerId=$containerId;operatorSha256=(Get-FileHash $PSCommandPath -Algorithm SHA256).Hash;hostConfigDifferences=$differences;hostConfigBeforeSha256=(Get-D1InventoryHash $prior.target.hostConfig);hostConfigAfterSha256=(Get-D1InventoryHash $info.HostConfig);networkSettings=$info.NetworkSettings;eventsWindow=[ordered]@{since='2026-10-31T19:10:50Z';until='2026-10-31T19:12:00Z';filterContainer=$containerId;returnedCount=$eventLines.Count;events=$events};sqlConnections=0;sqlDispatches=0;resourceModifications=0;rawInspectExported=$false}
$bytes=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $result -Depth 30 -Compress))
$handle=[IO.File]::Open($outputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
[ordered]@{hostConfigDifferences=$differences;events=$eventLines.Count;sqlConnections=0}|ConvertTo-Json -Depth 12 -Compress

