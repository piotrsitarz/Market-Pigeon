# Offline analysis of captured, sanitized evidence only. No Docker or SQL calls.
# This demonstrates a proposed exact-target adjustment; it does not alter the
# accepted baseline, production comparator, provisioning recipe or authorization.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'inventory.ps1')
$acceptedPath = Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json'
$acceptedFileBefore = (Get-FileHash -LiteralPath $acceptedPath -Algorithm SHA256).Hash
$accepted = Read-D1AcceptedInventory $acceptedPath
$capture = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'postcreation-inventory-diagnostic-2026-10-30.json') -Raw | ConvertFrom-Json
$attestation = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'postcreation-target-attestation-2026-10-30.json') -Raw | ConvertFrom-Json
$fixture = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json') -Raw | ConvertFrom-Json
$ownedId = 'eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d'
$subnet = '172.17.0.0/16'
$testResults = New-Object 'System.Collections.Generic.List[object]'

function Test-Review([string]$Name, [bool]$Condition) {
    $testResults.Add([ordered]@{ name=$Name; passed=$Condition })
    if (-not $Condition) { throw ('RECONCILIATION_TEST_FAILED: ' + $Name) }
}

function Copy-ReviewJson($Value) {
    return ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $Value -Depth 45 -Compress)
}

function Get-ReviewDiff($Before, $After, [string]$Path = '') {
    if ((Get-D1InventoryHash $Before) -ceq (Get-D1InventoryHash $After)) { return }
    if ($Before -is [pscustomobject] -and $After -is [pscustomobject]) {
        $keys = @(@($Before.PSObject.Properties.Name) + @($After.PSObject.Properties.Name) | Sort-Object -Unique)
        foreach ($key in $keys) {
            $oldProperty = $Before.PSObject.Properties[$key]
            $newProperty = $After.PSObject.Properties[$key]
            $pointer = $Path + '/' + $key.Replace('~','~0').Replace('/','~1')
            if ($null -eq $oldProperty -or $null -eq $newProperty) {
                [ordered]@{path=$pointer;beforePresent=($null -ne $oldProperty);afterPresent=($null -ne $newProperty);before=$Before.$key;after=$After.$key}
            } else { Get-ReviewDiff $Before.$key $After.$key $pointer }
        }
    } else {
        [ordered]@{path=$Path;beforePresent=$true;afterPresent=$true;before=$Before;after=$After}
    }
}

# A deliberately narrow OFFLINE demonstration for this one captured bridge.
# Every counter is checked against its original value BEFORE inverse arithmetic;
# neither status fields nor other network fields are ignored or dropped.
function Get-ReviewProjection($Bridge) {
    Assert-D1Inventory ($Bridge.Id -ceq $capture.beforeBridge.Id -and $Bridge.Name -ceq 'bridge') 'REVIEW_BRIDGE_ID'
    $members = @($Bridge.Containers.PSObject.Properties)
    Assert-D1Inventory ($members.Count -eq 1 -and $members[0].Name -ceq $ownedId) 'REVIEW_ENDPOINT_SET'
    Assert-D1Inventory ((Get-D1InventoryHash $members[0].Value) -ceq (Get-D1InventoryHash $capture.currentBridge.Containers.$ownedId)) 'REVIEW_ENDPOINT_IDENTITY'
    $counts = $Bridge.Status.IPAM.Subnets.$subnet
    $originalCounts = $capture.beforeBridge.Status.IPAM.Subnets.$subnet
    Assert-D1Inventory ($counts.IPsInUse -eq ($originalCounts.IPsInUse + 1) -and
        $counts.DynamicIPsAvailable -eq ($originalCounts.DynamicIPsAvailable - 1)) 'REVIEW_IPAM_ACCOUNTING'
    $result = Copy-ReviewJson $Bridge
    $result.Containers.PSObject.Properties.Remove($ownedId)
    $result.Status.IPAM.Subnets.$subnet.IPsInUse -= 1
    $result.Status.IPAM.Subnets.$subnet.DynamicIPsAvailable += 1
    Assert-D1Inventory ((Get-D1InventoryHash $result) -ceq (Get-D1InventoryHash $capture.beforeBridge)) 'REVIEW_NETWORK_OTHER_DRIFT'
    return $result
}

