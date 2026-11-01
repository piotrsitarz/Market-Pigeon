# Offline only. Reuses the shared comparator and existing regression sources.
# Changes output destinations in memory so historical reports are never rewritten.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'inventory.ps1')
$reportPath=Join-Path $PSScriptRoot 'recovery-network-offline-validation-2026-10-31.json'
if(Test-Path $reportPath){throw 'D1_OFFLINE_REPORT_EXISTS'}
$originalTests=@(
 [ordered]@{source='test-inventory.ps1';oldOutput='';output='';expected=64},
 [ordered]@{source='test-postcreation-reconciliation.ps1';oldOutput='postcreation-reconciliation-validation-2026-10-31.json';output='recovery-network-offline-reconciliation-2026-10-31.json';expected=91},
 [ordered]@{source='test-owned-allocation.ps1';oldOutput='owned-allocation-validation-2026-10-31.json';output='recovery-network-offline-owned-allocation-2026-10-31.json';expected=88}
)
$pins=@(foreach($path in @('accepted-inventory-2026-10-30.json','inventory.ps1','recovery-phase-a-execution-2026-10-31.json','postcreation-reconciliation-validation-2026-10-31.json','owned-allocation-validation-2026-10-31.json','pd1-08-execution-2026-10-31.json','prepared-lock-reconciliation-execution-2026-10-31.json')){
 $full=Join-Path $PSScriptRoot $path;[ordered]@{path=$full;sha256=(Get-FileHash $full -Algorithm SHA256).Hash}
})
$existing=@(foreach($test in $originalTests){
 $path=Join-Path $PSScriptRoot $test.source
 $code=[IO.File]::ReadAllText($path)
 $code=$code.Replace('$PSScriptRoot',("'"+$PSScriptRoot.Replace("'","''")+"'"))
 if($test.oldOutput -ne ''){
  if(Test-Path (Join-Path $PSScriptRoot $test.output)){throw 'D1_OFFLINE_REPORT_EXISTS'}
  $code=$code.Replace($test.oldOutput,$test.output)
 }
 $messages=@(& ([scriptblock]::Create($code)))
 $result=ConvertFrom-Json -InputObject ($messages[-1].ToString())
 if($result.passed -ne $test.expected -or $result.failed -ne 0){throw 'D1_EXISTING_REGRESSION_FAILED'}
 [ordered]@{source=$test.source;sourceSha256=(Get-FileHash $path -Algorithm SHA256).Hash;passed=$result.passed;failed=$result.failed;historicalOutputPreserved=$true;newOutput=$test.output}
})
$accepted=Read-D1AcceptedInventory (Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json')
$fixture=Get-Content (Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json') -Raw|ConvertFrom-Json
$historical=Get-Content (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw|ConvertFrom-Json
$one=Get-Content (Join-Path $PSScriptRoot 'recovery-network-snapshot-1-2026-10-31.json') -Raw|ConvertFrom-Json
$two=Get-Content (Join-Path $PSScriptRoot 'recovery-network-snapshot-2-2026-10-31.json') -Raw|ConvertFrom-Json
$checks=New-Object 'System.Collections.Generic.List[object]'
function Check([string]$Name,[bool]$Passed){$checks.Add([ordered]@{name=$Name;passed=$Passed});if(-not $Passed){throw ('D1_OFFLINE_FAILED: '+$Name)}}
function Clone($Value){return ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $Value -Depth 45 -Compress)}
function Case {
 $f=Clone $fixture
 $owned=Clone $f.containers[0]
 $owned.Id=$historical.target.id;$owned.Name=$historical.target.name
 $owned.Config.Labels=Clone $historical.target.labels;$owned.Config.Image=$historical.target.configuredImage
 $owned.NetworkSettings=Clone $historical.target.networkSettings
 $networks=@(foreach($network in $f.networks){if($network.Name -ceq 'bridge'){Clone $historical.currentBridge}else{$network}})
 return [pscustomobject]@{fixture=$f;owned=$owned;networks=$networks}
}
function Snapshot($Case,[switch]$Baseline){
 if($Baseline){return New-D1InventorySnapshot -Containers $Case.fixture.containers -Volumes $Case.fixture.volumes -Networks $Case.fixture.networks -Endpoint $accepted.snapshot.endpoint -EngineId $accepted.snapshot.engineId}
 $before=@($Case.fixture.networks|Where-Object {$_.Name -ceq 'bridge'})[0]
 return New-D1InventorySnapshot -Containers (@($Case.fixture.containers)+@($Case.owned)) -Volumes $Case.fixture.volumes -Networks $Case.networks -Endpoint $accepted.snapshot.endpoint -EngineId $accepted.snapshot.engineId -ExcludeOwnedContainerId $Case.owned.Id -OwnershipNonce '2dfeca7d1fec41d28e210f9c013ead09' -ProtectedContainerIds @($Case.fixture.containers.Id) -OwnedBridgeBefore $before -ExpectedBridgeSha256 (Get-D1InventoryHash $before)
}
$valid=Case
$expected=Snapshot $valid -Baseline
$inputBefore=Get-D1InventoryHash $valid
Assert-D1InventoryUnchanged $expected (Snapshot $valid)
Check 'exact captured owned endpoint passes full shared snapshot comparator' $true
Check 'successful comparison leaves inputs and before-image unchanged' ((Get-D1InventoryHash $valid) -ceq $inputBefore)
foreach($iteration in 1..10){Check ('deterministic full projection '+$iteration) ((Get-D1InventoryHash (Snapshot $valid)) -ceq (Get-D1InventoryHash $expected))}
$mutations=[ordered]@{
 'missing owned endpoint'={param($c) @($c.networks|Where-Object {$_.Name -ceq 'bridge'})[0].Containers.PSObject.Properties.Remove($c.owned.Id)}
 'extra foreign endpoint'={param($c) @($c.networks|Where-Object {$_.Name -ceq 'bridge'})[0].Containers|Add-Member -NotePropertyName ('a'*64) -NotePropertyValue ([pscustomobject]@{Name='foreign';EndpointID=('b'*64);IPv4Address='172.17.0.3/16';IPv6Address='';MacAddress='00:11:22:33:44:55'})}
 'duplicate owned membership on foreign network'={param($c) $other=@($c.networks|Where-Object {$_.Name -cne 'bridge'})[0];$other.Containers|Add-Member -NotePropertyName $c.owned.Id -NotePropertyValue ([pscustomobject]@{Name='duplicate'})}
 'unexpected used counter'={param($c) @($c.networks|Where-Object {$_.Name -ceq 'bridge'})[0].Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse=5}
 'unexpected available counter'={param($c) @($c.networks|Where-Object {$_.Name -ceq 'bridge'})[0].Status.IPAM.Subnets.'172.17.0.0/16'.DynamicIPsAvailable=65533}
 'mismatched endpoint ID'={param($c) $c.owned.NetworkSettings.Networks.bridge.EndpointID='c'*64}
 'wrong ownership nonce'={param($c) $c.owned.Config.Labels.'market-pigeon.b2ba'='c'*32}
 'foreign network config drift'={param($c) @($c.networks|Where-Object {$_.Name -cne 'bridge'})[0].Labels|Add-Member -NotePropertyName unexpected -NotePropertyValue 'drift'}
 'historical container configuration drift'={param($c) $c.fixture.containers[0].HostConfig.Memory=1}
}
foreach($name in $mutations.Keys){
 $case=Case;& $mutations[$name] $case
 $before=Get-D1InventoryHash $case;$denied=$false
 try{Assert-D1InventoryUnchanged $expected (Snapshot $case)}catch{$denied=$_.Exception.Message -cmatch '^D1_'}
 Check ('deny '+$name) $denied
 Check ('denial leaves captured trees unchanged: '+$name) ((Get-D1InventoryHash $case) -ceq $before)
}
foreach($network in $fixture.networks){
 $original=@($accepted.snapshot.networks|Where-Object {$_.id -ceq $network.Id})[0]
 Check ('raw historical network authenticated: '+$network.Name) ((Get-D1InventoryHash $network) -ceq $original.sha256)
}
Check 'two observed full snapshots have identical declared hashes' ($one.observed.sha256 -ceq $two.observed.sha256)
Check 'first observed snapshot content authenticates' ((Get-D1InventoryHash $one.observed.snapshot) -ceq $one.observed.sha256)
Check 'second observed snapshot content authenticates' ((Get-D1InventoryHash $two.observed.snapshot) -ceq $two.observed.sha256)
Check 'exact current missing membership denied by both captures' ($one.comparator.code -ceq 'D1_INVENTORY_EXCLUSION_NETWORK' -and $two.comparator.code -ceq 'D1_INVENTORY_EXCLUSION_NETWORK')
$ownedId=$one.owned.id
$currentMemberNetworks=@($one.networks|Where-Object {$null -ne $_.Containers.PSObject.Properties[$ownedId]})
Check 'failure reproduced from captured concrete field: zero memberships' ($currentMemberNetworks.Count -eq 0)
foreach($pin in $pins){Check ('unchanged historical file: '+(Split-Path -Leaf $pin.path)) ((Get-FileHash $pin.path -Algorithm SHA256).Hash -ceq $pin.sha256)}
$result=[ordered]@{event='d1d_recovery_network_offline_validation';capturedUtc=[DateTime]::UtcNow.ToString('o');originalTests=$existing;targetedPassed=$checks.Count;targetedFailed=0;results=@($checks.ToArray());sharedComparatorSha256=(Get-FileHash (Join-Path $PSScriptRoot 'inventory.ps1') -Algorithm SHA256).Hash;baselineUnchanged=$true;dockerInvoked=$false;postgresConnected=$false;liveTargetAccepted=$false}
$handle=[IO.File]::Open($reportPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
$bytes=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $result -Depth 20))
try{$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
[ordered]@{originalTests=$existing;targetedPassed=$checks.Count;targetedFailed=0;dockerInvoked=$false;postgresConnected=$false}|ConvertTo-Json -Depth 6 -Compress
