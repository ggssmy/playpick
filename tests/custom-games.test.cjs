'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { splitCommandLine, normalizeCustomInput } = require('../electron/services/custom-games.cjs');

test('splits Windows-style argument strings', () => {
  assert.deepEqual(splitCommandLine(''), []);
  assert.deepEqual(splitCommandLine('   '), []);
  assert.deepEqual(splitCommandLine('--windowed -lang=zh'), ['--windowed', '-lang=zh']);
  assert.deepEqual(splitCommandLine('"C:\\Program Files\\Game" --name "A B"'), [
    'C:\\Program Files\\Game',
    '--name',
    'A B',
  ]);
  assert.deepEqual(splitCommandLine('a "b \\"q\\" c" d'), ['a', 'b "q" c', 'd']);
  assert.deepEqual(splitCommandLine('""'), ['']);
  assert.deepEqual(splitCommandLine('C:\\Games\\foo'), ['C:\\Games\\foo']);
  assert.deepEqual(splitCommandLine('one\ttwo\nthree'), ['one', 'two', 'three']);
});

test('rejects unclosed quotes in arguments but keeps literal backslashes', () => {
  assert.throws(() => splitCommandLine('"unclosed argument'), /双引号/);
  assert.deepEqual(splitCommandLine('trailing\\'), ['trailing\\']);
});

test('normalizes a custom executable and derives a missing name from the file name', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-custom-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exe = path.join(dir, 'My Game.exe');
  fs.writeFileSync(exe, '');

  const normalized = normalizeCustomInput({ path: `"${exe}"`, args: ' --windowed ', workingDir: dir });
  assert.equal(normalized.name, 'My Game');
  assert.equal(normalized.path, exe);
  assert.equal(normalized.args, '--windowed');
  assert.equal(normalized.workingDir, dir);
});

test('validates file type, existence, working directory and shortcuts', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-custom-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exe = path.join(dir, 'game.exe');
  const txt = path.join(dir, 'notes.txt');
  const lnk = path.join(dir, 'shortcut.lnk');
  fs.writeFileSync(exe, '');
  fs.writeFileSync(txt, '');
  fs.writeFileSync(lnk, '');

  assert.throws(() => normalizeCustomInput({ path: txt }), /仅支持/);
  assert.throws(() => normalizeCustomInput({ path: path.join(dir, 'missing.exe') }), /不存在/);
  assert.throws(() => normalizeCustomInput({ path: exe, workingDir: path.join(dir, 'missing') }), /工作目录/);
  assert.throws(() => normalizeCustomInput({ path: exe, args: '"unclosed' }), /双引号/);
  assert.throws(() => normalizeCustomInput({ path: dir }), /不是文件夹|可执行文件/);

  const shortcut = normalizeCustomInput({ path: lnk, args: ' --shortcut-arg' });
  assert.equal(shortcut.name, 'shortcut');
  assert.equal(shortcut.args, '--shortcut-arg');
  assert.equal(shortcut.workingDir, '');
});
