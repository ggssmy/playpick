'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseVdf } = require('./vdf.cjs');
const { readSteamAppInfo } = require('./steam-appinfo.cjs');
const { getCachedArtPaths, isNonGameApp, KNOWN_TOOL_APPIDS } = require('./steam.cjs');

const STEAMID64_BASE = 76561197960265728n;
const LIBRARY_TYPES = new Set(['game', 'application']);
const SOFTWARE_TYPES = new Set(['application']);

function normalizeType(value) {
  return String(value || '').trim().toLowerCase();
}

function accountId3FromSteamId(steamId) {
  if (!steamId) return null;
  try {
    const value = BigInt(steamId) - STEAMID64_BASE;
    return value > 0n ? value.toString() : null;
  } catch {
    return null;
  }
}

function readLocalConfigApps(steamRoot, steamId) {
  const accountId = accountId3FromSteamId(steamId);
  if (!accountId) return new Map();
  const file = path.join(steamRoot, 'userdata', accountId, 'config', 'localconfig.vdf');
  const apps = new Map();
  try {
    const parsed = parseVdf(fs.readFileSync(file, 'utf8'));
    const appMap = parsed?.UserLocalConfigStore?.Software?.Valve?.Steam?.apps;
    if (!appMap || typeof appMap !== 'object') return apps;
    for (const [appId, raw] of Object.entries(appMap)) {
      if (!/^\d+$/.test(appId) || !raw || typeof raw !== 'object') continue;
      const playtimeMinutes = Number(raw.Playtime);
      const lastPlayedSeconds = Number(raw.LastPlayed);
      apps.set(appId, {
        playtimeMinutes: Number.isFinite(playtimeMinutes) && playtimeMinutes > 0 ? playtimeMinutes : 0,
        lastPlayedAt:
          Number.isFinite(lastPlayedSeconds) && lastPlayedSeconds > 0
            ? lastPlayedSeconds * 1000
            : null,
      });
    }
  } catch {
    // Some accounts have no localconfig yet; the cache fallback still works.
  }
  return apps;
}

function readLibraryCacheAppIds(steamRoot) {
  const ids = new Set();
  const directory = path.join(steamRoot, 'appcache', 'librarycache');
  try {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && /^\d+$/.test(entry.name)) ids.add(entry.name);
    }
  } catch {
    // No artwork cache is normal for a fresh Steam installation.
  }
  return ids;
}

function isToolApp(appId, name, type) {
  return SOFTWARE_TYPES.has(type) || KNOWN_TOOL_APPIDS.has(String(appId)) || isNonGameApp(appId, name);
}

function buildGame(appId, {
  steamRoot,
  installedGames,
  appInfo,
  localConfig,
  apiGame = null,
  useApiName = false,
  sourceLabel = 'local-cache',
  playtimeMinutes = 0,
  lastPlayedAt = null,
}) {
  const id = String(appId);
  const base = installedGames && installedGames.get(id);
  const meta = appInfo && appInfo.get(Number(id));
  let type = normalizeType(meta && meta.type);
  const name =
    (useApiName && apiGame && apiGame.name) ||
    (meta && meta.name) ||
    (apiGame && apiGame.name) ||
    (base && base.name) ||
    `Steam 应用 ${id}`;

  if (type && !LIBRARY_TYPES.has(type)) {
    if (!base) return null;
    // Installed software outside the game/application buckets is not part of
    // the account library view. The Tools page still handles explicit tools.
    if (!(meta && meta.name)) type = '';
    else if (!LIBRARY_TYPES.has(type)) return null;
  }
  if (!type) {
    // Without appinfo we can trust installed manifests. API results are
    // authoritative for ownership, so an owned app missing local metadata is
    // still shown rather than silently dropped. Unknown cache-only local
    // entries are skipped as noise.
    if (!base && !apiGame) return null;
  }
  if (!name || name.startsWith('Steam 应用 ')) return null;

  const installed = Boolean(base && base.available);
  const info = localConfig && localConfig.get(id);
  const artPaths = getCachedArtPaths(steamRoot, id);
  return {
    id: `steam:${id}`,
    source: 'steam',
    appId: id,
    name,
    isTool: isToolApp(id, name, type),
    available: installed,
    installDir: base ? base.installDir : null,
    libraryPath: base ? base.libraryPath : null,
    sizeBytes: base ? base.sizeBytes : 0,
    lastPlayedAt:
      (apiGame && Number(apiGame.rtime_last_played) > 0
        ? Number(apiGame.rtime_last_played) * 1000
        : null) ||
      (base && base.lastPlayedAt) ||
      (info && info.lastPlayedAt) ||
      lastPlayedAt ||
      null,
    playtimeMinutes:
      (apiGame && Number(apiGame.playtime_forever) > 0
        ? Number(apiGame.playtime_forever)
        : null) ||
      (info && info.playtimeMinutes) ||
      playtimeMinutes ||
      0,
    ownedSource: sourceLabel,
    artPaths,
  };
}

function readLocalSteamGames(steamRoot, { steamId, installedGames = [] } = {}) {
  const appInfo = readSteamAppInfo(steamRoot);
  const installedMap = new Map();
  for (const game of installedGames) {
    if (game && game.appId) installedMap.set(String(game.appId), game);
  }
  const localConfig = readLocalConfigApps(steamRoot, steamId);
  const candidates = new Set([
    ...readLibraryCacheAppIds(steamRoot),
    ...localConfig.keys(),
    ...installedMap.keys(),
  ]);

  const games = [];
  for (const appId of candidates) {
    const game = buildGame(appId, {
      steamRoot,
      installedGames: installedMap,
      appInfo,
      localConfig,
      sourceLabel: 'local-cache',
    });
    if (game) games.push(game);
  }
  games.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }));
  return games;
}

function buildSteamGamesFromApi(apiGames, { steamRoot, installedGames = [] } = {}) {
  const appInfo = readSteamAppInfo(steamRoot);
  const installedMap = new Map();
  for (const game of installedGames) {
    if (game && game.appId) installedMap.set(String(game.appId), game);
  }
  const games = [];
  const seen = new Set();
  for (const apiGame of Array.isArray(apiGames) ? apiGames : []) {
    const appId = String(apiGame && apiGame.appid ? apiGame.appid : '');
    if (!appId || seen.has(appId)) continue;
    seen.add(appId);
    const game = buildGame(appId, {
      steamRoot,
      installedGames: installedMap,
      appInfo,
      localConfig: null,
      apiGame,
      useApiName: true,
      sourceLabel: 'api',
    });
    if (game) games.push(game);
  }
  games.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }));
  return games;
}

module.exports = {
  readLocalConfigApps,
  readLibraryCacheAppIds,
  readLocalSteamGames,
  buildSteamGamesFromApi,
  accountId3FromSteamId,
};
