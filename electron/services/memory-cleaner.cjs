'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
let bridgeTempDirectory = null;

function setMemoryTempDirectory(directory) {
  bridgeTempDirectory = directory ? path.resolve(directory) : null;
}

function ensureTempDirectory() {
  const directory =
    bridgeTempDirectory ||
    path.join(process.env.GAMEDRAW_DATA_DIR || process.env.APPDATA || os.tmpdir(), 'PlayPick', 'temp');
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function powershellPath() {
  return process.env.SystemRoot
    ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    : 'powershell.exe';
}

/**
 * Mirrors the memory optimizer used by PCL-style launchers as closely as a
 * standard user session allows:
 *  - requests SeIncreaseQuotaPrivilege / SeProfileSingleProcessPrivilege;
 *  - when allowed, flushes system memory lists through NtSetSystemInformation;
 *  - always empties the working set of each accessible process as a fallback.
 * It never terminates processes and ignores protected/system processes it
 * cannot open. The heavier system-list pass only runs when Windows grants the
 * privileges, so an ordinary launch does not trigger UAC.
 */
const BRIDGE_SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public class PlayPickMemoryResult
{
    public long AvailableBefore;
    public long AvailableAfter;
    public long FreedBytes;
    public int TrimmedProcesses;
    public int FailedProcesses;
    public bool PrivilegeEnabled;
    public bool SystemPurge;
    public string Mode;
}

public static class PlayPickMemoryBridge
{
    [StructLayout(LayoutKind.Sequential)]
    private struct MEMORYSTATUSEX
    {
        public uint dwLength;
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct TOKEN_PRIVILEGES
    {
        public uint PrivilegeCount;
        public long Luid;
        public uint Attributes;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

    [DllImport("psapi.dll", SetLastError = true)]
    private static extern bool EmptyWorkingSet(IntPtr hProcess);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool LookupPrivilegeValue(string lpSystemName, string lpName, out long lpLuid);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool AdjustTokenPrivileges(
        IntPtr TokenHandle,
        bool DisableAllPrivileges,
        ref TOKEN_PRIVILEGES NewState,
        int BufferLength,
        IntPtr PreviousState,
        IntPtr ReturnLength);

    [DllImport("ntdll.dll")]
    private static extern int NtSetSystemInformation(
        int SystemInformationClass,
        IntPtr SystemInformation,
        int SystemInformationLength);

    private static readonly HashSet<string> ProtectedProcesses = new HashSet<string>(
        StringComparer.OrdinalIgnoreCase)
    {
        "Idle", "System", "Registry", "smss", "csrss", "wininit",
        "services", "lsass", "winlogon", "dwm", "fontdrvhost",
        "Memory Compression", "Secure System"
    };

    private static long GetAvailableBytes()
    {
        MEMORYSTATUSEX status = new MEMORYSTATUSEX();
        status.dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
        if (!GlobalMemoryStatusEx(ref status)) return 0;
        return status.ullAvailPhys > (ulong)long.MaxValue
            ? long.MaxValue
            : (long)status.ullAvailPhys;
    }

    private static bool EnablePrivilege(IntPtr token, string name)
    {
        long luid;
        if (!LookupPrivilegeValue(null, name, out luid)) return false;
        TOKEN_PRIVILEGES state = new TOKEN_PRIVILEGES();
        state.PrivilegeCount = 1;
        state.Luid = luid;
        state.Attributes = 2;
        if (!AdjustTokenPrivileges(token, false, ref state, 0, IntPtr.Zero, IntPtr.Zero)) return false;
        return Marshal.GetLastWin32Error() == 0;
    }

    private static bool PurgeSystemList(int command)
    {
        IntPtr ptr = Marshal.AllocHGlobal(sizeof(int));
        try
        {
            Marshal.WriteInt32(ptr, command);
            return NtSetSystemInformation(80, ptr, sizeof(int)) == 0;
        }
        finally
        {
            Marshal.FreeHGlobal(ptr);
        }
    }

    private static bool TryEnablePrivileges(out IntPtr token)
    {
        token = IntPtr.Zero;
        try
        {
            if (!OpenProcessToken(Process.GetCurrentProcess().Handle, 0x28, out token)) return false;
            bool quota = EnablePrivilege(token, "SeIncreaseQuotaPrivilege");
            bool profile = EnablePrivilege(token, "SeProfileSingleProcessPrivilege");
            return quota || profile;
        }
        catch
        {
            return false;
        }
    }

    public static PlayPickMemoryResult Clean()
    {
        PlayPickMemoryResult result = new PlayPickMemoryResult();
        result.AvailableBefore = GetAvailableBytes();

        IntPtr token;
        result.PrivilegeEnabled = TryEnablePrivileges(out token);

        if (result.PrivilegeEnabled)
        {
            // PCL / PCL-CE issue these through SystemMemoryListInformation.
            // 2 = empty working sets, 3 = flush modified page list,
            // 4 = purge standby list, 5 = purge low-priority standby list.
            bool any = false;
            int[] commands = new int[] { 2, 3, 4, 5 };
            foreach (int command in commands)
            {
                try
                {
                    if (PurgeSystemList(command)) any = true;
                }
                catch
                {
                    // Some Windows builds reject individual list commands.
                }
            }
            result.SystemPurge = any;
        }

        if (token != IntPtr.Zero)
        {
            try { CloseHandle(token); } catch { }
        }

        int currentPid = Process.GetCurrentProcess().Id;
        foreach (Process process in Process.GetProcesses())
        {
            try
            {
                if (process.Id == currentPid) continue;
                if (ProtectedProcesses.Contains(process.ProcessName)) continue;

                long before = 0;
                try { before = process.WorkingSet64; } catch { }

                IntPtr handle = OpenProcess(0x0400 | 0x0100, false, process.Id);
                if (handle == IntPtr.Zero)
                {
                    result.FailedProcesses++;
                    continue;
                }

                bool trimmed;
                try { trimmed = EmptyWorkingSet(handle); }
                finally { CloseHandle(handle); }

                if (!trimmed)
                {
                    result.FailedProcesses++;
                    continue;
                }

                result.TrimmedProcesses++;
                if (before > 0)
                {
                    try
                    {
                        process.Refresh();
                        long after = process.WorkingSet64;
                        if (after >= 0 && before > after) result.FreedBytes += before - after;
                    }
                    catch { }
                }
            }
            catch
            {
                result.FailedProcesses++;
            }
            finally
            {
                try { process.Dispose(); } catch { }
            }
        }

        result.AvailableAfter = GetAvailableBytes();
        if (result.SystemPurge) result.Mode = "system";
        else if (result.TrimmedProcesses > 0) result.Mode = "working-set";
        else result.Mode = "none";
        return result;
    }
}
`;

function buildScript(body) {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${BRIDGE_SOURCE}
'@
${body}
`;
}

async function runBridge(script, extraEnv) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    const { stdout } = await execFileAsync(
      powershellPath(),
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encoded,
      ],
      {
        env: {
          ...process.env,
          TEMP: ensureTempDirectory(),
          TMP: ensureTempDirectory(),
          ...extraEnv,
        },
        windowsHide: true,
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    const line = stdout
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean)
      .pop();
    if (!line) throw new Error('内存清理服务没有返回结果');
    return JSON.parse(line);
  } catch (error) {
    if (error && error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw new Error('内存清理结果过大，操作已停止');
    }
    const stderr = String(error && error.stderr ? error.stderr : '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/<[^>]*>/g, ' ')
      .replace(/^.*?Add-Type\s*:\s*/i, '')
      .slice(0, 480);
    throw new Error(`内存清理失败${stderr ? `：${stderr}` : ''}`);
  }
}

async function cleanMemory() {
  if (process.platform !== 'win32') {
    throw new Error('内存清理只支持 Windows');
  }
  const script = buildScript(`
$result = [PlayPickMemoryBridge]::Clean()
[Console]::Out.WriteLine((@{
  ok = $true
  availableBefore = $result.AvailableBefore
  availableAfter = $result.AvailableAfter
  freedBytes = $result.FreedBytes
  trimmedProcesses = $result.TrimmedProcesses
  failedProcesses = $result.FailedProcesses
  privilegeEnabled = $result.PrivilegeEnabled
  systemPurge = $result.SystemPurge
  mode = $result.Mode
} | ConvertTo-Json -Compress))
`);
  const result = await runBridge(script);
  return {
    ok: true,
    availableBefore: Number(result.availableBefore) || 0,
    availableAfter: Number(result.availableAfter) || 0,
    freedBytes: Number(result.freedBytes) || 0,
    trimmedProcesses: Number(result.trimmedProcesses) || 0,
    failedProcesses: Number(result.failedProcesses) || 0,
    privilegeEnabled: Boolean(result.privilegeEnabled),
    systemPurge: Boolean(result.systemPurge),
    mode: String(result.mode || 'none'),
  };
}

module.exports = {
  cleanMemory,
  setMemoryTempDirectory,
};
