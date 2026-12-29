'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  isNonGameApp,
  isProcessAlive,
  selectSteamAccount,
  readLoginUsers,
  collectLibraryPaths,
  getCachedArtPaths,
  scanSteamLibrary,
} = require('../electron/services/steam.cjs');

function vdfQuote(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

test('recognizes installed Steam tools and runtimes', () => {
  assert.equal(isNonGameApp('228980', 'Steamworks Common Redistributables'), true);
  assert.equal(isNonGameApp('100', 'Steam Linux Runtime 3.0 (sniper)'), true);
  assert.equal(isNonGameApp('100', 'Proton 9.0'), true);
  assert.equal(isNonGameApp('100', 'Proton Experimental'), true);
  assert.equal(isNonGameApp('1905180', 'OBS Studio'), true);
  assert.equal(isNonGameApp('431960', 'Wallpaper Engine'), true);

  assert.equal(isNonGameApp('730', 'Counter-Strike 2'), false);
  assert.equal(isNonGameApp('100', 'Proton Bus Simulator'), false);
  assert.equal(isNonGameApp('100', 'SteamWorld Dig 2'), false);
});

test('checks PID existence for the Steam registry fallback', () => {
  assert.equal(isProcessAlive(process.pid), true);
  assert.equal(isProcessAlive(0), false);
  assert.equal(isProcessAlive(null), false);
  assert.equal(isProcessAlive(999999), false);
});

test('selects the auto-login / most recent account first', () => {
  const users = [
    { steamId: '1', accountName: 'old', personaName: 'Old', mostRecent: false, timestampMs: 100 },
    { steamId: '2', accountName: 'new', personaName: 'New', mostRecent: false, timestampMs: 300 },
    { steamId: '3', accountName: 'recent', personaName: 'Recent', mostRecent: true, timestampMs: 200 },
  ];
  assert.equal(selectSteamAccount(users, 'old').accountName, 'old');
  assert.equal(selectSteamAccount(users, 'OLD').accountName, 'old');
  assert.equal(selectSteamAccount(users, null).accountName, 'recent');
  assert.equal(selectSteamAccount(users, 'not-found').accountName, 'recent');
  assert.equal(selectSteamAccount([], 'old'), null);
});

test('reads loginusers.vdf accounts with their login recency', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-login-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(
    path.join(root, 'config', 'loginusers.vdf'),
    `"users"
{
  "76561197960265729"
  {
    "AccountName" "fixture-player"
    "PersonaName" "Tester"
    "AutoLogin" "1"
    "timestamp" "1798211271"
  }
  "76561198000000000"
  {
    "AccountName" "second"
    "PersonaName" "Second"
    "MostRecent" "1"
    "timestamp" "1798000000"
  }
}`,
  );

  const users = readLoginUsers(root);
  assert.equal(users.length, 2);
  const tester = users.find((user) => user.accountName === 'fixture-player');
  assert.equal(tester.personaName, 'Tester');
  assert.equal(tester.autoLogin, true);
  assert.equal(tester.timestampMs, 1798211271000);
  assert.equal(selectSteamAccount(users, null).accountName, 'second');
});

