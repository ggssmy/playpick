'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const EPIC_CREDENTIAL_TARGET = 'credentials.com.epicgames.eglv2.prod';
let bridgeTempDirectory = null;

function setBridgeTempDirectory(directory) {
  bridgeTempDirectory = directory ? path.resolve(directory) : null;
}

function ensureBridgeTempDirectory() {
  const directory =
    bridgeTempDirectory ||
    path.join(process.env.GAMEDRAW_DATA_DIR || process.env.APPDATA || os.tmpdir(), 'PlayPick', 'temp');
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

const BRIDGE_SOURCE = String.raw`
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

public static class PlayPickCredentialBridge
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL
    {
        public uint Flags;
        public uint Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }

    [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredReadW(string target, uint type, uint flags, out IntPtr credentialPtr);

    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWriteW(ref CREDENTIAL credential, uint flags);

    [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredDeleteW(string target, uint type, uint flags);

    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr buffer);

    public static byte[] Read(string target, out string userName, out uint persist)
    {
        userName = "";
        persist = 0;
        IntPtr credentialPtr;
        if (!CredReadW(target, 1, 0, out credentialPtr))
        {
            int error = Marshal.GetLastWin32Error();
            if (error == 1168) return null;
            throw new Win32Exception(error);
        }
        try
        {
            CREDENTIAL credential = Marshal.PtrToStructure<CREDENTIAL>(credentialPtr);
            userName = credential.UserName ?? "";
            persist = credential.Persist;
            if (credential.CredentialBlobSize == 0 || credential.CredentialBlob == IntPtr.Zero)
                return new byte[0];
            byte[] blob = new byte[credential.CredentialBlobSize];
            Marshal.Copy(credential.CredentialBlob, blob, 0, blob.Length);
            return blob;
        }
        finally
        {
            CredFree(credentialPtr);
        }
    }

    public static void Write(string target, string userName, byte[] blob, uint persist)
    {
        IntPtr blobPtr = Marshal.AllocHGlobal(blob.Length);
        try
        {
            Marshal.Copy(blob, 0, blobPtr, blob.Length);
            CREDENTIAL credential = new CREDENTIAL();
            credential.Flags = 0;
            credential.Type = 1;
            credential.TargetName = target;
            credential.Comment = "";
            credential.CredentialBlobSize = (uint)blob.Length;
            credential.CredentialBlob = blobPtr;
            credential.Persist = persist == 0 ? 2u : persist;
            credential.AttributeCount = 0;
            credential.Attributes = IntPtr.Zero;
            credential.TargetAlias = null;
            credential.UserName = userName ?? "";
            if (!CredWriteW(ref credential, 0))
                throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        finally
        {
            Marshal.FreeHGlobal(blobPtr);
        }
    }

    public static void Delete(string target)
    {
        if (!CredDeleteW(target, 1, 0))
        {
            int error = Marshal.GetLastWin32Error();
            if (error != 1168) throw new Win32Exception(error);
        }
    }
}
`;

function powershellPath() {
  return process.env.SystemRoot
    ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    : 'powershell.exe';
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
          TEMP: ensureBridgeTempDirectory(),
          TMP: ensureBridgeTempDirectory(),
          ...extraEnv,
        },
        windowsHide: true,
        encoding: 'utf8',
        timeout: 20000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    const line = stdout
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean)
      .pop();
    if (!line) throw new Error('Windows 凭据服务没有返回结果');
    return JSON.parse(line);
  } catch (error) {
    // Never include the encoded command line (which may be very long) in app
    // errors. Credential blobs are passed through the environment and are not
    // part of the command line.
    const stderr = String(error && error.stderr ? error.stderr : '').replace(/\s+/g, ' ').trim();
    const detail = stderr
      .replace(/<[^>]*>/g, ' ')
      .replace(/^.*?Add-Type\s*:\s*/i, '')
      .slice(0, 480);
    throw new Error(`Windows 凭据操作失败${detail ? `：${detail}` : ''}`);
  }
}

function commonScript(body) {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${BRIDGE_SOURCE}
'@
${body}
`;
}

async function readCredential(target = EPIC_CREDENTIAL_TARGET) {
  if (process.platform !== 'win32') return null;
  if (!target) return null;
  const script = commonScript(`
$userName = ''
[uint32]$persist = 0
$blob = [PlayPickCredentialBridge]::Read($env:PLAYPICK_CRED_TARGET, [ref]$userName, [ref]$persist)
if ($null -eq $blob) {
  [Console]::Out.WriteLine('{"found":false}')
  exit 0
}
$userBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($userName))
$blobBase64 = [Convert]::ToBase64String($blob)
[Console]::Out.WriteLine((@{ found = $true; userBase64 = $userBase64; persist = [int]$persist; blobBase64 = $blobBase64 } | ConvertTo-Json -Compress))
`);
  const result = await runBridge(script, { PLAYPICK_CRED_TARGET: target });
  if (!result.found) return null;
  return {
    target,
    userName: Buffer.from(String(result.userBase64 || ''), 'base64').toString('utf8'),
    persist: Number(result.persist) || 2,
    blob: Buffer.from(String(result.blobBase64 || ''), 'base64'),
  };
}

async function writeCredential(credential) {
  if (process.platform !== 'win32') throw new Error('仅支持 Windows 凭据管理器');
  if (!credential || !credential.target) throw new Error('没有可写入的 Windows 凭据');
  const blob = Buffer.isBuffer(credential.blob)
    ? credential.blob
    : Buffer.from(String(credential.blobBase64 || ''), 'base64');
  if (blob.length === 0) throw new Error('Windows 凭据内容为空');
  const script = commonScript(`
$blob = [Convert]::FromBase64String($env:PLAYPICK_CRED_BLOB)
$user = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:PLAYPICK_CRED_USER))
[PlayPickCredentialBridge]::Write($env:PLAYPICK_CRED_TARGET, $user, $blob, [uint32]$env:PLAYPICK_CRED_PERSIST)
[Console]::Out.WriteLine('{"ok":true}')
`);
  const result = await runBridge(script, {
    PLAYPICK_CRED_TARGET: credential.target,
    PLAYPICK_CRED_USER: Buffer.from(String(credential.userName || ''), 'utf8').toString('base64'),
    PLAYPICK_CRED_BLOB: blob.toString('base64'),
    PLAYPICK_CRED_PERSIST: String(Number(credential.persist) || 2),
  });
  if (!result.ok) throw new Error('Windows 凭据写入没有成功');
}

async function deleteCredential(target = EPIC_CREDENTIAL_TARGET) {
  if (process.platform !== 'win32') return;
  const script = commonScript(`
[PlayPickCredentialBridge]::Delete($env:PLAYPICK_CRED_TARGET)
[Console]::Out.WriteLine('{"ok":true}')
`);
  const result = await runBridge(script, { PLAYPICK_CRED_TARGET: target });
  if (!result.ok) throw new Error('Windows 凭据删除没有成功');
}

module.exports = {
  EPIC_CREDENTIAL_TARGET,
  setBridgeTempDirectory,
  readCredential,
  writeCredential,
  deleteCredential,
};
