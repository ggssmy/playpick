'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createDefaultState,
  snapshotGame,
  blockGame,
  restoreGame,
  restoreAll,
  startNewRound,
  applyDraw,
  chooseEligibleGame,
  setIncludeTools,
  setSettings,
  upsertCustomGame,
  removeCustomGame,
  normalizeState,
  countBlocks,
  upsertTool,
  removeTool,
  setToolEnabled,
  setToolsEnabledByIds,
  addPlaytime,
  setEpicCache,
  setGameSoftware,
} = require('../electron/services/game-state.cjs');

function game(id = 'steam:730', name = 'Counter-Strike 2') {
  return {
    id,
    source: id.startsWith('steam:') ? 'steam' : 'custom',
    name,
    appId: id.startsWith('steam:') ? id.split(':')[1] : null,
    path: id.startsWith('custom:') ? 'C:\\Games\\game.exe' : null,
    installDir: id.startsWith('steam:') ? 'C:\\Games\\CS2' : null,
    isTool: false,
    available: true,
    icon: null,
    art: { header: 'gamedraw://art/steam/730/header', hero: null, capsule: null },
    lastPlayedAt: null,
    args: '--should-not-be-snapshotted',
  };
}

test('starts with an empty round, no blocks and no custom games', () => {
  const state = createDefaultState();
  assert.equal(state.round, 1);
  assert.equal(state.lastDrawId, null);
  assert.deepEqual(state.blocks, {});
  assert.deepEqual(state.customGames, []);
  assert.equal(state.settings.includeTools, false);
});

test('temporary and permanent blocks store a round-aware snapshot', () => {
  const cs2 = game();
  const drawn = applyDraw(createDefaultState(), cs2.id);
  const now = 1_700_000_000_000;

  const temp = blockGame(drawn, cs2, 'temp', now);
  assert.equal(temp.blocks[cs2.id].type, 'temp');
  assert.equal(temp.blocks[cs2.id].round, 1);
  assert.equal(temp.blocks[cs2.id].at, new Date(now).toISOString());
  assert.equal(temp.lastDrawId, null);
  assert.equal(temp.blocks[cs2.id].game.name, 'Counter-Strike 2');
  assert.equal(temp.blocks[cs2.id].game.args, undefined);
  assert.equal(drawn.blocks[cs2.id], undefined, 'input state must not be mutated');

  const perm = blockGame(createDefaultState(), cs2, 'perm', now);
  assert.equal(perm.blocks[cs2.id].type, 'perm');
  assert.equal(perm.blocks[cs2.id].round, null);
  assert.equal(countBlocks(perm, 'perm'), 1);
  assert.equal(countBlocks(perm, 'temp'), 0);
});

test('blocks reject invalid types and missing game data', () => {
  assert.throws(() => blockGame(createDefaultState(), game(), 'forever'), /临时或永久/);
  assert.throws(() => blockGame(createDefaultState(), null, 'temp'), /找不到/);
});

test('restoring removes one block or selected groups without touching others', () => {
  const a = game('steam:730', 'A');
  const b = game('steam:440', 'B');
  let state = blockGame(createDefaultState(), a, 'temp', 1);
  state = blockGame(state, b, 'perm', 2);
  state = applyDraw(state, a.id);

  const restoredA = restoreGame(state, a.id);
  assert.equal(restoredA.blocks[a.id], undefined);
  assert.equal(restoredA.blocks[b.id].type, 'perm');
  assert.equal(restoredA.lastDrawId, a.id, 'restoring a block does not restore a draw');

  const onlyTemp = restoreAll(state, 'temp');
  assert.deepEqual(Object.keys(onlyTemp.blocks), [b.id]);
  const onlyPerm = restoreAll(state, 'perm');
  assert.deepEqual(Object.keys(onlyPerm.blocks), [a.id]);
  const none = restoreAll(state, 'all');
  assert.deepEqual(none.blocks, {});
  assert.throws(() => restoreAll(state, 'everything'), /还原类型/);
});

test('a new round clears temporary blocks and the last draw but keeps permanent blocks', () => {
  const temp = game('steam:730', 'Temporary');
  const perm = game('steam:440', 'Permanent');
  let state = createDefaultState();
  state = blockGame(state, temp, 'temp', 1);
  state = blockGame(state, perm, 'perm', 2);
  state = applyDraw(state, temp.id);

  const next = startNewRound(state);
  assert.equal(next.round, 2);
  assert.equal(next.lastDrawId, null);
  assert.deepEqual(Object.keys(next.blocks), [perm.id]);
  assert.equal(next.blocks[perm.id].type, 'perm');
  assert.equal(state.round, 1, 'input state must not be mutated');
});

