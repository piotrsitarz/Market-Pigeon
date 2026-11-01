# D1-D operator bookkeeping only. Dot-sourcing performs no I/O and grants no permission.
# Windows PowerShell 5.1 serialization contract: preserve the accepted v1 snapshot hash.
$script:D1InventoryEndpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$script:D1InventoryEngine = '26787845-28d5-4818-bce1-63754faad996'
$script:D1AcceptedInventoryHash = 'c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738'

function Assert-D1Inventory([bool]$Condition, [string]$Code) {
    if (-not $Condition) { throw $Code }
}

function Get-D1InventoryHash($Value) {
    # InputObject avoids pipeline enumeration of an empty/singleton root array.
    $json = ConvertTo-Json -InputObject $Value -Depth 45 -Compress
    Assert-D1Inventory ($null -ne $json) 'D1_INVENTORY_SERIALIZATION'
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        return [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($json))).Replace('-','').ToLowerInvariant()
    } finally { $hash.Dispose() }
}

function ConvertFrom-D1DockerArray([string]$Json) {
    Assert-D1Inventory ($Json.Length -le 524288 -and $Json.TrimStart().StartsWith('[')) 'D1_INVENTORY_JSON_ARRAY'
    try { $parsed = ConvertFrom-Json -InputObject $Json -ErrorAction Stop }
    catch { throw 'D1_INVENTORY_JSON_ARRAY' }
    Assert-D1Inventory ($parsed -is [array]) 'D1_INVENTORY_JSON_ARRAY'
    # Enumerate the parsed root deliberately into a NEW Object[]. Do not wrap the
    # ConvertFrom-Json pipeline itself: that retains a nested root array. Copying
    # also avoids PowerShell's extended array properties (value/Count JSON).
    $items = @(foreach ($entry in $parsed) {
        Assert-D1Inventory ($null -ne $entry -and $entry -is [pscustomobject]) 'D1_INVENTORY_JSON_ITEM'
        $entry
    })
    return ,$items
}

function Get-D1OrderedMounts($Info) {
    Assert-D1Inventory ($null -ne $Info.PSObject.Properties['Mounts'] -and $Info.Mounts -is [array]) 'D1_INVENTORY_MOUNTS'
    $sorted = New-Object 'System.Collections.Generic.SortedDictionary[string,object]' ([StringComparer]::Ordinal)
    foreach ($mount in $Info.Mounts) {
        Assert-D1Inventory ($mount -is [pscustomobject] -and $mount.Type -cin @('volume','bind','tmpfs') -and
            $mount.Destination -is [string] -and $mount.Destination.Length -gt 0 -and
            $mount.Destination.Length -le 4096) 'D1_INVENTORY_MOUNT_IDENTITY'
        $identity = ConvertTo-Json -InputObject @($mount.Destination,$mount.Type,$mount.Name,$mount.Source) -Compress
        Assert-D1Inventory (-not $sorted.ContainsKey($identity)) 'D1_INVENTORY_DUPLICATE_MOUNT'
        $sorted.Add($identity,$mount)
    }
    # Keep ALL mount fields in the protected hash, including Source, RW and Driver.
    $result = @(foreach ($entry in $sorted.Values) { $entry })
    return ,$result
}

function Get-D1ContainerRecord($Info) {
    Assert-D1Inventory ($Info -is [pscustomobject] -and $Info.Id -cmatch '^[0-9a-f]{64}$' -and
        $Info.Name -is [string] -and $Info.Created -is [string] -and
        $Info.Image -cmatch '^sha256:[0-9a-f]{64}$' -and
        $Info.Config -is [pscustomobject] -and $Info.HostConfig -is [pscustomobject] -and
        $Info.NetworkSettings -is [pscustomobject] -and $Info.State -is [pscustomobject] -and
        $Info.State.Status -cin @('created','running','paused','restarting','removing','exited','dead') -and
        $Info.State.StartedAt -is [string] -and $Info.State.FinishedAt -is [string] -and
        $null -ne $Info.State.ExitCode -and $null -ne $Info.RestartCount) 'D1_INVENTORY_CONTAINER'
    $mounts = Get-D1OrderedMounts $Info
    $stable = [ordered]@{
        Id=$Info.Id; Name=$Info.Name; Created=$Info.Created; Image=$Info.Image
        Config=$Info.Config; HostConfig=$Info.HostConfig; Mounts=$mounts
        Networks=$Info.NetworkSettings.Networks; Ports=$Info.NetworkSettings.Ports
    }
    return [ordered]@{
        id=$Info.Id; name=$Info.Name; configAndNetworkSha256=(Get-D1InventoryHash $stable)
        status=$Info.State.Status; started=$Info.State.StartedAt; finished=$Info.State.FinishedAt
        exitCode=$Info.State.ExitCode; restarts=$Info.RestartCount
        mounts=@($mounts | ForEach-Object { [ordered]@{type=$_.Type;name=$_.Name;destination=$_.Destination} })
    }
}

