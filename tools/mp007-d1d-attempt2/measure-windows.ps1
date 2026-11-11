# Read-only probe, invoked only by a later reviewed provider. Never starts Docker/WSL.
param([Parameter(Mandatory=$true)][string]$EncodedBinding)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
try {
    if ($EncodedBinding.Length -gt 8192) { throw 'BOUND' }
    $binding = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($EncodedBinding)) | ConvertFrom-Json
    function Require-PlainPath([string]$p) {
        if ($p -cnotmatch '^[A-Z]:\\[^\x00\r\n]{1,220}$' -or [IO.Path]::GetFullPath($p) -cne $p) { throw 'PATH' }
        $item = Get-Item -Force -LiteralPath $p
        $cursor = $item
        while ($null -ne $cursor) {
            if (($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'REPARSE' }
            if ($cursor.PSIsContainer) { $cursor = $cursor.Parent } else { $cursor = $cursor.Directory }
        }
        return $item
    }
    $vhd = Require-PlainPath $binding.vhdx
    $evidence = Require-PlainPath $binding.evidenceDirectory
    if ($vhd.PSIsContainer -or -not $evidence.PSIsContainer -or $vhd.Extension -cne '.vhdx') { throw 'TYPE' }
    if ($vhd.FullName.StartsWith($evidence.FullName + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'OVERLAP' }
    $disk = @(Get-Volume -FilePath $vhd.FullName)
    $evidenceDisk = @(Get-Volume -FilePath $evidence.FullName)
    if ($disk.Count -ne 1 -or $evidenceDisk.Count -ne 1 -or
        $disk[0].UniqueId -cne $binding.windowsVolumeId -or
        $evidenceDisk[0].UniqueId -cne $binding.windowsVolumeId -or
        $disk[0].HealthStatus -ne 'Healthy' -or $disk[0].OperationalStatus -ne 'OK') { throw 'VOLUME' }
    $null = Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class D1AllocatedBytes {
  [StructLayout(LayoutKind.Sequential)]
  struct FileIdInfo { public ulong Volume; public ulong Low; public ulong High; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern SafeFileHandle CreateFileW(string path, uint access, uint sharing, IntPtr security,
    uint creation, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool GetFileInformationByHandleEx(SafeFileHandle file, int kind, out FileIdInfo info, uint size);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern uint GetCompressedFileSizeW(string path, out uint high);
  [DllImport("kernel32.dll")] static extern void SetLastError(uint error);
  public static ulong Read(string path) {
    SetLastError(0);
    uint high;
    uint low = GetCompressedFileSizeW(path, out high);
    int error = Marshal.GetLastWin32Error();
    if (low == UInt32.MaxValue && error != 0) throw new Win32Exception(error);
    return ((ulong)high << 32) | low;
  }
  public static string Identity(string path) {
    using (SafeFileHandle file = CreateFileW(path, 0x80, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero)) {
      if (file.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
      FileIdInfo info;
      if (!GetFileInformationByHandleEx(file, 18, out info, 24))
        throw new Win32Exception(Marshal.GetLastWin32Error());
      return info.Volume.ToString("x16") + ":" + info.Low.ToString("x16") + info.High.ToString("x16");
    }
  }
}
'@
    $vhdId = [D1AllocatedBytes]::Identity($vhd.FullName)
    $evidenceId = [D1AllocatedBytes]::Identity($evidence.FullName)
    if ($vhdId -cne $binding.vhdxFileId -or $evidenceId -cne $binding.evidenceDirectoryId) { throw 'IDENTITY' }
    [uint64]$evidenceBytes = 0
    $identities = New-Object 'Collections.Generic.HashSet[string]'
    $count = 0
    $directories = New-Object 'Collections.Generic.Queue[string]'
    $directories.Enqueue($evidence.FullName)
    while ($directories.Count -gt 0) {
        foreach ($p in [IO.Directory]::EnumerateFileSystemEntries($directories.Dequeue())) {
            $count++
            if ($count -gt 128) { throw 'EVIDENCE_BOUND' }
            $item = Require-PlainPath $p
            if ($item.PSIsContainer) { $directories.Enqueue($p) }
            else {
                if ($item.Length -gt 1048576) { throw 'EVIDENCE_BOUND' }
                $fileIdentity = [D1AllocatedBytes]::Identity($p)
                if (-not $identities.Add($fileIdentity)) { throw 'DUPLICATE_FILE_ID' }
                $evidenceBytes += [D1AllocatedBytes]::Read($p)
                if ([D1AllocatedBytes]::Identity($p) -cne $fileIdentity) { throw 'IDENTITY_DRIFT' }
            }
        }
    }
    # No guest, VHDX, or evidence byte counts are added to the host free-space counter.
    $result = [ordered]@{
        volumeId = [string]$disk[0].UniqueId
        vhdxFileId = $vhdId
        evidenceDirectoryId = $evidenceId
        availableBytes = ([uint64]$disk[0].SizeRemaining).ToString()
        vhdxAllocatedBytes = ([D1AllocatedBytes]::Read($vhd.FullName)).ToString()
        evidenceAllocatedBytes = $evidenceBytes.ToString()
    }
    if ([D1AllocatedBytes]::Identity($vhd.FullName) -cne $vhdId -or
        [D1AllocatedBytes]::Identity($evidence.FullName) -cne $evidenceId) { throw 'IDENTITY_DRIFT' }
    $json = ConvertTo-Json -InputObject $result -Compress
    if ([Text.Encoding]::UTF8.GetByteCount($json) -gt 4096) { throw 'OUTPUT' }
    [Console]::WriteLine($json)
} catch {
    # Do not export paths, raw errors or native diagnostics.
    [Console]::Error.WriteLine('D1_A2_WINDOWS_MEASUREMENT_FAILED')
    exit 1
}