$originalBridgeRecord = @($accepted.snapshot.networks | Where-Object {$_.name -ceq 'bridge'})[0]
$fixtureBridge = @($fixture.networks | Where-Object {$_.Name -ceq 'bridge'})[0]
Test-Review 'accepted file retains original SHA256' ($acceptedFileBefore -ceq 'A4867EF8FA4EDAB826307FFBABB114FDF4521A40803CD73AB0CF5184D904F11B')
Test-Review 'captured fixture bridge exactly authenticates against accepted hash' ((Get-D1InventoryHash $fixtureBridge) -ceq $originalBridgeRecord.sha256)
Test-Review 'before bridge exactly authenticates against accepted hash' ((Get-D1InventoryHash $capture.beforeBridge) -ceq $originalBridgeRecord.sha256)
Test-Review 'first snapshot evidence authenticates' ((Get-D1InventoryHash $capture.protectedSnapshot) -ceq $capture.actualSnapshotSha256)
Test-Review 'second snapshot evidence authenticates' ((Get-D1InventoryHash $attestation.secondSnapshot) -ceq $attestation.secondSnapshotSha256)
Test-Review 'repeated live snapshots identical' ($capture.actualSnapshotSha256 -ceq $attestation.secondSnapshotSha256)
Test-Review 'fixed endpoint and daemon unchanged' ($capture.protectedSnapshot.endpoint -ceq $accepted.snapshot.endpoint -and $capture.protectedSnapshot.engineId -ceq $accepted.snapshot.engineId)
$denied = $false
try { Assert-D1InventoryUnchanged $accepted.snapshot $capture.protectedSnapshot }
catch { $denied = $_.Exception.Message -ceq 'D1_INVENTORY_DRIFT_REVIEW_REQUIRED' }
Test-Review 'unmodified comparator still refuses observed mismatch' $denied

$resourceResults = @(foreach ($kind in @('containers','volumes','networks')) {
    $identity = if ($kind -ceq 'volumes') {'name'} else {'id'}
    Test-Review ($kind + ' exact protected identity set') (
        (($accepted.snapshot.$kind.$identity | Sort-Object) -join ',') -ceq
        (($capture.protectedSnapshot.$kind.$identity | Sort-Object) -join ','))
    foreach ($before in $accepted.snapshot.$kind) {
        $after = @($capture.protectedSnapshot.$kind | Where-Object {$_.$identity -ceq $before.$identity})[0]
        $equal = (Get-D1InventoryHash $before) -ceq (Get-D1InventoryHash $after)
        if ($kind -ceq 'networks' -and $before.name -ceq 'bridge') {
            Test-Review 'only bridge hash differs; bridge identity/name/creation unchanged' (
                -not $equal -and $before.id -ceq $after.id -and $before.name -ceq $after.name -and $before.created -ceq $after.created)
        } else { Test-Review ($kind + ': ' + $before.$identity + ' complete protected record unchanged') $equal }
        [ordered]@{kind=$kind;identity=$before.$identity;name=$before.name;exactRecordEqual=$equal;before=$before;after=$after}
    }
})

$fieldDiff = @(Get-ReviewDiff $capture.beforeBridge $capture.currentBridge)
$expectedPaths = @(('/Containers/' + $ownedId), '/Status/IPAM/Subnets/172.17.0.0~116/IPsInUse', '/Status/IPAM/Subnets/172.17.0.0~116/DynamicIPsAvailable')
Test-Review 'exactly the owned endpoint and two allocation counters differ' (
    $fieldDiff.Count -eq 3 -and (($fieldDiff.path | Sort-Object) -join '|') -ceq (($expectedPaths | Sort-Object) -join '|'))
