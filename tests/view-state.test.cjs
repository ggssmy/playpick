'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createDefaultState,
  blockGame: block,
  applyDraw,
  setIncludeTools,
} = require('../electron/services/game-state.cjs');
const { buildViewModel } = require('../electron/services/view-state.cjs');

function makeGame(id, overrides = {}) {
  const isSteam = id.startsWith('steam:');
  return {
    id,
    source: isSteam ? 'steam' : 'custom',
    name: id,
    appId: isSteam ? id.split(':')[1] : null,
    path: isSteam ? null : 'C:\\Games\\game.exe',
    installDir: isSteam ? 'C:\\Games\\installed' : null,
    isTool: false,
    available: true,
    icon: null,
    art: { header: null, hero: null, capsule: null },
    lastPlayedAt: null,
    ...overrides,
  };
}

function setup() {
  const availableSteam = makeGame('steam:100', { name: 'Available Steam' });
  const tool = makeGame('steam:200', { name: 'A Tool', isTool: true });
  const blockedSteam = makeGame('steam:300', { name: 'Blocked Steam' });
  const missingSteam = makeGame('steam:400', { name: 'Missing Steam', available: false });
  const custom = makeGame('custom:one', { name: 'Custom Game' });
  const missingCustom = makeGame('custom:two', { name: 'Missing Custom', available: false });
  const ghost = makeGame('steam:999', { name: 'Ghost From Another Disk' });

  const steamGames = [availableSteam, tool, blockedSteam, missingSteam];
  const customGames = [custom, missingCustom];
  const steam = {
    installed: true,
    root: 'C:\\Steam',
    running: true,
    account: { personaName: 'Tester' },
  };

  let state = createDefaultState();
  state = block(state, blockedSteam, 'temp', 1000);
  state = block(state, ghost, 'perm', 2000);
  state = applyDraw(state, blockedSteam.id);

  return { state, steam, steamGames, customGames, ghost };
}

test('builds counts and a pool that excludes tools, missing files and all blocked games', () => {
  const { state, steam, steamGames, customGames } = setup();
  const view = buildViewModel(state, { steam, steamGames, customGames });

  assert.equal(view.counts.hiddenTools, 1);
  assert.equal(view.counts.eligible, 2);
  assert.equal(view.counts.eligibleSteam, 1);
  assert.equal(view.counts.eligibleCustom, 1);
  assert.equal(view.counts.blockedTemp, 1);
  assert.equal(view.counts.blockedPerm, 1);
  assert.equal(view.counts.blocked, 2);
  assert.deepEqual(view.pool, ['steam:100', 'custom:one']);
  assert.deepEqual(
    view.library.games.map((item) => item.id),
    ['steam:100', 'steam:300', 'steam:400', 'custom:one', 'custom:two'],
  );
  assert.equal(view.lastDraw, null, 'a blocked draw result is not shown');
});

test('blocked lists resolve current metadata, mark missing games and keep ghost snapshots', () => {
  const { state, steam, steamGames, customGames } = setup();
  const view = buildViewModel(state, { steam, steamGames, customGames });

  assert.equal(view.blocks.temp.length, 1);
  const temp = view.blocks.temp[0];
  assert.equal(temp.id, 'steam:300');
  assert.equal(temp.inLibrary, true);
  assert.equal(temp.available, true);
  assert.equal(temp.game.name, 'Blocked Steam');
  assert.equal(temp.round, 1);

  const perm = view.blocks.perm[0];
  assert.equal(perm.id, 'steam:999');
  assert.equal(perm.inLibrary, false);
  assert.equal(perm.available, false);
  assert.equal(perm.game.name, 'Ghost From Another Disk');
});

test('includeTools switches the library and draw pool to software only', () => {
  const { state, steam, steamGames, customGames } = setup();
  const withTools = setIncludeTools(state, true);
  const view = buildViewModel(withTools, { steam, steamGames, customGames });

  assert.equal(view.counts.hiddenTools, 0);
  assert.equal(view.counts.eligible, 1);
  assert.equal(view.counts.eligibleSteam, 1);
  assert.deepEqual(view.pool, ['steam:200']);
  assert.deepEqual(
    view.library.games.map((item) => item.id),
    ['steam:200'],
  );
  assert.equal(view.settings.includeTools, true);
});

test('Epic owned games participate in library counts and the draw pool', () => {
  const state = createDefaultState();
  const epicGame = makeGame('epic:GameOne', {
    source: 'epic',
    name: 'Epic Game',
    appId: null,
    path: null,
    installDir: 'C:\\Games\\EpicGame',
  });
  const view = buildViewModel(state, {
    steam: { installed: true },
    steamGames: [],
    epicGames: [epicGame],
    customGames: [],
  });
  assert.equal(view.counts.eligible, 1);
  assert.equal(view.counts.eligibleEpic, 1);
  assert.deepEqual(view.pool, ['epic:GameOne']);
  assert.equal(view.library.games[0].source, 'epic');
});

test('appearance and performance settings are exposed to the renderer', () => {
  const state = createDefaultState();
  state.settings.theme = 'sky';
  state.settings.hardwareAcceleration = false;
  state.settings.memoryCleanupPrompt = false;
  state.settings.accentColor = '#aa00ff';
  state.settings.wallpaperFile = 'wallpaper-1.png';
  state.settings.wallpaperName = 'My Wallpaper';
  state.settings.wallpaperOpacity = 0.4;
  state.settings.wallpaperBlur = 10;
  state.settings.wallpaperVersion = 42;
  const view = buildViewModel(state, {
    steam: { installed: true },
    steamGames: [],
    epicGames: [],
    customGames: [],
  });
  assert.equal(view.settings.theme, 'sky');
  assert.equal(view.settings.hardwareAcceleration, false);
  assert.equal(view.settings.memoryCleanupPrompt, false);
  assert.equal(view.settings.accentColor, '#aa00ff');
  assert.equal(view.settings.wallpaperUrl, 'gamedraw://wallpaper?v=42');
  assert.equal(view.settings.wallpaperName, 'My Wallpaper');
  assert.equal(view.settings.wallpaperOpacity, 0.4);
  assert.equal(view.settings.wallpaperBlur, 10);
  assert.equal(view.settings.steamApiKeySet, false);
});

test('a hidden-tool last draw only shows when tools are included', () => {
  const { state, steam, steamGames, customGames } = setup();
  const withToolDrawn = applyDraw(state, 'steam:200');

  const hidden = buildViewModel(withToolDrawn, { steam, steamGames, customGames });
  assert.equal(hidden.lastDraw, null);

  const shown = buildViewModel(setIncludeTools(withToolDrawn, true), {
    steam,
    steamGames,
    customGames,
  });
  assert.equal(shown.lastDraw.id, 'steam:200');
});

test('library counts reflect all visible entries and missing files', () => {
  const { state, steam, steamGames, customGames } = setup();
  const view = buildViewModel(state, { steam, steamGames, customGames });

  assert.equal(view.library.allGameCount, 6);
  assert.equal(view.library.games.length, 5);
  assert.equal(view.library.missingCount, 2);
  assert.equal(view.counts.visible, 5);
  assert.equal(view.counts.blocked, 2);
});

test('shows a last draw when it is still available, visible and unblocked', () => {
  const { state, steam, steamGames, customGames } = setup();
  const drawn = applyDraw(state, 'custom:one');
  const view = buildViewModel(drawn, { steam, steamGames, customGames });
  assert.equal(view.lastDraw.id, 'custom:one');
});
