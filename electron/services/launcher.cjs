'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { splitCommandLine } = require('./custom-games.cjs');
const { epicProtocolUrl } = require('./epic-games.cjs');
const { pathExists } = require('./file-exists.cjs');

function launchError(error) {
  const code = error && error.code;
  if (code === 'ENOENT') return '启动失败：找不到源文件，可能已被移动或删除';
  if (code === 'EACCES' || code === 'EPERM') return '启动失败：权限不足，可能需要以管理员身份运行';
  if (code === 'UNKNOWN') return '启动失败：可能需要管理员权限，或文件被系统阻止';
  return `启动失败：${error && error.message ? error.message : '未知错误'}`;
}

function waitForSpawn(child) {
  return new Promise((resolve, reject) => {
    let settled = false;
    child.once('spawn', () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve();
    });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

/**
 * Starts the original file directly (or through the Windows shell for .lnk files).
 * `deps` is injectable so tests can run without touching real processes.
 */
async function launchCustomGame(game, deps) {
  const { spawn, shell } = deps;
  const sourcePath = game.path;
  if (!sourcePath) throw new Error('没有可启动的源文件');
  if (!pathExists(sourcePath)) {
    throw new Error('启动失败：源文件不存在，可能已被移动或删除');
  }

  const extension = path.extname(sourcePath).toLowerCase();
  const workingDir =
    game.workingDir && fs.existsSync(game.workingDir) ? game.workingDir : path.dirname(sourcePath);

  if (extension === '.lnk') {
    let details;
    try {
      details = shell.readShortcutLink(sourcePath);
    } catch {
      throw new Error('读取快捷方式失败，请直接选择目标 .exe 或 .bat 源文件');
    }
    if (!details || !details.target) throw new Error('快捷方式没有指向可执行文件');
    const targetExtension = path.extname(details.target).toLowerCase();
    if (targetExtension === '.lnk') {
      throw new Error('快捷方式指向了另一个快捷方式，请直接选择最终的目标源文件');
    }
    if (!['.exe', '.bat', '.cmd', '.com'].includes(targetExtension)) {
      throw new Error('快捷方式指向的不是可启动的源文件');
    }
    const combinedArgs = [details.args, game.args].filter((value) => value && value.trim()).join(' ');
    const targetWorkingDir = game.workingDir || details.cwd || '';
    return launchCustomGame(
      { path: details.target, args: combinedArgs, workingDir: targetWorkingDir },
      deps,
    );
  }

  if (!['.exe', '.bat', '.cmd', '.com'].includes(extension)) {
    throw new Error('启动失败：不支持的文件类型');
  }

  const args = splitCommandLine(game.args || '');
  const isScript = extension === '.bat' || extension === '.cmd';

  // A Microsoft Store AppExecutionAlias cannot be stat'ed for its target, so
  // CreateProcess is unreliable. ShellExecute resolved through openPath is the
  // supported way to launch the alias.
  if (!fs.existsSync(sourcePath)) {
    const shellError = await shell.openPath(sourcePath);
    if (!shellError) {
      return {
        pid: null,
        child: null,
        autoEnd: false,
        isScript: false,
        extension,
        path: sourcePath,
        viaShell: true,
      };
    }
    throw new Error(`启动失败：${shellError}`);
  }

  try {
    let child;
    if (isScript) {
      // cmd.exe needs its own quoting layer for a script path containing spaces.
      // Passing one verbatim command line keeps both the script path and each
      // argument quoted exactly once.
      const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
      const command = `"${[sourcePath, ...args].map(quote).join(' ')}"`;
      child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], {
        cwd: workingDir,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        windowsVerbatimArguments: true,
      });
    } else {
      child = spawn(sourcePath, args, {
        cwd: workingDir,
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: false,
      });
    }
    await waitForSpawn(child);
    return {
      pid: child.pid ?? null,
      child,
      autoEnd: !isScript,
      isScript,
      extension,
      path: sourcePath,
      viaShell: false,
    };
  } catch (error) {
    // A UAC-elevated executable can refuse a plain CreateProcess call.
    // Let the shell try once when there are no arguments to complicate quoting.
    if (!isScript && args.length === 0) {
      const fallbackError = await shell.openPath(sourcePath);
      if (!fallbackError) {
        return { pid: null, child: null, autoEnd: false, isScript: false, extension, path: sourcePath, viaShell: true };
      }
    }
    throw new Error(launchError(error));
  }
}

async function launchSteamGame(game, deps) {
  const { shell } = deps;
  if (!game.appId) throw new Error('这不是有效的 Steam 游戏');
  await shell.openExternal(`steam://rungameid/${encodeURIComponent(game.appId)}`);
}

async function launchEpicGame(game, deps) {
  const { shell } = deps;
  if (!game || !game.epicAppName) throw new Error('这不是有效的 Epic 游戏');
  await shell.openExternal(epicProtocolUrl(game.epicAppName, 'launch'));
  return {
    viaEpic: true,
    autoEnd: Boolean(game.processName),
    processName: game.processName || null,
    pid: null,
    child: null,
  };
}

function isProcessRunningByName(name) {
  if (process.platform !== 'win32' || typeof name !== 'string' || !name.trim()) return false;
  const processName = path.win32.basename(name.trim());
  try {
    const output = execFileSync(
      'tasklist',
      ['/FI', `IMAGENAME eq ${processName}`, '/FO', 'CSV', '/NH'],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 4000,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return output.toLowerCase().includes(`"${processName.toLowerCase()}"`);
  } catch {
    return false;
  }
}

module.exports = { launchCustomGame, launchSteamGame, launchEpicGame, isProcessRunningByName };
