'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  accountId3FromSteamId,
  readLocalConfigApps,
  buildSteamGamesFromApi,
} = require('../electron/services/steam-owned.cjs');

test('Steam account id and localconfig apps are read for the current user', () => {
  const steamId = '76561198000000000';
  const accountId = accountId3FromSteamId(steamId);
  assert.equal(accountId, '39734272');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-steam-owned-'));
  try {
    const dir = path.join(root, 'userdata', accountId, 'config');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'localconfig.vdf'),
      `"UserLocalConfigStore"
{
  "Software"
  {
    "Valve"
    {
      "Steam"
      {
        "apps"
        {
          "730"
          {
            "LastPlayed" "1700000000"
            "Playtime" "42"
          }
          "e30"
          {
            "Playtime" "10"
          }
        }
      }
    }
  }
}
`,
      'utf8',
    );
    const apps = readLocalConfigApps(root, steamId);
    assert.equal(apps.size, 1);
    assert.equal(apps.get('730').playtimeMinutes, 42);
    assert.equal(apps.get('730').lastPlayedAt, 1700000000000);
    assert.equal(apps.has('e30'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('API-owned games are built with installed state, playtime and tool flags', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-steam-api-'));
  try {
    const installedGames = [
      {
        id: 'steam:730',
        appId: '730',
        name: 'Counter-Strike 2',
        available: true,
        installDir: 'C:\\Games\\CS2',
        libraryPath: 'C:\\Games',
        sizeBytes: 123,
        lastPlayedAt: 1700000000000,
      },
    ];
    const games = buildSteamGamesFromApi(
      [
        {
          appid: 730,
          name: 'Counter-Strike 2',
          playtime_forever: 120,
          rtime_last_played: 1700000001,
        },
        { appid: 252490, name: 'Rust', playtime_forever: 5 },
        { appid: 228980, name: 'Steamworks Common Redistributables' },
      ],
      { steamRoot: root, installedGames },
    );
    const cs2 = games.find((game) => game.appId === '730');
    assert.equal(cs2.available, true);
    assert.equal(cs2.installDir, 'C:\\Games\\CS2');
    assert.equal(cs2.playtimeMinutes, 120);
    assert.equal(cs2.lastPlayedAt, 1700000001000);
    assert.equal(games.find((game) => game.appId === '252490').available, false);
    assert.equal(games.find((game) => game.appId === '228980').isTool, true);
    assert.equal(games.find((game) => game.appId === '730').isTool, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