test('chooseEligibleGame is injected-RNG friendly and validates its input', () => {
  const eligible = [game('steam:1', 'One'), game('steam:2', 'Two'), game('steam:3', 'Three')];
  assert.equal(chooseEligibleGame(eligible, () => 0).id, 'steam:1');
  assert.equal(chooseEligibleGame(eligible, () => 2).id, 'steam:3');
  assert.throws(() => chooseEligibleGame([], () => 0), /签池/);
  let requestedMax = 0;
  chooseEligibleGame(eligible, (max) => {
    requestedMax = max;
    return 1;
  });
  assert.equal(requestedMax, 3);
  assert.throws(() => chooseEligibleGame(eligible, () => 3), /随机数/);
  assert.throws(() => chooseEligibleGame(eligible, () => -1), /随机数/);
});

test('custom games can be added, edited and removed with block snapshots kept in sync', () => {
  const custom = game('custom:abc', 'Old Name');
  let state = createDefaultState();
  const entry = {
    id: 'abc',
    name: 'Old Name',
    path: 'C:\\Games\\old.exe',
    args: '--old',
    workingDir: '',
    icon: null,
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  state = upsertCustomGame(state, entry);
  state = blockGame(state, custom, 'perm', 1);
  state = applyDraw(state, 'custom:abc');

  const renamed = {
    ...entry,
    name: 'New Name',
    path: 'C:\\Games\\new.exe',
    args: '--new',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  state = upsertCustomGame(state, renamed);
  assert.equal(state.customGames.length, 1);
  assert.equal(state.customGames[0].name, 'New Name');
  assert.equal(state.blocks['custom:abc'].game.name, 'New Name');
  assert.equal(state.blocks['custom:abc'].game.path, 'C:\\Games\\new.exe');

  const removed = removeCustomGame(state, 'abc');
  assert.equal(removed.customGames.length, 0);
  assert.equal(removed.blocks['custom:abc'], undefined);
  assert.equal(removed.lastDrawId, null);
  assert.equal(state.customGames.length, 1, 'input state must not be mutated');
});

test('state normalization fills defaults and sanitizes malformed blocks', () => {
  const normalized = normalizeState({
    round: 3,
    settings: { includeTools: true },
    lastDrawId: 'steam:730',
    blocks: {
      'steam:730': {
        type: 'temp',
        at: '2026-01-01T00:00:00.000Z',
        round: 3,
        game: { id: 'steam:730', source: 'steam', name: 'Counter-Strike 2', available: true },
      },
      bad: null,
    },
    customGames: [
      { id: 'custom:one', name: 'One', path: 'C:\\Games\\one.exe' },
      { id: '', name: 'Broken', path: 'C:\\Games\\broken.exe' },
    ],
    tools: [
      { id: 'tool-one', name: 'Legacy Tool', path: 'C:\\Tools\\one.exe' },
      { id: 'tool-two', name: 'Steam Tool', source: 'steam', appId: '730', enabled: false },
      { id: 'tool-three', name: 'Broken Steam Tool', source: 'steam' },
    ],
  });

  assert.equal(normalized.round, 3);
  assert.equal(normalized.settings.includeTools, true);
  assert.equal(normalized.blocks['steam:730'].type, 'temp');
  assert.equal(normalized.blocks['steam:730'].round, 3);
  assert.equal(normalized.blocks.bad, undefined);
  assert.equal(normalized.customGames.length, 1);
  assert.equal(normalized.customGames[0].id, 'one');
  assert.equal(normalized.customGames[0].args, '');
  assert.equal(typeof normalized.customGames[0].addedAt, 'string');
  assert.equal(normalized.version, 5);
  assert.deepEqual(normalized.playtime, {});
  assert.deepEqual(normalized.epicCache, { fetchedAt: null, current: [], upcoming: [] });
  assert.equal(normalized.tools.length, 2);
  assert.equal(normalized.tools[0].source, 'file');
  assert.equal(normalized.tools[1].source, 'steam');
  assert.equal(normalized.tools[1].appId, '730');
  assert.equal(normalized.tools[1].enabled, false);
});

test('snapshotGame keeps the fields needed by the restore list', () => {
  const snapshot = snapshotGame(game());
  assert.deepEqual(Object.keys(snapshot).sort(), [
    'appId',
    'art',
    'available',
    'icon',
    'id',
    'installDir',
    'isTool',
    'lastPlayedAt',
    'name',
    'path',
    'source',
  ]);
});

test('includeTools setting is stored immutably', () => {
  const state = createDefaultState();
  const next = setIncludeTools(state, true);
  assert.equal(next.settings.includeTools, true);
  assert.equal(state.settings.includeTools, false);
});

test('settings persist themes and an optional Steam API key', () => {
  const base = createDefaultState();
  assert.equal(base.settings.theme, 'aurora');
  assert.equal(base.settings.steamApiKey, '');
  assert.equal(base.settings.includeTools, false);

  const normalized = normalizeState({
    settings: { includeTools: true, theme: 'sky', steamApiKey: '  abc123  ' },
  });
  assert.equal(normalized.settings.includeTools, true);
  assert.equal(normalized.settings.theme, 'sky');
  assert.equal(normalized.settings.steamApiKey, 'abc123');

  const invalidTheme = normalizeState({ settings: { theme: 'not-a-theme' } });
  assert.equal(invalidTheme.settings.theme, 'aurora');

  const updated = setSettings(base, {
    includeTools: true,
    theme: 'sakura',
    steamApiKey: ' 0123456789abcdef0123456789abcdef ',
  });
  assert.equal(updated.settings.includeTools, true);
  assert.equal(updated.settings.theme, 'sakura');
  assert.equal(updated.settings.steamApiKey, '0123456789abcdef0123456789abcdef');
  assert.equal(base.settings.includeTools, false);
});

test('appearance and performance settings normalize safely', () => {
  const base = createDefaultState();
  assert.equal(base.settings.hardwareAcceleration, true);
  assert.equal(base.settings.memoryCleanupPrompt, true);
  assert.equal(base.settings.accentColor, '');
  assert.equal(base.settings.wallpaperOpacity, 0.38);
  assert.equal(base.settings.wallpaperBlur, 6);

  const normalized = normalizeState({
    settings: {
      hardwareAcceleration: false,
      memoryCleanupPrompt: false,
      accentColor: '#A1B2C3',
      wallpaperFile: 'wallpaper test.png',
      wallpaperName: 'My Wallpaper',
      wallpaperOpacity: 9,
      wallpaperBlur: -3,
      wallpaperVersion: 12.9,
    },
  });
  assert.equal(normalized.settings.hardwareAcceleration, false);
  assert.equal(normalized.settings.memoryCleanupPrompt, false);
  assert.equal(normalized.settings.accentColor, '#a1b2c3');
  assert.equal(normalized.settings.wallpaperFile, 'wallpapertest.png');
  assert.equal(normalized.settings.wallpaperName, 'My Wallpaper');
  assert.equal(normalized.settings.wallpaperOpacity, 0.95);
  assert.equal(normalized.settings.wallpaperBlur, 0);
  assert.equal(normalized.settings.wallpaperVersion, 12);

  const updated = setSettings(base, {
    hardwareAcceleration: false,
    memoryCleanupPrompt: false,
    accentColor: '#AA00FF',
    wallpaperOpacity: 0.5,
    wallpaperBlur: 12,
  });
  assert.equal(updated.settings.hardwareAcceleration, false);
  assert.equal(updated.settings.memoryCleanupPrompt, false);
  assert.equal(updated.settings.accentColor, '#aa00ff');
  assert.equal(updated.settings.wallpaperOpacity, 0.5);
  assert.equal(updated.settings.wallpaperBlur, 12);
  assert.equal(base.settings.hardwareAcceleration, true);
});

test('built-in tool markers survive normalization and invalid markers are dropped', () => {
  const normalized = normalizeState({
    tools: [
      {
        id: 'builtin-lsfg',
        name: 'LSFG',
        source: 'steam',
        appId: '993090',
        builtin: 'lsfg',
        enabled: false,
      },
      {
        id: 'watt',
        name: 'Watt Toolkit',
        path: 'C:\\Steam++.exe',
        builtin: 'waittool',
      },
      {
        id: 'unknown',
        name: 'Unknown',
        path: 'C:\\Tool.exe',
        builtin: 'something-else',
      },
    ],
  });
  assert.equal(normalized.tools[0].builtin, 'lsfg');
  assert.equal(normalized.tools[1].builtin, 'waittool');
  assert.equal(normalized.tools[2].builtin, null);
});

test('manual software classification normalizes ids and toggles immutably', () => {
  const base = createDefaultState();
  assert.deepEqual(base.softwareGameIds, []);

  const normalized = normalizeState({
    softwareGameIds: ['steam:730', 'steam:730', '', ' custom:one ', 42],
  });
  assert.deepEqual(normalized.softwareGameIds, ['steam:730', 'custom:one']);

  const drawn = applyDraw(base, 'steam:730');
  const classified = setGameSoftware(drawn, 'steam:730', true);
  assert.deepEqual(classified.softwareGameIds, ['steam:730']);
  assert.equal(classified.lastDrawId, null);
  assert.equal(base.softwareGameIds.length, 0);

  const unclassified = setGameSoftware(classified, 'steam:730', false);
  assert.deepEqual(unclassified.softwareGameIds, []);
  assert.throws(() => setGameSoftware(base, '', true), /编号/);
});

test('Epic games keep their source when blocked and restored', () => {
  const epicGame = {
    id: 'epic:GameOne',
    source: 'epic',
    appId: 'GameOne',
    name: 'Game One',
    available: true,
    isTool: false,
    art: { header: 'https://example.test/header.jpg' },
  };
  const blocked = blockGame(createDefaultState(), epicGame, 'perm', 3000);
  assert.equal(blocked.blocks['epic:GameOne'].game.source, 'epic');
  assert.equal(blocked.blocks['epic:GameOne'].game.appId, 'GameOne');
  const normalized = normalizeState(JSON.parse(JSON.stringify(blocked)));
  assert.equal(normalized.blocks['epic:GameOne'].game.source, 'epic');
});

test('tools can be added, edited, toggled and removed without breaking existing state', () => {
  const entry = {
    id: 'tool-one',
    name: 'Frame Tool',
    path: 'C:\\Tools\\frame.exe',
    args: '--minimized',
    workingDir: 'C:\\Tools',
    icon: null,
    enabled: true,
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  let state = upsertTool(createDefaultState(), entry);
  assert.equal(state.tools.length, 1);
  assert.equal(state.tools[0].enabled, true);

  state = upsertTool(state, { ...entry, name: 'Frame Tool 2' });
  assert.equal(state.tools.length, 1);
  assert.equal(state.tools[0].name, 'Frame Tool 2');

  state = setToolEnabled(state, 'tool-one', false);
  assert.equal(state.tools[0].enabled, false);
  assert.throws(() => setToolEnabled(state, 'missing', true), /找不到/);

  state = setToolsEnabledByIds(state, []);
  assert.equal(state.tools[0].enabled, false);
  state = setToolsEnabledByIds(state, ['tool-one']);
  assert.equal(state.tools[0].enabled, true);

  const removed = removeTool(state, 'tool-one');
  assert.equal(removed.tools.length, 0);
  assert.equal(state.tools.length, 1, 'input state must not be mutated');
});

test('playtime accumulates seconds per game with a sane cap', () => {
  let state = createDefaultState();
  state = addPlaytime(state, 'steam:730', 61.7);
  state = addPlaytime(state, 'steam:730', 38);
  assert.equal(state.playtime['steam:730'], 100);
  state = addPlaytime(state, 'steam:730', -20);
  assert.equal(state.playtime['steam:730'], 100);
  state = addPlaytime(state, 'steam:730', 9999999);
  assert.equal(state.playtime['steam:730'], 100 + 7 * 86400);
  assert.equal(addPlaytime(state, '', 100).playtime['steam:730'], 100 + 7 * 86400);
});

test('Epic cache and new collections survive normalization', () => {
  const cache = {
    fetchedAt: '2026-12-26T05:00:00.000Z',
    current: [{ id: 'deathloop', title: 'DEATHLOOP', freeNow: true }],
    upcoming: [{ id: 'mystery', title: 'Mystery', upcoming: true }],
  };
  let state = setEpicCache(createDefaultState(), cache);
  assert.equal(state.epicCache.current[0].title, 'DEATHLOOP');

  state = upsertTool(state, {
    id: 'tool-one',
    name: 'Tool',
    path: 'C:\\Tools\\tool.exe',
    args: '',
    workingDir: '',
    icon: null,
    enabled: false,
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  state = addPlaytime(state, 'steam:730', 42);

  const normalized = normalizeState(state);
  assert.equal(normalized.tools.length, 1);
  assert.equal(normalized.tools[0].enabled, false);
  assert.equal(normalized.playtime['steam:730'], 42);
  assert.equal(normalized.epicCache.upcoming[0].title, 'Mystery');
  assert.equal(normalized.epicCache.fetchedAt, cache.fetchedAt);
  assert.equal(createDefaultState().version, 5);
});