test('deduplicates Windows library paths that differ only by case', { skip: process.platform !== 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-libs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const alternateCase = root.replace(/^([a-zA-Z]):/, (_, drive) => {
    const flipped = drive === drive.toLowerCase() ? drive.toUpperCase() : drive.toLowerCase();
    return `${flipped}:`;
  });
  write(
    path.join(root, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders"
{
  "0"
  {
    "path" ${vdfQuote(alternateCase)}
    "apps" { "100" "1" }
  }
}`,
  );

  assert.deepEqual(collectLibraryPaths(root), [root]);
});

test('chooses localized header / hero / capsule artwork and skips blurred placeholders', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-art-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cache730 = path.join(root, 'appcache', 'librarycache', '730');
  for (const file of [
    'header.jpg',
    'header_schinese.jpg',
    'library_header.jpg',
    'library_hero.jpg',
    'library_hero_blur.jpg',
    'library_hero_schinese.jpg',
    'library_600x900.jpg',
    'library_600x900_schinese.jpg',
    'logo.png',
  ]) {
    write(path.join(cache730, file), 'x');
  }

  const art = getCachedArtPaths(root, '730');
  assert.equal(path.basename(art.header), 'header_schinese.jpg');
  assert.equal(path.basename(art.hero), 'library_hero_schinese.jpg');
  assert.equal(path.basename(art.capsule), 'library_600x900_schinese.jpg');

  const cache999 = path.join(root, 'appcache', 'librarycache', '999');
  write(path.join(cache999, 'header.jpg'), 'x');
  write(path.join(cache999, 'library_hero_blur.jpg'), 'x');
  const fallback = getCachedArtPaths(root, '999');
  assert.equal(path.basename(fallback.header), 'header.jpg');
  assert.equal(path.basename(fallback.hero), 'header.jpg');
  assert.equal(path.basename(fallback.capsule), 'header.jpg');

  assert.deepEqual(getCachedArtPaths(root, 'missing'), { header: null, hero: null, capsule: null });
});

test('scans every Steam library, filters tools, keeps tool flags and ignores duplicate manifests', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-steam-'));
  const second = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-steam2-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(second, { recursive: true, force: true });
  });

  const rootApps = path.join(root, 'steamapps');
  const secondApps = path.join(second, 'steamapps');
  fs.mkdirSync(path.join(rootApps, 'common', 'Alpha'), { recursive: true });
  fs.mkdirSync(path.join(secondApps, 'common', 'OBS'), { recursive: true });

  write(
    path.join(rootApps, 'libraryfolders.vdf'),
    `"libraryfolders"
{
  "0"
  {
    "path" ${vdfQuote(root)}
    "apps" { "100" "1" }
  }
  "1"
  {
    "path" ${vdfQuote(second)}
    "apps" { "200" "1" "300" "1" "228980" "1" }
  }
}`,
  );

  write(
    path.join(rootApps, 'appmanifest_100.acf'),
    `"AppState"
{
  "appid" "100"
  "name" "Alpha Game"
  "StateFlags" "4"
  "installdir" "Alpha"
  "LastPlayed" "1700000000"
  "SizeOnDisk" "5000000000"
}`,
  );
  // A duplicate manifest for the same app in another library must be ignored.
  write(
    path.join(secondApps, 'appmanifest_100.acf'),
    `"AppState" { "appid" "100" "name" "Alpha Duplicate" "installdir" "Missing" }`,
  );
  write(
    path.join(secondApps, 'appmanifest_200.acf'),
    `"AppState"
{
  "appid" "200"
  "name" "OBS Studio"
  "StateFlags" "4"
  "installdir" "OBS"
}`,
  );
  write(
    path.join(secondApps, 'appmanifest_300.acf'),
    `"AppState"
{
  "appid" "300"
  "name" "Missing Install"
  "StateFlags" "4"
  "installdir" "NotHere"
}`,
  );
  write(
    path.join(secondApps, 'appmanifest_228980.acf'),
    `"AppState"
{
  "appid" "228980"
  "name" "Steamworks Common Redistributables"
  "installdir" "Steamworks Shared"
}`,
  );

  write(path.join(root, 'appcache', 'librarycache', '100', 'header.jpg'), 'x');

  const scan = scanSteamLibrary(root);
  const byId = new Map(scan.games.map((item) => [item.id, item]));
  assert.equal(scan.games.length, 4);
  assert.equal(scan.games.filter((item) => item.appId === '100').length, 1);
  assert.equal(byId.get('steam:100').name, 'Alpha Game');
  assert.equal(byId.get('steam:100').available, true);
  assert.equal(byId.get('steam:100').lastPlayedAt, 1700000000000);
  assert.equal(byId.get('steam:100').sizeBytes, 5000000000);
  assert.ok(byId.get('steam:100').artPaths.header.endsWith(path.join('100', 'header.jpg')));
  assert.equal(byId.get('steam:200').isTool, true);
  assert.equal(byId.get('steam:300').available, false);
  assert.equal(byId.get('steam:228980').isTool, true);
  assert.equal(byId.get('steam:100').isTool, false);
});
