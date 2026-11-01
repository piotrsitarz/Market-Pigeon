# Offline only: sanitized JSON, memory-only Docker stub, no D1/PG/process lifecycle suite.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'inventory.ps1')
$fixturePath = Join-Path $PSScriptRoot 'fixtures/inventory.sanitized.json'
$acceptedPath = Join-Path $PSScriptRoot 'accepted-inventory-2026-10-30.json'
$fixtureText = [IO.File]::ReadAllText($fixturePath)
$script:passed = 0
$script:failed = 0

function Require([bool]$Condition) { if (-not $Condition) { throw 'SPEC_ASSERTION_FAILED' } }
function Copy-Fixture { return ConvertFrom-Json -InputObject $fixtureText }
function Snapshot($Fixture) {
    return New-D1InventorySnapshot -Containers $Fixture.containers -Volumes $Fixture.volumes -Networks $Fixture.networks `
        -Endpoint $script:D1InventoryEndpoint -EngineId $script:D1InventoryEngine
}
function Denied([scriptblock]$Action, [string]$Code = 'D1_INVENTORY_DRIFT_REVIEW_REQUIRED') {
    $caught = ''
    try { $null = & $Action } catch { $caught = $_.Exception.Message }
    Require ($caught -ceq $Code)
}
function Spec([string]$Name, [scriptblock]$Action) {
    try { & $Action; $script:passed++; Write-Output "PASS $Name" }
    catch { $script:failed++; Write-Output "FAIL $Name : $($_.Exception.Message)" }
}
function Drift([scriptblock]$Change) {
    $original = Copy-Fixture
    $changed = Copy-Fixture
    $null = & $Change $changed
    Denied { Assert-D1InventoryUnchanged (Snapshot $original) (Snapshot $changed) }
}

Spec 'empty root remains a concrete array' {
    $items = ConvertFrom-D1DockerArray '[]'
    Require ($items -is [array] -and $items.Count -eq 0)
    Require ((ConvertTo-Json -InputObject $items -Compress) -ceq '[]')
}
Spec 'single inspect root unwraps once and preserves empty Mounts' {
    $items = ConvertFrom-D1DockerArray '[{"Mounts":[]}]'
    Require ($items.Count -eq 1 -and $items[0] -is [pscustomobject] -and $items[0].Mounts -is [array])
    Require ((ConvertTo-Json -InputObject $items -Compress) -ceq '[{"Mounts":[]}]')
}
Spec 'multiple inspect objects remain separate objects' {
    $items = ConvertFrom-D1DockerArray '[{"Mounts":[]},{"Mounts":[]}]'
    Require ($items.Count -eq 2 -and $items[0] -is [pscustomobject] -and $items[1] -is [pscustomobject])
}
foreach ($invalid in @('null','{}','[null]','[[]]','not json','[{}')) {
    Spec "invalid Docker array refuses: $invalid" {
        $code = if ($invalid -cin @('[null]','[[]]')) {'D1_INVENTORY_JSON_ITEM'} else {'D1_INVENTORY_JSON_ARRAY'}
        Denied { ConvertFrom-D1DockerArray $invalid } $code
    }
}
Spec 'oversized Docker response refuses' {
    Denied { ConvertFrom-D1DockerArray ('[' + (' ' * 524288) + ']') } 'D1_INVENTORY_JSON_ARRAY'
}
Spec 'zero/single/two mount records preserve array serialization' {
    $fixture = Copy-Fixture
    foreach ($count in @(0,1,2)) {
        $item = @($fixture.containers | Where-Object { $_.Mounts.Count -eq $count })[0]
        Require ($null -ne $item)
        $mounts = Get-D1OrderedMounts $item
        Require ($mounts -is [array] -and $mounts.Count -eq $count)
        $json = ConvertTo-Json -InputObject ([ordered]@{Mounts=$mounts}) -Depth 20 -Compress
        Require ($json.StartsWith('{"Mounts":['))
    }
}
Spec 'null Mounts is missing provider evidence, never inferred empty' {
    $fixture = Copy-Fixture; $fixture.containers[0].Mounts = $null
    Denied { Snapshot $fixture } 'D1_INVENTORY_MOUNTS'
}
Spec 'collapsed single mount object refuses' {
    $fixture = Copy-Fixture; $fixture.containers[1].Mounts = $fixture.containers[1].Mounts[0]
    Denied { Snapshot $fixture } 'D1_INVENTORY_MOUNTS'
}
Spec 'duplicate mount identity refuses' {
    $fixture = Copy-Fixture; $fixture.containers[1].Mounts = @($fixture.containers[1].Mounts[0],$fixture.containers[1].Mounts[0])
    Denied { Snapshot $fixture } 'D1_INVENTORY_DUPLICATE_MOUNT'
}
Spec 'mount permutation produces identical fingerprints' {
    $a = Copy-Fixture; $b = Copy-Fixture
    [array]::Reverse($b.containers[2].Mounts)
    Assert-D1InventoryUnchanged (Snapshot $a) (Snapshot $b)
}
Spec 'resource listing order produces identical fingerprints' {
    $a = Copy-Fixture; $b = Copy-Fixture
    [array]::Reverse($b.containers); [array]::Reverse($b.volumes); [array]::Reverse($b.networks)
    Assert-D1InventoryUnchanged (Snapshot $a) (Snapshot $b)
}
Spec 'twenty unchanged/reordered captures are identical' {
    $expected = Snapshot (Copy-Fixture)
    foreach ($iteration in 1..20) {
        $next = Copy-Fixture
        if ($iteration % 2) { [array]::Reverse($next.containers[2].Mounts) }
        Assert-D1InventoryUnchanged $expected (Snapshot $next)
    }
}
Spec 'snapshot normalization never mutates captured evidence' {
    $fixture = Copy-Fixture; $before = Get-D1InventoryHash $fixture
    $null = Snapshot $fixture
    Require ((Get-D1InventoryHash $fixture) -ceq $before)
}
foreach ($field in @('Source','Destination','Name','Type','RW','Driver','Propagation')) {
    Spec "mount field remains protected: $field" {
        Drift { param($f)
            $mount = $f.containers[1].Mounts[0]
            $value = if ($field -ceq 'RW') { -not $mount.RW } elseif ($field -ceq 'Type') {'bind'} else {'synthetic-change'}
            if ($null -ne $mount.PSObject.Properties[$field]) { $mount.$field = $value }
            else { $mount | Add-Member -NotePropertyName $field -NotePropertyValue $value }
        }
    }
}
foreach ($field in @('Memory','MemorySwap','NanoCpus','PidsLimit','Privileged','PidMode','NetworkMode','PortBindings','Tmpfs','LogConfig','RestartPolicy')) {
    Spec "host configuration remains protected: $field" {
        Drift { param($f)
            $hostConfig = $f.containers[0].HostConfig
            if ($field -cin @('Memory','MemorySwap','NanoCpus','PidsLimit')) { $hostConfig.$field = 123 }
            elseif ($field -ceq 'Privileged') { $hostConfig.$field = $true }
            elseif ($field -ceq 'PortBindings') { $hostConfig.PortBindings.'5432/tcp'[0].HostIp = '0.0.0.0' }
            elseif ($field -ceq 'Tmpfs') { $hostConfig.Tmpfs.'/var/lib/postgresql/data' = 'rw,size=512m' }
            elseif ($field -ceq 'LogConfig') { $hostConfig.LogConfig.Config.compress = 'true' }
            elseif ($field -ceq 'RestartPolicy') { $hostConfig.RestartPolicy.Name = 'always' }
            else { $hostConfig.$field = 'host' }
        }
    }
}
Spec 'ownership nonce remains protected' { Drift { param($f) $f.containers[0].Config.Labels.'market-pigeon.b2ba' = 'c' * 32 } }
Spec 'purpose label remains protected' { Drift { param($f) $f.containers[0].Config.Labels.'market-pigeon.purpose' = 'other' } }
Spec 'actual image identity remains protected' { Drift { param($f) $f.containers[0].Image = 'sha256:' + ('a' * 64) } }
Spec 'configured image reference remains protected' { Drift { param($f) $f.containers[0].Config.Image = 'postgres:16' } }
Spec 'entrypoint remains protected' { Drift { param($f) $f.containers[0].Config.Entrypoint = @('other-entrypoint') } }
Spec 'command argument order is never sorted away' { Drift { param($f) [array]::Reverse($f.containers[0].Config.Cmd) } }
Spec 'environment values remain protected without being exported' { Drift { param($f) $f.containers[0].Config.Env[0] = 'SYNTHETIC_CHANGED=value' } }
Spec 'published port binding remains protected' { Drift { param($f) $f.containers[1].NetworkSettings.Ports.'5432/tcp'[0].HostPort = '65401' } }
Spec 'full container replacement refuses' { Drift { param($f) $f.containers[0].Id = 'a' * 64 } }
Spec 'container lifecycle transition refuses within the run' { Drift { param($f) $f.containers[0].State.Status = 'running' } }
Spec 'network settings change requires explicit review, never automatic acceptance' {
    Drift { param($f) $f.containers[1].NetworkSettings.Networks.market_pigeon_default.EndpointID = 'a' * 64 }
}
Spec 'newly recreated bridge requires review of a new baseline' {
    Drift { param($f) ($f.networks | Where-Object {$_.Name -ceq 'bridge'}).Id = 'a' * 64 }
}
Spec 'network security configuration remains protected' {
    Drift { param($f) $f.networks[0].Internal = -not $f.networks[0].Internal }
}
Spec 'volume configuration remains protected' { Drift { param($f) $f.volumes[0].Driver = 'other' } }
Spec 'missing volume refuses' { Drift { param($f) $f.volumes = @($f.volumes[0]) } }
Spec 'duplicate container evidence refuses' {
    $f = Copy-Fixture; $f.containers = @($f.containers[0],$f.containers[0])
    Denied { Snapshot $f } 'D1_INVENTORY_DUPLICATE_CONTAINER'
}
Spec 'short IDs refuse' {
    $f = Copy-Fixture; $f.containers[0].Id = $f.containers[0].Id.Substring(0,12)
    Denied { Snapshot $f } 'D1_INVENTORY_CONTAINER'
}
Spec 'remote endpoint refuses' {
    $f = Copy-Fixture
    Denied { New-D1InventorySnapshot -Containers $f.containers -Volumes $f.volumes -Networks $f.networks `
        -Endpoint 'tcp://example.invalid:2375' -EngineId $script:D1InventoryEngine } 'D1_INVENTORY_ENGINE'
}
Spec 'other daemon refuses' {
    $f = Copy-Fixture
    Denied { New-D1InventorySnapshot -Containers $f.containers -Volumes $f.volumes -Networks $f.networks `
        -Endpoint $script:D1InventoryEndpoint -EngineId 'other-daemon' } 'D1_INVENTORY_ENGINE'
}

function Owned-Fixture {
    $f = Copy-Fixture
    $owned = ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $f.containers[0] -Depth 45 -Compress)
    $owned.Id = 'a' * 64; $owned.Name = '/mp-b2ba-' + ('b' * 32)
    $owned.Config.Labels.'market-pigeon.b2ba' = 'b' * 32
    $owned.Config.Labels.'market-pigeon.purpose' = 'mp007-d1d-prepared'
    $f.containers = @($f.containers) + @($owned)
    $bridge = $f.networks | Where-Object {$_.Name -ceq 'bridge'}
    $owned.NetworkSettings.Networks = [pscustomobject]@{bridge=[pscustomobject]@{
        NetworkID=$bridge.Id;EndpointID=('c' * 64);MacAddress='16:02:5d:b2:5c:89';IPAddress='172.17.0.2';IPPrefixLen=16
        Gateway='172.17.0.1';GlobalIPv6Address='';IPv6Gateway=''
    }}
    $bridge.Containers | Add-Member -NotePropertyName $owned.Id -NotePropertyValue ([pscustomobject]@{
        Name=$owned.Name.Substring(1);EndpointID=('c' * 64);MacAddress='16:02:5d:b2:5c:89';IPv4Address='172.17.0.2/16';IPv6Address=''
    })
    $bridge.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse += 1
    $bridge.Status.IPAM.Subnets.'172.17.0.0/16'.DynamicIPsAvailable -= 1
    return $f
}
function Owned-Snapshot($Fixture) {
    $before = @((Copy-Fixture).networks | Where-Object {$_.Name -ceq 'bridge'})[0]
    return New-D1InventorySnapshot -Containers $Fixture.containers -Volumes $Fixture.volumes -Networks $Fixture.networks `
        -Endpoint $script:D1InventoryEndpoint -EngineId $script:D1InventoryEngine `
        -ExcludeOwnedContainerId ('a' * 64) -OwnershipNonce ('b' * 32) -ProtectedContainerIds (Copy-Fixture).containers.Id `
        -OwnedBridgeBefore $before -ExpectedBridgeSha256 (Get-D1InventoryHash $before)
}
Spec 'only exact independently owned addition is excluded' {
    Assert-D1InventoryUnchanged (Snapshot (Copy-Fixture)) (Owned-Snapshot (Owned-Fixture))
}
Spec 'owned exclusion does not mutate captured network membership' {
    $f = Owned-Fixture; $before = Get-D1InventoryHash $f
    $null = Owned-Snapshot $f
    Require ((Get-D1InventoryHash $f) -ceq $before)
}
Spec 'foreign ownership cannot be excluded' {
    $f = Owned-Fixture; $f.containers[-1].Config.Labels.'market-pigeon.b2ba' = 'd' * 32
    Denied { Owned-Snapshot $f } 'D1_INVENTORY_EXCLUSION_OWNER'
}
Spec 'existing protected target cannot be excluded' {
    $f = Copy-Fixture
    Denied { New-D1InventorySnapshot -Containers $f.containers -Volumes $f.volumes -Networks $f.networks `
        -Endpoint $script:D1InventoryEndpoint -EngineId $script:D1InventoryEngine `
        -ExcludeOwnedContainerId $f.containers[0].Id -OwnershipNonce ('b' * 32) -ProtectedContainerIds $f.containers.Id } 'D1_INVENTORY_EXCLUSION'
}
Spec 'owned membership on another network refuses' {
    $f = Owned-Fixture
    $other = $f.networks | Where-Object {$_.Name -ceq 'odoo_default'}
    $other.Containers | Add-Member -NotePropertyName ('a' * 64) -NotePropertyValue ([pscustomobject]@{Name='synthetic'})
    Denied { Owned-Snapshot $f } 'D1_INVENTORY_EXCLUSION_NETWORK'
}
Spec 'unapproved added container still changes the protected fingerprint' {
    Denied { Assert-D1InventoryUnchanged (Snapshot (Copy-Fixture)) (Snapshot (Owned-Fixture)) }
}
Spec 'accepted snapshot retains the exact user-approved SHA-256' {
    $accepted = Read-D1AcceptedInventory $acceptedPath
    Require ((Get-D1InventoryHash $accepted.snapshot) -ceq 'c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738')
    Require ($accepted.lifecycleEvidence.historicalBridgeId -cne ($accepted.snapshot.networks | Where-Object {$_.name -ceq 'bridge'}).id)
}
Spec 'drift denial never overwrites accepted baseline or caller snapshot' {
    $fileBefore = (Get-FileHash -LiteralPath $acceptedPath -Algorithm SHA256).Hash
    $accepted = Read-D1AcceptedInventory $acceptedPath
    $before = Get-D1InventoryHash $accepted.snapshot
    Denied { Assert-D1InventoryUnchanged $accepted.snapshot (Snapshot (Copy-Fixture)) }
    Require ((Get-D1InventoryHash $accepted.snapshot) -ceq $before)
    Require ((Get-FileHash -LiteralPath $acceptedPath -Algorithm SHA256).Hash -ceq $fileBefore)
}
Spec 'memory-only Docker stub captures exactly seven read-only calls' {
    $f = Copy-Fixture
    $calls = New-Object 'System.Collections.Generic.List[string]'
    $invoker = {
        param([string[]]$Arguments)
        $calls.Add(($Arguments -join ' '))
        switch ($Arguments[0]) {
            'info' { return '{"ID":"26787845-28d5-4818-bce1-63754faad996","OSType":"linux","Architecture":"x86_64"}' }
            'ps' { return $f.containers.Id -join "`n" }
            'inspect' { return ConvertTo-Json -InputObject $f.containers -Depth 45 -Compress }
            'volume' {
                if ($Arguments[1] -ceq 'ls') { return $f.volumes.Name -join "`n" }
                return ConvertTo-Json -InputObject $f.volumes -Depth 45 -Compress
            }
            'network' {
                if ($Arguments[1] -ceq 'ls') { return $f.networks.Id -join "`n" }
                return ConvertTo-Json -InputObject $f.networks -Depth 45 -Compress
            }
            default { throw 'SPEC_UNEXPECTED_IO' }
        }
    }
    $actual = Get-D1OperatorInventory -InvokeDocker $invoker
    Assert-D1InventoryUnchanged (Snapshot $f) $actual
    Require ($calls.Count -eq 7)
    Require (@($calls | Where-Object {$_ -match '(^| )(run|create|start|stop|rm|exec)( |$)'}).Count -eq 0)
}

Write-Output (ConvertTo-Json -InputObject ([ordered]@{event='d1d_offline_inventory_tests';passed=$script:passed;failed=$script:failed;dockerInvoked=$false;postgresConnected=$false}) -Compress)
if ($script:failed -gt 0) { exit 1 }