function Get-D1OwnedBridgeProjection($Network, $Owned, $Before, [string]$ExpectedBeforeHash) {
    # Before is an authenticated raw before-image, never a candidate baseline.
    Assert-D1Inventory ($Before -is [pscustomobject] -and $ExpectedBeforeHash -cmatch '^[0-9a-f]{64}$' -and
        (Get-D1InventoryHash $Before) -ceq $ExpectedBeforeHash -and
        $Before.Id -ceq $Network.Id -and $Before.Name -ceq 'bridge' -and $Network.Name -ceq 'bridge') 'D1_INVENTORY_EXCLUSION_BASELINE'
    Assert-D1Inventory ($null -eq $Before.Containers.PSObject.Properties[$Owned.Id] -and
        @($Owned.NetworkSettings.Networks.PSObject.Properties).Count -eq 1 -and
        $null -ne $Owned.NetworkSettings.Networks.PSObject.Properties['bridge']) 'D1_INVENTORY_EXCLUSION_NETWORK'
    $member = $Network.Containers.PSObject.Properties[$Owned.Id].Value
    $endpoint = $Owned.NetworkSettings.Networks.bridge
    Assert-D1Inventory ($member -is [pscustomobject] -and
        (@($member.PSObject.Properties.Name | Sort-Object) -join ',') -ceq 'EndpointID,IPv4Address,IPv6Address,MacAddress,Name' -and
        $member.Name -ceq $Owned.Name.Substring(1) -and $member.EndpointID -cmatch '^[0-9a-f]{64}$' -and
        $member.EndpointID -ceq $endpoint.EndpointID -and $endpoint.NetworkID -ceq $Network.Id -and
        $member.MacAddress -cmatch '^[0-9a-f]{2}(:[0-9a-f]{2}){5}$' -and $member.MacAddress -ceq $endpoint.MacAddress -and
        $member.IPv6Address -ceq '' -and $endpoint.GlobalIPv6Address -ceq '' -and $endpoint.IPv6Gateway -ceq '' -and
        $member.IPv4Address -ceq ($endpoint.IPAddress + '/' + $endpoint.IPPrefixLen) -and
        @($Network.Containers.PSObject.Properties | Where-Object {$_.Value.EndpointID -ceq $member.EndpointID}).Count -eq 1 -and
        @($Network.Containers.PSObject.Properties | Where-Object {$_.Value.IPv4Address -ceq $member.IPv4Address}).Count -eq 1) 'D1_INVENTORY_EXCLUSION_ENDPOINT'
    # This correction is bounded to the reviewed single IPv4 bridge subnet.
    Assert-D1Inventory ($Before.EnableIPv4 -eq $true -and $Before.EnableIPv6 -eq $false -and
        $Before.IPAM.Config -is [array] -and $Before.IPAM.Config.Count -eq 1 -and
        $Before.IPAM.Config[0].Subnet -ceq '172.17.0.0/16' -and
        $Before.IPAM.Config[0].Gateway -ceq '172.17.0.1' -and $endpoint.Gateway -ceq '172.17.0.1' -and
        $endpoint.IPPrefixLen -eq 16 -and $endpoint.IPAddress -cmatch '^172\.17\.([0-9]{1,3})\.([0-9]{1,3})$' -and
        @($Before.Status.IPAM.Subnets.PSObject.Properties).Count -eq 1 -and
        @($Network.Status.IPAM.Subnets.PSObject.Properties).Count -eq 1 -and
        $null -ne $Network.Status.IPAM.Subnets.PSObject.Properties['172.17.0.0/16']) 'D1_INVENTORY_EXCLUSION_SUBNET'
    $ip = $null
    Assert-D1Inventory ([Net.IPAddress]::TryParse($endpoint.IPAddress,[ref]$ip) -and
        $ip.ToString() -ceq $endpoint.IPAddress -and $endpoint.IPAddress -cnotin @('172.17.0.0','172.17.255.255','172.17.0.1')) 'D1_INVENTORY_EXCLUSION_ALLOCATION'
    $oldCounts = $Before.Status.IPAM.Subnets.'172.17.0.0/16'
    $counts = $Network.Status.IPAM.Subnets.'172.17.0.0/16'
    foreach ($value in @($oldCounts.IPsInUse,$oldCounts.DynamicIPsAvailable,$counts.IPsInUse,$counts.DynamicIPsAvailable)) {
        Assert-D1Inventory (($value -is [int] -or $value -is [long]) -and $value -ge 0 -and $value -le 65536) 'D1_INVENTORY_EXCLUSION_ALLOCATION'
    }
    Assert-D1Inventory ($counts.IPsInUse -eq ($oldCounts.IPsInUse + 1) -and
        $counts.DynamicIPsAvailable -eq ($oldCounts.DynamicIPsAvailable - 1)) 'D1_INVENTORY_EXCLUSION_ALLOCATION'
    # Deep copy: the nested status counters and membership on captured inputs
    # and accepted evidence must remain byte-for-byte unchanged.
    $copy = ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $Network -Depth 45 -Compress)
    $copy.Containers.PSObject.Properties.Remove($Owned.Id)
    $copy.Status.IPAM.Subnets.'172.17.0.0/16'.IPsInUse -= 1
    $copy.Status.IPAM.Subnets.'172.17.0.0/16'.DynamicIPsAvailable += 1
    Assert-D1Inventory ((Get-D1InventoryHash $copy) -ceq $ExpectedBeforeHash) 'D1_INVENTORY_DRIFT_REVIEW_REQUIRED'
    return $copy
}

