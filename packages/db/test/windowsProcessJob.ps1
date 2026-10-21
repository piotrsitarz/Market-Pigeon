# Test-only process containment using documented Win32 Job Object APIs.
# The child is assigned while suspended; descendants cannot break away.
param([string]$NodePath, [string]$EncodedArguments, [int]$WorkMs, [int]$GraceMs, [int]$ForceMs)
$ErrorActionPreference = 'Stop'
try {
  Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;
using System.Diagnostics;
public static class B2baProcessJob {
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
    public long ProcessTime, JobTime; public uint Flags; public UIntPtr Min, Max;
    public uint Active; public UIntPtr Affinity; public uint Priority, Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong A,B,C,D,E,F; }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {
    public BasicLimits Basic; public IoCounters Io; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
  }
  [StructLayout(LayoutKind.Sequential)] struct Accounting {
    public long A,B,C,D; public uint PageFaults, Total, Active, Terminated;
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Startup {
    public int Size; public string Reserved, Desktop, Title; public int X,Y,W,H,XC,YC,Fill,Flags;
    public short Show, ReservedSize; public IntPtr ReservedBytes, Input, Output, Error;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr Process, Thread; public uint Pid, Tid; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int type, ref ExtendedLimits info, uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int type, out Accounting info, uint size, IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, StringBuilder command, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo process);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int id);
  static void Require(bool value) { if (!value) throw new Exception("B2BA_WINDOWS_JOB_FAILED"); }
  static string Quote(string value) {
    var result = new StringBuilder("\""); int slashes = 0;
    foreach (char ch in value) {
      if (ch == '\\') { slashes++; continue; }
      if (ch == '"') { result.Append('\\', slashes*2+1); result.Append(ch); }
      else { result.Append('\\', slashes); result.Append(ch); }
      slashes = 0;
    }
    result.Append('\\', slashes*2); return result.Append('"').ToString();
  }
  static Accounting Count(IntPtr job) {
    Accounting result; Require(QueryInformationJobObject(job, 1, out result, (uint)Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero));
    return result;
  }
  public static int Run(string node, string[] args, int work, int grace, int force) {
    IntPtr job = IntPtr.Zero; ProcessInfo process = new ProcessInfo(); bool assigned = false;
    string stage = "create";
    try {
      job = CreateJobObject(IntPtr.Zero, null); Require(job != IntPtr.Zero);
      var limits = new ExtendedLimits(); limits.Basic.Flags = 0x2000; // KILL_ON_JOB_CLOSE, no breakaway flags.
      Require(SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedLimits))));
      var startup = new Startup(); startup.Size = Marshal.SizeOf(typeof(Startup)); startup.Flags = 0x100;
      startup.Input = GetStdHandle(-10); startup.Output = GetStdHandle(-11); startup.Error = startup.Output;
      var command = new StringBuilder(Quote(node)); foreach (string arg in args) command.Append(" ").Append(Quote(arg));
      Require(CreateProcess(node, command, IntPtr.Zero, IntPtr.Zero, true, 0x08000004, IntPtr.Zero, null, ref startup, out process));
      Require(AssignProcessToJobObject(job, process.Process)); assigned = true;
      Require(ResumeThread(process.Thread) != 0xffffffff);
      stage = "work";
      bool timeout = WaitForSingleObject(process.Process, (uint)work) == 258;
      if (timeout) {
        // Cooperative stdin request is sent by the controller. Windows has no POSIX SIGTERM.
        Console.WriteLine("B2BA_PROCESS_GRACE"); Console.Out.Flush();
        WaitForSingleObject(process.Process, (uint)grace);
      }
      stage = "terminate";
      bool forced = Count(job).Active != 0;
      if (forced) Require(TerminateJobObject(job, 1));
      var forceElapsed = Stopwatch.StartNew();
      Accounting accounting;
      stage = "reap";
      do { accounting = Count(job); if (accounting.Active == 0 && WaitForSingleObject(process.Process, 0) == 0) break; Thread.Sleep(10); } while (forceElapsed.ElapsedMilliseconds < force);
      Require(accounting.Active == 0); Require(WaitForSingleObject(process.Process, 0) == 0);
      stage = "exit_code";
      uint code; Require(GetExitCodeProcess(process.Process, out code));
      Console.WriteLine("B2BA_PROCESS_RESULT:{\"code\":"+(timeout ? 1 : code)+",\"timedOut\":"+timeout.ToString().ToLowerInvariant()+",\"forced\":"+forced.ToString().ToLowerInvariant()+",\"treeClean\":true,\"totalProcesses\":"+accounting.Total+"}");
      return timeout ? 1 : (int)code;
    } catch {
      Console.WriteLine("B2BA_PROCESS_RESULT:{\"code\":1,\"treeClean\":false,\"failureStage\":\""+stage+"\"}"); return 1;
    } finally {
      // Failed assignment is still our suspended child; never terminate another process by PID.
      if (!assigned && process.Process != IntPtr.Zero) TerminateProcess(process.Process, 1);
      if (job != IntPtr.Zero) CloseHandle(job);
      if (process.Thread != IntPtr.Zero) CloseHandle(process.Thread);
      if (process.Process != IntPtr.Zero) CloseHandle(process.Process);
    }
  }
}
'@ -ErrorAction Stop
  $childArguments = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($EncodedArguments)) | ConvertFrom-Json
  $resultCode = [B2baProcessJob]::Run($NodePath, [string[]]$childArguments, $WorkMs, $GraceMs, $ForceMs)
  exit $resultCode
} catch {
  [Console]::WriteLine('B2BA_PROCESS_RESULT:{"code":1,"treeClean":false}')
  exit 1
}