$projection = Get-ReviewProjection $capture.currentBridge
Test-Review 'strict inverse accounting reproduces full original bridge hash' ((Get-D1InventoryHash $projection) -ceq $originalBridgeRecord.sha256)
$projectedSnapshot = Copy-ReviewJson $capture.protectedSnapshot
@($projectedSnapshot.networks | Where-Object {$_.id -ceq $projection.Id})[0].sha256 = Get-D1InventoryHash $projection
Test-Review 'strict reconciled snapshot reproduces entire accepted inventory hash' ((Get-D1InventoryHash $projectedSnapshot) -ceq $accepted.acceptedSnapshotSha256)
foreach ($iteration in 1..10) {
    Test-Review ('repeat exact-target projection ' + $iteration) ((Get-D1InventoryHash (Get-ReviewProjection $capture.currentBridge)) -ceq $originalBridgeRecord.sha256)
}

# Mutations must remain denied by the proposed narrow projection, including
# changes in static configuration, pre-existing endpoints and status schema.
$mutations = [ordered]@{
    'network identity' = {param($n) $n.Id = ('a' * 64)}
    'network creation' = {param($n) $n.Created = '2026-10-30T20:00:00Z'}
    'network labels' = {param($n) $n.Labels | Add-Member -NotePropertyName unexpected -NotePropertyValue 'true'}
    'network driver option' = {param($n) $n.Options.'com.docker.network.bridge.enable_icc' = 'false'}
    'network IPAM gateway' = {param($n) $n.IPAM.Config[0].Gateway = '172.17.0.9'}
    'extra endpoint' = {param($n) $n.Containers | Add-Member -NotePropertyName ('a' * 64) -NotePropertyValue ([pscustomobject]@{Name='unexpected'})}
    'changed owned endpoint ID' = {param($n) $n.Containers.$ownedId.EndpointID = ('b' * 64)}
    'changed owned endpoint MAC' = {param($n) $n.Containers.$ownedId.MacAddress = '00:11:22:33:44:55'}
    'changed owned endpoint IP' = {param($n) $n.Containers.$ownedId.IPv4Address = '172.17.0.3/16'}
    'excess used allocation' = {param($n) $n.Status.IPAM.Subnets.$subnet.IPsInUse += 1}
    'excess available allocation' = {param($n) $n.Status.IPAM.Subnets.$subnet.DynamicIPsAvailable += 1}
    'extra subnet status' = {param($n) $n.Status.IPAM.Subnets | Add-Member -NotePropertyName '10.0.0.0/24' -NotePropertyValue ([pscustomobject]@{IPsInUse=3;DynamicIPsAvailable=253})}
    'extra status metadata' = {param($n) $n.Status | Add-Member -NotePropertyName unexpected -NotePropertyValue 'true'}
    'missing owned endpoint' = {param($n) $n.Containers.PSObject.Properties.Remove($ownedId)}
}
foreach ($name in $mutations.Keys) {
    $candidate = Copy-ReviewJson $capture.currentBridge
    & $mutations[$name] $candidate
    $rejected = $false
    try { $null = Get-ReviewProjection $candidate } catch { $rejected = $true }
    Test-Review ('deny mutation: ' + $name) $rejected
}
foreach ($name in $attestation.checks.PSObject.Properties.Name) { Test-Review ('independent target attestation: ' + $name) $attestation.checks.$name }

$historical = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'provisioning-execution-2026-10-30.json') -Raw | ConvertFrom-Json
foreach ($entry in @($historical.sourceHashes) + @($historical.historicalEvidence)) {
    if ($entry.path -ceq 'tools/mp007-d1d/inventory.ps1') {
        Test-Review 'authorized helper revision; original receipt pin preserved' (
            $entry.sha256 -ceq '8F94A01B103668E942FD88AF4B9AD8FF6A075C030BF99A7EDB402D3401F41798' -and
            (Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash -ceq 'E41EC357A1F9BEF0BC14FF2C42F0B8108BAA776008A7D14AFB8DEF77578E836E')
    } else { Test-Review ('retained artifact: ' + $entry.path) ((Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash -ceq $entry.sha256) }
}
Test-Review 'original dispatch marker unchanged' ((Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'provisioning-attempt-2026-10-30.json') -Algorithm SHA256).Hash -ceq '46FBD3910FEA0E8FF78C762CE866FC7DAF2299939FD195EA5E6973BACCECE4DE')
Test-Review 'original execution receipt unchanged' ((Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'provisioning-execution-2026-10-30.json') -Algorithm SHA256).Hash -ceq 'BB4A83722870DCCA17F800F93551ABC38E2905F6A42CA84FC0BE15EEB3AF97CF')
Test-Review 'accepted baseline not overwritten' ((Get-FileHash -LiteralPath $acceptedPath -Algorithm SHA256).Hash -ceq $acceptedFileBefore)