function New-D1InventorySnapshot {
    param(
        [object[]]$Containers, [AllowEmptyCollection()][object[]]$Volumes, [object[]]$Networks,
        [string]$Endpoint, [string]$EngineId,
        [string]$ExcludeOwnedContainerId = '', [string]$OwnershipNonce = '',
        [string[]]$ProtectedContainerIds = @(),
        $OwnedBridgeBefore = $null, [string]$ExpectedBridgeSha256 = ''
    )
    Assert-D1Inventory ($Endpoint -ceq $script:D1InventoryEndpoint -and $EngineId -ceq $script:D1InventoryEngine) 'D1_INVENTORY_ENGINE'
    Assert-D1Inventory ($Containers.Count -ge 1 -and $Containers.Count -le 32 -and
        $Volumes.Count -le 32 -and $Networks.Count -ge 1 -and $Networks.Count -le 16) 'D1_INVENTORY_LIMIT'
    if ($ExcludeOwnedContainerId) {
        Assert-D1Inventory ($ExcludeOwnedContainerId -cmatch '^[0-9a-f]{64}$' -and $OwnershipNonce -cmatch '^[0-9a-f]{32}$' -and
            $ProtectedContainerIds.Count -gt 0 -and $ExcludeOwnedContainerId -cnotin $ProtectedContainerIds) 'D1_INVENTORY_EXCLUSION'
    } else {
        Assert-D1Inventory (-not $OwnershipNonce -and $ProtectedContainerIds.Count -eq 0) 'D1_INVENTORY_EXCLUSION'
    }
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
    $excluded = 0
    $ownedInfo = $null
    $containerRecords = @(foreach ($item in ($Containers | Sort-Object Id)) {
        $record = Get-D1ContainerRecord $item
        Assert-D1Inventory ($seen.Add($item.Id)) 'D1_INVENTORY_DUPLICATE_CONTAINER'
        if ($item.Id -ceq $ExcludeOwnedContainerId) {
            Assert-D1Inventory ($item.Name -ceq "/mp-b2ba-$OwnershipNonce" -and
                $item.Config.Labels.'market-pigeon.b2ba' -ceq $OwnershipNonce -and
                $item.Config.Labels.'market-pigeon.purpose' -ceq 'mp007-d1d-prepared' -and
                $item.Image -ceq 'sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d' -and
                $item.Config.Image -ceq 'postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d') 'D1_INVENTORY_EXCLUSION_OWNER'
            $excluded++
            $ownedInfo = $item
        } else { $record }
    })
    Assert-D1Inventory (-not $ExcludeOwnedContainerId -or $excluded -eq 1) 'D1_INVENTORY_EXCLUSION_ABSENT'
    if ($ExcludeOwnedContainerId) {
        $memberships = @($Networks | Where-Object {$null -ne $_.Containers.PSObject.Properties[$ExcludeOwnedContainerId]})
        Assert-D1Inventory ($memberships.Count -eq 1 -and $memberships[0].Name -ceq 'bridge') 'D1_INVENTORY_EXCLUSION_NETWORK'
    }
    $seen.Clear()
    $volumeRecords = @(foreach ($item in ($Volumes | Sort-Object Name)) {
        Assert-D1Inventory ($item -is [pscustomobject] -and $item.Name -cmatch '^[A-Za-z0-9][A-Za-z0-9_.-]{0,255}$' -and
            $seen.Add($item.Name)) 'D1_INVENTORY_VOLUME'
        [ordered]@{name=$item.Name;sha256=(Get-D1InventoryHash $item)}
    })
    $seen.Clear()
    $networkRecords = @(foreach ($item in ($Networks | Sort-Object Id)) {
        Assert-D1Inventory ($item -is [pscustomobject] -and $item.Id -cmatch '^[0-9a-f]{64}$' -and
            $item.Name -is [string] -and $item.Created -is [string] -and
            $item.Containers -is [pscustomobject] -and $seen.Add($item.Id)) 'D1_INVENTORY_NETWORK'
        $network = $item
        if ($ExcludeOwnedContainerId -and $null -ne $item.Containers.PSObject.Properties[$ExcludeOwnedContainerId]) {
            $network = Get-D1OwnedBridgeProjection $item $ownedInfo $OwnedBridgeBefore $ExpectedBridgeSha256
        }
        [ordered]@{id=$item.Id;name=$item.Name;created=$item.Created;sha256=(Get-D1InventoryHash $network)}
    })
    return [ordered]@{
        format='d1d-readonly-inventory-v1'; endpoint=$Endpoint; engineId=$EngineId
        containers=$containerRecords; volumes=$volumeRecords; networks=$networkRecords
    }
}

