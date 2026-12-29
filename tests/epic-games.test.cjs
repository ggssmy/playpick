'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  buildEpicGamesFromCache,
  readEpicInstalledGames,
  epicProtocolUrl,
} = require('../electron/services/epic-games.cjs');

test('Epic library cache maps art, installed state and application records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-epic-library-'));
  try {
    const libraryFile = path.join(dir, 'library-cache.json');
    const catalogFile = path.join(dir, 'catalog-cache.json');
    fs.writeFileSync(
      libraryFile,
      JSON.stringify({
        items: [
          {
            appId: { namespaceId: 'ns1', itemId: 'item1', appName: 'GameOne' },
            recordType: 'APPLICATION',
            title: 'Game One',
            owned: true,
          },
          {
            appId: { namespaceId: 'ns2', itemId: 'item2', appName: 'GameTwo' },
            recordType: 'APPLICATION',
            title: 'Game Two',
            owned: true,
          },
          {
            appId: { namespaceId: 'ns3', itemId: 'item3', appName: 'DlcOne' },
            recordType: 'DLC',
            title: 'DLC One',
            owned: true,
          },
        ],
        cachedAt: 1700000000000,
      }),
      'utf8',
    );
    fs.writeFileSync(
      catalogFile,
      JSON.stringify({
        items: {
          item1: {
            item: {
              title: 'Game One',
              keyImages: [
                { type: 'DieselGameBox', url: 'https://example.test/header.jpg' },
                { type: 'DieselGameBoxTall', url: 'https://example.test/capsule.jpg' },
              ],
            },
          },
          item2: {
            item: {
              title: 'Game Two',
              keyImages: [{ type: 'DieselGameBoxTall', url: 'https://example.test/two-capsule.jpg' }],
            },
          },
        },
      }),
      'utf8',
    );

    const result = buildEpicGamesFromCache(libraryFile, {
      catalogFile,
      installedGames: [
        {
          appName: 'GameOne',
          installDir: 'C:\\Games\\GameOne',
          launchExecutable: 'C:\\Games\\GameOne\\GameOne.exe',
          processName: 'GameOne.exe',
        },
      ],
    });
    assert.equal(result.games.length, 2);
    const one = result.games.find((game) => game.id === 'epic:GameOne');
    const two = result.games.find((game) => game.id === 'epic:GameTwo');
    assert.equal(one.available, true);
    assert.equal(one.installDir, 'C:\\Games\\GameOne');
    assert.equal(one.processName, 'GameOne.exe');
    assert.equal(one.art.header, 'https://example.test/header.jpg');
    assert.equal(one.art.capsule, 'https://example.test/capsule.jpg');
    assert.equal(one.art.hero, 'https://example.test/header.jpg');
    assert.equal(two.available, false);
    assert.equal(two.art.header, 'https://example.test/two-capsule.jpg');
    assert.equal(two.art.capsule, 'https://example.test/two-capsule.jpg');
    assert.equal(result.fetchedAt, new Date(1700000000000).toISOString());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Epic protocol activation offers official launch and installer actions', () => {
  assert.equal(
    epicProtocolUrl('Fortnite', 'launch'),
    'com.epicgames.launcher://apps/Fortnite?action=launch&silent=true',
  );
  assert.equal(
    epicProtocolUrl('Fortnite', 'install'),
    'com.epicgames.launcher://apps/Fortnite?action=installer',
  );
  assert.throws(() => epicProtocolUrl('', 'launch'), /缺少启动标识/);
});

test('Epic installed manifests are read from both launcher layouts', () => {
  const previousProgramData = process.env.ProgramData;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-epic-installed-'));
  try {
    const epicRoot = path.join(root, 'Epic');
    const manifestsDir = path.join(epicRoot, 'EpicGamesLauncher', 'Data', 'Manifests');
    fs.mkdirSync(manifestsDir, { recursive: true });
    fs.mkdirSync(path.join(epicRoot, 'UnrealEngineLauncher'), { recursive: true });
    const installedDir = path.join(root, 'Games', 'ItemGame');
    const listDir = path.join(root, 'Games', 'ListGame');
    fs.mkdirSync(installedDir, { recursive: true });
    fs.mkdirSync(listDir, { recursive: true });

    fs.writeFileSync(
      path.join(epicRoot, 'UnrealEngineLauncher', 'LauncherInstalled.dat'),
      JSON.stringify({
        InstallationList: [
          {
            InstallLocation: listDir,
            NamespaceId: 'ns-list',
            ItemId: 'list-item',
            AppName: 'ListGame',
            AppVersion: '1.0',
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(manifestsDir, 'item.item'),
      JSON.stringify({
        AppName: 'ItemGame',
        DisplayName: 'Item Game',
        InstallLocation: installedDir,
        LaunchExecutable: 'Bin\\ItemGame.exe',
        CatalogItemId: 'ns-item:item-id',
        NamespaceId: 'ns-item',
      }),
      'utf8',
    );

    process.env.ProgramData = root;
    const installed = readEpicInstalledGames();
    assert.equal(installed.length, 2);
    const item = installed.find((entry) => entry.appName === 'ItemGame');
    const listed = installed.find((entry) => entry.appName === 'ListGame');
    assert.equal(item.processName, 'ItemGame.exe');
    assert.equal(item.catalogItemId, 'ns-item:item-id');
    assert.equal(item.installDir, installedDir);
    assert.equal(listed.installDir, listDir);
    assert.equal(listed.processName, null);
  } finally {
    if (previousProgramData === undefined) delete process.env.ProgramData;
    else process.env.ProgramData = previousProgramData;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
