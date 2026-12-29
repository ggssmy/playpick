'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { launchCustomGame, launchSteamGame } = require('../electron/services/launcher.cjs');

function fakeChild({ failWith = null } = {}) {
  const child = new EventEmitter();
  child.unref = () => {
    child.unrefCalled = true;
  };
  process.nextTick(() => {
    if (failWith) child.emit('error', failWith);
    else child.emit('spawn');
  });
  return child;
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-launch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('launches a .cmd through cmd.exe with robust quoting for paths containing spaces', async (t) => {
  const dir = tempDir(t);
  const script = path.join(dir, 'launch me.cmd');
  fs.writeFileSync(script, '@echo off\r\n');
  let captured;
  let unrefCalled = false;
  const child = fakeChild();
  child.unref = () => {
    unrefCalled = true;
  };

  const result = await launchCustomGame(
    { path: script, args: '"one two" --flag', workingDir: dir },
    {
      spawn: (command, args, options) => {
        captured = { command, args, options };
        return child;
      },
      shell: { openPath: async () => '' },
    },
  );

  assert.equal(result.autoEnd, false);
  assert.equal(result.isScript, true);
  assert.equal(result.extension, '.cmd');
  assert.equal(captured.command, process.env.ComSpec || 'cmd.exe');
  assert.equal(captured.options.windowsVerbatimArguments, true);
  assert.equal(captured.options.detached, true);
  assert.equal(captured.options.windowsHide, true);
  assert.equal(captured.options.cwd, dir);
  assert.equal(captured.options.shell, undefined);
  assert.deepEqual(captured.args.slice(0, 3), ['/d', '/s', '/c']);
  const commandLine = captured.args[3];
  assert.ok(commandLine.startsWith('"'));
  assert.ok(commandLine.endsWith('"'));
  assert.ok(commandLine.includes(`"${script}"`));
  assert.ok(commandLine.includes('"one two"'));
  assert.ok(commandLine.includes('"--flag"'));
  assert.equal(unrefCalled, true);
});

test('launches an .exe directly with parsed args and its own folder as the default cwd', async (t) => {
  const dir = tempDir(t);
  const exe = path.join(dir, 'My Game.exe');
  fs.writeFileSync(exe, '');
  let captured;

  const result = await launchCustomGame(
    { path: exe, args: '--windowed "two words"', workingDir: '' },
    {
      spawn: (command, args, options) => {
        captured = { command, args, options };
        return fakeChild();
      },
      shell: { openPath: async () => '' },
    },
  );

  assert.equal(result.autoEnd, true);
  assert.equal(result.isScript, false);
  assert.equal(captured.command, exe);
  assert.deepEqual(captured.args, ['--windowed', 'two words']);
  assert.equal(captured.options.cwd, dir);
  assert.equal(captured.options.shell, false);
  assert.equal(captured.options.detached, true);
  assert.equal(captured.options.windowsHide, false);
});

test('resolves a .lnk shortcut and launches its target source file directly', async (t) => {
  const dir = tempDir(t);
  const shortcut = path.join(dir, 'Game.lnk');
  const target = path.join(dir, 'Target Game.exe');
  fs.writeFileSync(shortcut, '');
  fs.writeFileSync(target, '');
  let captured;
  let opened = false;

  const result = await launchCustomGame(
    { path: shortcut, args: '--from-app "two words"', workingDir: '' },
    {
      spawn: (command, args, options) => {
        captured = { command, args, options };
        return fakeChild();
      },
      shell: {
        readShortcutLink: (link) => {
          assert.equal(link, shortcut);
          return { target, args: '--from-shortcut', cwd: dir };
        },
        openPath: async () => {
          opened = true;
          return '';
        },
      },
    },
  );

  assert.equal(result.autoEnd, true);
  assert.equal(result.path, target);
  assert.equal(captured.command, target);
  assert.deepEqual(captured.args, ['--from-shortcut', '--from-app', 'two words']);
  assert.equal(captured.options.cwd, dir);
  assert.equal(opened, false);
});

test('rejects shortcuts that do not lead to a launchable source file', async (t) => {
  const dir = tempDir(t);
  const shortcut = path.join(dir, 'Game.lnk');
  fs.writeFileSync(shortcut, '');
  const deps = {
    spawn: () => fakeChild(),
    shell: {
      readShortcutLink: () => ({ target: path.join(dir, 'readme.txt'), args: '', cwd: dir }),
    },
  };
  await assert.rejects(
    () => launchCustomGame({ path: shortcut, args: '', workingDir: '' }, deps),
    /不是可启动的源文件/,
  );
});

test('falls back to the shell when a no-argument .exe cannot be spawned directly', async (t) => {
  const dir = tempDir(t);
  const exe = path.join(dir, 'Elevated.exe');
  fs.writeFileSync(exe, '');
  const calls = [];
  const error = Object.assign(new Error('requires elevation'), { code: 'EACCES' });

  const result = await launchCustomGame(
    { path: exe, args: '', workingDir: '' },
    {
      spawn: () => fakeChild({ failWith: error }),
      shell: {
        openPath: async (file) => {
          calls.push(file);
          return '';
        },
      },
    },
  );

  assert.equal(result.autoEnd, false);
  assert.equal(result.viaShell, true);
  assert.deepEqual(calls, [exe]);
});

test('reports missing files and propagation errors', async (t) => {
  const dir = tempDir(t);
  const exe = path.join(dir, 'game.exe');
  fs.writeFileSync(exe, '');
  const error = Object.assign(new Error('denied'), { code: 'EACCES' });

  await assert.rejects(
    () =>
      launchCustomGame(
        { path: path.join(dir, 'missing.exe'), args: '', workingDir: '' },
        { spawn: () => fakeChild(), shell: { openPath: async () => '' } },
      ),
    /源文件不存在/,
  );

  await assert.rejects(
    () =>
      launchCustomGame(
        { path: exe, args: '--run', workingDir: '' },
        { spawn: () => fakeChild({ failWith: error }), shell: { openPath: async () => '' } },
      ),
    /权限不足/,
  );
});

test('launches Steam games with the direct steam://rungameid protocol', async () => {
  const calls = [];
  await launchSteamGame(
    { appId: '730' },
    {
      shell: {
        openExternal: async (url) => {
          calls.push(url);
        },
      },
    },
  );
  assert.deepEqual(calls, ['steam://rungameid/730']);

  await assert.rejects(
    () => launchSteamGame({ appId: null }, { shell: { openExternal: async () => {} } }),
    /Steam 游戏/,
  );
});