function Assert-D1InventoryUnchanged($Expected, $Actual) {
    Assert-D1Inventory ((Get-D1InventoryHash $Expected) -ceq (Get-D1InventoryHash $Actual)) 'D1_INVENTORY_DRIFT_REVIEW_REQUIRED'
}

function Read-D1AcceptedInventory([string]$Path) {
    Assert-D1Inventory ([IO.Path]::IsPathRooted($Path) -and -not $Path.StartsWith('\\')) 'D1_INVENTORY_BASELINE_PATH'
    $file = Get-Item -LiteralPath $Path -Force
    Assert-D1Inventory (-not $file.PSIsContainer -and $file.Length -le 524288 -and
        ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'D1_INVENTORY_BASELINE_FILE'
    try { $record = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($file.FullName)) -ErrorAction Stop }
    catch { throw 'D1_INVENTORY_BASELINE_JSON' }
    Assert-D1Inventory ($record.format -ceq 'd1d-accepted-planning-inventory-v1' -and
        $record.acceptedSnapshotSha256 -ceq $script:D1AcceptedInventoryHash -and
        (Get-D1InventoryHash $record.snapshot) -ceq $record.acceptedSnapshotSha256) 'D1_INVENTORY_BASELINE_INTEGRITY'
    return $record
}

function Get-D1OperatorInventory {
    param(
        [Parameter(Mandatory=$true)][scriptblock]$InvokeDocker,
        [string]$ExcludeOwnedContainerId = '', [string]$OwnershipNonce = '',
        [string[]]$ProtectedContainerIds = @(),
        $OwnedBridgeBefore = $null, [string]$ExpectedBridgeSha256 = ''
    )
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $meter = @{calls=0;bytes=0}
    $read = {
        param([string[]]$Arguments)
        Assert-D1Inventory ($meter.calls -lt 7 -and $clock.Elapsed.TotalSeconds -lt 45) 'D1_INVENTORY_READ_LIMIT'
        $meter.calls++
        $text = (& $InvokeDocker $Arguments) -join "`n"
        $bytes = [Text.Encoding]::UTF8.GetByteCount($text)
        $meter.bytes += $bytes
        Assert-D1Inventory ($bytes -le 524288 -and $meter.bytes -le 2097152 -and
            $clock.Elapsed.TotalSeconds -lt 45) 'D1_INVENTORY_READ_LIMIT'
        return $text
    }
    try { $engine = ConvertFrom-Json -InputObject (& $read -Arguments @('info','--format','{{json .}}')) -ErrorAction Stop }
    catch { throw 'D1_INVENTORY_ENGINE' }
    Assert-D1Inventory ($engine.ID -ceq $script:D1InventoryEngine -and $engine.OSType -ceq 'linux' -and
        $engine.Architecture -ceq 'x86_64') 'D1_INVENTORY_ENGINE'
    $ids = @((& $read -Arguments @('ps','-aq','--no-trunc')) -split '\r?\n' | Where-Object {$_ -ne ''})
    Assert-D1Inventory ($ids.Count -ge 1 -and $ids.Count -le 32 -and
        @($ids | Where-Object {$_ -cnotmatch '^[0-9a-f]{64}$'}).Count -eq 0) 'D1_INVENTORY_CONTAINER_IDS'
    $containers = ConvertFrom-D1DockerArray (& $read -Arguments (@('inspect') + $ids))
    Assert-D1Inventory ($containers.Count -eq $ids.Count -and
        (($containers.Id | Sort-Object) -join ',') -ceq (($ids | Sort-Object) -join ',')) 'D1_INVENTORY_INSPECT_IDS'
    $names = @((& $read -Arguments @('volume','ls','-q')) -split '\r?\n' | Where-Object {$_ -ne ''})
    Assert-D1Inventory ($names.Count -le 32 -and
        @($names | Where-Object {$_ -cnotmatch '^[A-Za-z0-9][A-Za-z0-9_.-]{0,255}$'}).Count -eq 0) 'D1_INVENTORY_VOLUME_NAMES'
    $volumes = @()
    if ($names.Count -gt 0) { $volumes = ConvertFrom-D1DockerArray (& $read -Arguments (@('volume','inspect') + $names)) }
    Assert-D1Inventory ($volumes.Count -eq $names.Count -and
        (($volumes.Name | Sort-Object) -join ',') -ceq (($names | Sort-Object) -join ',')) 'D1_INVENTORY_VOLUME_NAMES'
    $networkIds = @((& $read -Arguments @('network','ls','-q','--no-trunc')) -split '\r?\n' | Where-Object {$_ -ne ''})
    Assert-D1Inventory ($networkIds.Count -ge 1 -and $networkIds.Count -le 16 -and
        @($networkIds | Where-Object {$_ -cnotmatch '^[0-9a-f]{64}$'}).Count -eq 0) 'D1_INVENTORY_NETWORK_IDS'
    $networks = ConvertFrom-D1DockerArray (& $read -Arguments (@('network','inspect') + $networkIds))
    Assert-D1Inventory ($networks.Count -eq $networkIds.Count -and
        (($networks.Id | Sort-Object) -join ',') -ceq (($networkIds | Sort-Object) -join ',')) 'D1_INVENTORY_NETWORK_IDS'
    return New-D1InventorySnapshot -Containers $containers -Volumes $volumes -Networks $networks `
        -Endpoint $script:D1InventoryEndpoint -EngineId $engine.ID `
        -ExcludeOwnedContainerId $ExcludeOwnedContainerId -OwnershipNonce $OwnershipNonce -ProtectedContainerIds $ProtectedContainerIds `
        -OwnedBridgeBefore $OwnedBridgeBefore -ExpectedBridgeSha256 $ExpectedBridgeSha256
}