$output = [ordered]@{
    format='d1d-postcreation-offline-reconciliation-v1'; analyzedUtc=[DateTime]::UtcNow.ToString('o')
    firstCapturedUtc=$capture.capturedUtc; secondCapturedUtc=$attestation.capturedUtc
    baselineSnapshotSha256=$accepted.acceptedSnapshotSha256; baselineFileSha256=$acceptedFileBefore
    observedProtectedSnapshotSha256=$capture.actualSnapshotSha256
    strictlyReconciledSnapshotSha256=(Get-D1InventoryHash $projectedSnapshot)
    sourceEvidence=@(foreach ($path in @('tools/mp007-d1d/accepted-inventory-2026-10-30.json','tools/mp007-d1d/fixtures/inventory.sanitized.json','tools/mp007-d1d/postcreation-inventory-diagnostic-2026-10-30.json','tools/mp007-d1d/postcreation-target-attestation-2026-10-30.json','tools/mp007-d1d/test-postcreation-reconciliation.ps1')) {
        [ordered]@{path=$path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash}
    })
    resourceComparisons=$resourceResults; bridgeFieldDifferences=$fieldDiff
    beforeBridgeSha256=$originalBridgeRecord.sha256
    currentBridgeSha256=(Get-D1InventoryHash $capture.currentBridge)
    endpointOnlyExcludedBridgeSha256=@($capture.protectedSnapshot.networks | Where-Object {$_.name -ceq 'bridge'})[0].sha256
    strictInverseAccountingBridgeSha256=(Get-D1InventoryHash $projection)
    target=[ordered]@{id=$ownedId;ownershipNonce='2dfeca7d1fec41d28e210f9c013ead09';purpose='mp007-d1d-prepared';host='127.0.0.1';port=53780;checks=$attestation.checks;dockerHealth=$attestation.dockerHealthStatus}
    limitation='The original failing post-creation snapshot was not exported. The same failure is reproduced now, and exact current differences are authenticated against the accepted before-image; transient changes in the uncaptured interval cannot be reconstructed. Docker health is not PostgreSQL preflight.'
    creationEvents='The bounded historical Docker events query returned no matching events; no retained event is claimed as corroboration.'
    proposal='Attest the exact owned endpoint against exact-ID container inspection, require all pre-existing endpoint/configuration fields unchanged, and verify precisely one matching IPv4 allocation (used +1, available -1) before inverse accounting. Reject any other delta or schema ambiguity. Preserve original baseline and failure receipts. Do not drop network Status or ignore the bridge.'
    comparatorModified=$true; preflightExecuted=$false; databaseConnectionsDispatched=0
    readiness=[ordered]@{historicalReconciliation='PASS';currentTarget='NOT_ASSESSED_OFFLINE_ONLY';PD1_08='NO_GO';D1Operational='NO_GO';fullD5='NO_GO';productionB2CB='NO_GO'}
    tests=[ordered]@{passed=$testResults.Count;failed=0;results=@($testResults.ToArray())}
}
$resultPath = Join-Path $PSScriptRoot 'postcreation-reconciliation-validation-2026-10-31.json'
# Only this derived offline report is regenerated. Accepted and original evidence
# files above are never opened for writing.
[IO.File]::WriteAllText($resultPath,(ConvertTo-Json -InputObject $output -Depth 45),[Text.UTF8Encoding]::new($false))
[ordered]@{passed=$testResults.Count;failed=0;bridgeDiff=$fieldDiff;reconciledSnapshotSha256=$output.strictlyReconciledSnapshotSha256;evidence=$resultPath}|ConvertTo-Json -Depth 15
