'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { StateStore } = require('../electron/services/store.cjs');
const { createDefaultState, blockGame } = require('../electron/services/game-state.cjs');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('loads defaults when no state file exists and persists state atomically', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'state.json');
  const store = new StateStore(file);

  assert.deepEqual(store.load(), createDefaultState());

  const state = createDefaultState();
  state.round = 4;
  state.customGames.push({
    id: 'one',
    name: 'One',
    path: 'C:\\Games\\one.exe',
    args: '',
    workingDir: '',
    icon: null,
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  store.save(state);

  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).round, 4);
  assert.equal(store.load().round, 4);
  assert.equal(store.load().customGames[0].name, 'One');
  assert.equal(fs.readdirSync(dir).some((name) => name.endsWith('.tmp')), false);
});

test('backs up an unreadable state file and starts fresh', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'state.json');
  fs.writeFileSync(file, '{ not valid json');

  const store = new StateStore(file);
  const loaded = store.load();
  assert.deepEqual(loaded, createDefaultState());
  const files = fs.readdirSync(dir);
  assert.ok(files.some((name) => name.startsWith('state.json.corrupt-')));
});

test('reloads blocked snapshots and custom entries after a save round-trip', (t) => {
  const dir = tempDir(t);
  const store = new StateStore(path.join(dir, 'state.json'));
  const game = {
    id: 'steam:730',
    source: 'steam',
    name: 'Counter-Strike 2',
    appId: '730',
    available: true,
    installDir: 'C:\\Games\\CS2',
    art: { header: 'gamedraw://art/steam/730/header', hero: null, capsule: null },
    lastPlayedAt: 1700000000000,
    isTool: false,
  };
  const state = blockGame(createDefaultState(), game, 'temp', 123456);
  store.save(state);

  const loaded = store.load();
  assert.equal(loaded.blocks['steam:730'].type, 'temp');
  assert.equal(loaded.blocks['steam:730'].round, 1);
  assert.equal(loaded.blocks['steam:730'].game.art.header, 'gamedraw://art/steam/730/header');
});
