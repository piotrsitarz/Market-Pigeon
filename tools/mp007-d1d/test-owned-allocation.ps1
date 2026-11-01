# Offline comparator regressions. No Docker, PostgreSQL or process lifecycle I/O.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'inventory.ps1')
$capture = Get-Content (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw | ConvertFrom-Json
$fixture = Get-Content (Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json') -Raw | ConvertFrom-Json
$acceptedPath = Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json'
$accepted = Read-D1AcceptedInventory $acceptedPath
$acceptedFileHash = (Get-FileHash $acceptedPath -Algorithm SHA256).Hash
$results = New-Object 'System.Collections.Generic.List[object]'
function Check([string]$Name, [bool]$Condition) {
    $results.Add([ordered]@{name=$Name;passed=$Condition})
    if (-not $Condition) { throw ('OWNED_ALLOCATION_TEST_FAILED: ' + $Name) }
}
function Clone($Value) { return ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $Value -Depth 45 -Compress) }
function Specimen {
    $owned = Clone $fixture.containers[0]
    $owned.Id=$capture.target.id; $owned.Name=$capture.target.name
    $owned.Config.Labels=Clone $capture.target.labels; $owned.Config.Image=$capture.target.configuredImage
    $owned.NetworkSettings=Clone $capture.target.networkSettings
    return [pscustomobject]@{owned=$owned;network=(Clone $capture.currentBridge);before=(Clone $capture.beforeBridge);hash=$capture.bridgeFixtureSha256}
}
function Project($Case) { return Get-D1OwnedBridgeProjection $Case.network $Case.owned $Case.before $Case.hash }
$valid=Specimen
$inputHash=Get-D1InventoryHash $valid
Check 'real captured allocation restores authenticated bridge' ((Get-D1InventoryHash (Project $valid)) -ceq $valid.hash)
Check 'deep copy leaves observed and baseline trees unchanged' ((Get-D1InventoryHash $valid) -ceq $inputHash)
$candidate=Clone $capture.protectedSnapshot
@($candidate.networks|Where-Object {$_.name -ceq 'bridge'})[0].sha256=Get-D1InventoryHash (Project $valid)
Check 'full nine-container ten-volume six-network baseline restored' ((Get-D1InventoryHash $candidate) -ceq $accepted.acceptedSnapshotSha256)
foreach($iteration in 1..20) {Check ('deterministic projection '+$iteration) ((Get-D1InventoryHash (Project $valid)) -ceq $valid.hash)}

$mutations=[ordered]@{
 'wrong before hash'={param($c) $c.hash='a'*64}
 'changed before image'={param($c) $c.before.Internal=$true}
 'absent before image'={param($c) $c.before=$null}
 'wrong network ID'={param($c) $c.network.Id='a'*64}
 'wrong network name'={param($c) $c.network.Name='foreign'}
 'missing owned member'={param($c) $c.network.Containers.PSObject.Properties.Remove($c.owned.Id)}
 'foreign extra member'={param($c) $c.network.Containers|Add-Member -NotePropertyName ('a'*64) -NotePropertyValue ([pscustomobject]@{Name='foreign';EndpointID=('b'*64);IPv4Address='172.17.0.3/16'})}
 'duplicate endpoint identity'={param($c) $c.network.Containers|Add-Member -NotePropertyName ('a'*64) -NotePropertyValue (Clone $c.network.Containers.$($c.owned.Id))}
 'foreign name'={param($c) $c.network.Containers.$($c.owned.Id).Name='foreign'}
 'wrong endpoint ID'={param($c) $c.network.Containers.$($c.owned.Id).EndpointID='b'*64}
 'wrong MAC'={param($c) $c.network.Containers.$($c.owned.Id).MacAddress='00:11:22:33:44:55'}
 'unexpected endpoint field'={param($c) $c.network.Containers.$($c.owned.Id)|Add-Member -NotePropertyName Unexpected -NotePropertyValue $true}
 'wrong owned container network ID'={param($c) $c.owned.NetworkSettings.Networks.bridge.NetworkID='b'*64}
 'wrong owned container endpoint ID'={param($c) $c.owned.NetworkSettings.Networks.bridge.EndpointID='b'*64}
 'extra owned container network'={param($c) $c.owned.NetworkSettings.Networks|Add-Member -NotePropertyName foreign -NotePropertyValue ([pscustomobject]@{})}
 'allocation unchanged'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse=3}
 'allocation excessive'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse=5}
 'available unchanged'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.DynamicIPsAvailable=65533}
 'available excessive delta'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.DynamicIPsAvailable=65531}
 'string counter'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse='4'}
 'fractional counter'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse=4.5}
 'negative counter'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse=-1}
 'missing counter'={param($c) $c.network.Status.IPAM.Subnets.'172.17.0.0/16'.PSObject.Properties.Remove('IPsInUse')}
 'extra subnet'={param($c) $c.network.Status.IPAM.Subnets|Add-Member -NotePropertyName '10.0.0.0/24' -NotePropertyValue ([pscustomobject]@{IPsInUse=1;DynamicIPsAvailable=254})}
 'gateway drift'={param($c) $c.network.IPAM.Config[0].Gateway='172.17.0.9'}
 'route configuration drift'={param($c) $c.network.Options|Add-Member -NotePropertyName 'com.docker.network.host_ipv4' -NotePropertyValue '1.2.3.4'}
 'label drift'={param($c) $c.network.Labels|Add-Member -NotePropertyName unexpected -NotePropertyValue 'true'}
 'status schema drift'={param($c) $c.network.Status|Add-Member -NotePropertyName unexpected -NotePropertyValue 'true'}
 'pre-existing endpoint modified'={param($c) $c.before.Containers|Add-Member -NotePropertyName ('a'*64) -NotePropertyValue ([pscustomobject]@{Name='existing'});$c.hash=Get-D1InventoryHash $c.before}
}
foreach($ip in @('172.17.0.0','172.17.0.1','172.17.255.255','172.18.0.2','172.17.999.2','172.17.00.2')) {
 $case=Specimen
 $case.owned.NetworkSettings.Networks.bridge.IPAddress=$ip
 $case.network.Containers.$($case.owned.Id).IPv4Address=$ip+'/16'
 $denied=$false;try{$null=Project $case}catch{$denied=$true}
 Check ('reject inconsistent or reserved allocation '+$ip) $denied
}
foreach($name in $mutations.Keys) {
 $case=Specimen; & $mutations[$name] $case
 $before=Get-D1InventoryHash $case
 $denied=$false;try{$null=Project $case}catch{$denied=$true}
 Check ('reject '+$name) $denied
 Check ('denial preserves input: '+$name) ((Get-D1InventoryHash $case) -ceq $before)
}
Check 'accepted file unchanged after all projections and denials' ((Get-FileHash $acceptedPath -Algorithm SHA256).Hash -ceq $acceptedFileHash)
$report=[ordered]@{event='d1d_owned_allocation_offline_regressions';passed=$results.Count;failed=0;dockerInvoked=$false;postgresConnected=$false;acceptedSnapshotSha256=$accepted.acceptedSnapshotSha256;helperSha256=(Get-FileHash (Join-Path $PSScriptRoot 'inventory.ps1') -Algorithm SHA256).Hash;results=@($results.ToArray())}
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'owned-allocation-validation-2026-10-31.json'),(ConvertTo-Json -InputObject $report -Depth 12),[Text.UTF8Encoding]::new($false))
[ordered]@{passed=$results.Count;failed=0;dockerInvoked=$false;postgresConnected=$false}|ConvertTo-Json -Compress
