'use strict';

const fs = require('node:fs');
const path = require('node:path');

const IMAGE_RULES = {
  header: ['DieselGameBox', 'DieselGameBoxWide', 'Featured', 'DieselGameBoxTall'],
  hero: ['Featured', 'DieselGameBox', 'DieselGameBoxWide', 'DieselGameBoxTall'],
  capsule: ['DieselGameBoxTall', 'DieselGameBox', 'Featured'],
};

function readJsonFile(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function programDataRoot() {
  return process.env.ProgramData || process.env.PROGRAMDATA || 'C:\\ProgramData';
}

function epicManifestDirectories() {
  const base = path.join(programDataRoot(), 'Epic');
  return [
    path.join(base, 'EpicGamesLauncher', 'Data', 'Manifests'),
    path.join(base, 'UnrealEngineLauncher', 'Data', 'Manifests'),
  ];
}

function installedDatFiles() {
  const base = path.join(programDataRoot(), 'Epic');
  return [
    path.join(base, 'UnrealEngineLauncher', 'LauncherInstalled.dat'),
    path.join(base, 'EpicGamesLauncher', 'LauncherInstalled.dat'),
  ];
}

function executableName(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const cleaned = value.trim().replace(/^"(.*)"$/, '$1');
  const base = path.win32.basename(cleaned);
  return base.toLowerCase().endsWith('.exe') ? base : null;
}

function installedRecord(raw, source) {
  if (!raw || typeof raw !== 'object') return null;
  const appName = String(raw.AppName || raw.MainGameAppName || '').trim();
  const namespaceId = String(raw.NamespaceId || raw.CatalogNamespace || '').trim();
  const itemId = String(raw.ItemId || raw.CatalogItemId || '').trim();
  const catalogItemId = String(raw.CatalogItemId || '').trim();
  const installLocation = String(raw.InstallLocation || '').trim();
  if (!appName && !catalogItemId) return null;
  if (!installLocation || !fs.existsSync(installLocation)) return null;
  return {
    appName: appName || null,
    namespaceId: namespaceId || null,
    itemId: itemId || null,
    catalogItemId: catalogItemId || null,
    displayName: String(raw.DisplayName || appName || 'Epic 游戏').trim(),
    installDir: installLocation,
    launchExecutable: typeof raw.LaunchExecutable === 'string' ? raw.LaunchExecutable : null,
    processName: executableName(raw.LaunchExecutable),
    source,
  };
}

function readEpicInstalledGames() {
  const found = [];
  const seen = new Set();
  const add = (record) => {
    if (!record) return;
    const key = `${String(record.appName || '').toLowerCase()}|${String(record.catalogItemId || '').toLowerCase()}|${record.installDir.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(record);
  };

  for (const file of installedDatFiles()) {
    const parsed = readJsonFile(file);
    for (const raw of Array.isArray(parsed && parsed.InstallationList) ? parsed.InstallationList : []) {
      add(installedRecord(raw, file));
    }
  }

  for (const directory of epicManifestDirectories()) {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/\.item$/i.test(entry.name)) continue;
      const raw = readJsonFile(path.join(directory, entry.name));
      add(installedRecord(raw, path.join(directory, entry.name)));
    }
  }

  return found;
}

function accountCacheDirectory(accountRoot, accountId) {
  if (!accountRoot || !accountId) return null;
  return path.join(accountRoot, 'cache', 'prod', 'account', String(accountId));
}

function findEpicLibraryCacheFile(accountRoot, accountId) {
  if (!accountRoot) return null;
  if (accountId) {
    const direct = path.join(accountCacheDirectory(accountRoot, accountId), 'library-cache.json');
    return fs.existsSync(direct) ? direct : null;
  }
  const accountsDir = path.join(accountRoot, 'cache', 'prod', 'account');
  let directories;
  try {
    directories = fs.readdirSync(accountsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return null;
  }
  let newest = null;
  for (const directory of directories) {
    const candidate = path.join(accountsDir, directory.name, 'library-cache.json');
    try {
      const mtime = fs.statSync(candidate).mtimeMs;
      if (!newest || mtime > newest.mtime) newest = { file: candidate, mtime };
    } catch {
      // Ignore accounts without a cached library.
    }
  }
  return newest ? newest.file : null;
}

function bestImage(item, kind) {
  const images = Array.isArray(item && item.keyImages) ? item.keyImages : [];
  for (const type of IMAGE_RULES[kind]) {
    const match = images.find((image) => image && image.type === type && image.url);
    if (match) return match.url;
  }
  const fallback = images.find((image) => image && image.url);
  return fallback ? fallback.url : null;
}

function catalogEntryFor(catalog, item) {
  if (!catalog || !item) return null;
  const itemId = item.appId && item.appId.itemId;
  if (itemId && catalog[itemId] && catalog[itemId].item) return catalog[itemId].item;
  for (const entry of Object.values(catalog)) {
    const candidate = entry && entry.item;
    if (candidate && candidate.title === item.title) return candidate;
  }
  return null;
}

function installationFor(installedGames, { appName, namespaceId, itemId, catalogItemId, catalog }) {
  const lowerApp = String(appName || '').toLowerCase();
  const lowerNamespace = String(namespaceId || '').toLowerCase();
  const lowerItem = String(itemId || '').toLowerCase();
  const lowerCatalog = String(catalogItemId || '').toLowerCase();
  const releaseAppIds = new Set(
    (Array.isArray(catalog && catalog.releaseInfo) ? catalog.releaseInfo : [])
      .map((entry) => String(entry && entry.appId ? entry.appId : '').toLowerCase())
      .filter(Boolean),
  );
  return installedGames.find((entry) => {
    const installedApp = String(entry.appName || '').toLowerCase();
    if (lowerApp && installedApp && installedApp === lowerApp) return true;
    if (lowerApp && releaseAppIds.has(installedApp)) return true;
    if (lowerCatalog && entry.catalogItemId && String(entry.catalogItemId).toLowerCase() === lowerCatalog) return true;
    if (lowerNamespace && lowerItem && entry.namespaceId && entry.itemId) {
      if (
        String(entry.namespaceId).toLowerCase() === lowerNamespace &&
        String(entry.itemId).toLowerCase() === lowerItem
      ) {
        return true;
      }
    }
    if (lowerItem && entry.itemId && String(entry.itemId).toLowerCase() === lowerItem) return true;
    return false;
  }) || null;
}

function buildEpicGamesFromCache(libraryFile, { catalogFile, installedGames = [] } = {}) {
  const library = readJsonFile(libraryFile);
  const items = Array.isArray(library && library.items) ? library.items : [];
  const catalogRoot = catalogFile || (libraryFile ? path.join(path.dirname(libraryFile), '..', '..', 'catalog-cache.json') : null);
  const catalogPayload = catalogRoot ? readJsonFile(catalogRoot) : null;
  const catalog = catalogPayload && catalogPayload.items ? catalogPayload.items : {};
  const games = [];
  const seen = new Set();

  for (const item of items) {
    if (!item || (item.recordType && item.recordType !== 'APPLICATION')) continue;
    if (item.owned === false) continue;
    const appId = item.appId && typeof item.appId === 'object' ? item.appId : {};
    const appName = String(appId.appName || '').trim();
    const itemId = String(appId.itemId || '').trim();
    const id = appName || itemId;
    if (!id || seen.has(id)) continue;
    const catalogItem = catalogEntryFor(catalog, item);
    const install = installationFor(installedGames, {
      appName,
      namespaceId: appId.namespaceId,
      itemId,
      catalogItemId: catalogItem && catalogItem.id ? `${appId.namespaceId}:${itemId}` : null,
      catalog: catalogItem,
    });
    seen.add(id);
    games.push({
      id: `epic:${id}`,
      source: 'epic',
      appId: appName || null,
      epicAppName: appName || null,
      epicItemId: itemId || null,
      epicNamespaceId: appId.namespaceId || null,
      name: String(item.title || (catalogItem && catalogItem.title) || 'Epic 游戏').trim(),
      isTool: false,
      available: Boolean(install),
      installDir: install ? install.installDir : null,
      launchExecutable: install ? install.launchExecutable : null,
      processName: install ? install.processName : null,
      libraryPath: null,
      sizeBytes: 0,
      lastPlayedAt: null,
      owned: true,
      art: {
        header: bestImage(catalogItem, 'header'),
        hero: bestImage(catalogItem, 'hero'),
        capsule: bestImage(catalogItem, 'capsule'),
      },
      artPaths: null,
    });
  }

  games.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }));
  return {
    games,
    fetchedAt: library && library.cachedAt ? new Date(library.cachedAt).toISOString() : null,
    libraryFile,
  };
}

function readEpicLibraryGames({ accountRoot, accountId, installedGames = readEpicInstalledGames(), libraryFile = null } = {}) {
  const file = libraryFile || findEpicLibraryCacheFile(accountRoot, accountId);
  if (!file || !fs.existsSync(file)) return { games: [], fetchedAt: null, libraryFile: null };
  return buildEpicGamesFromCache(file, { installedGames });
}

function epicProtocolUrl(appName, action = 'launch') {
  const clean = String(appName || '').trim();
  if (!clean) throw new Error('这个 Epic 游戏缺少启动标识');
  const params = new URLSearchParams();
  params.set('action', action === 'install' ? 'installer' : action);
  if (action === 'launch') params.set('silent', 'true');
  return `com.epicgames.launcher://apps/${encodeURIComponent(clean)}?${params.toString()}`;
}

module.exports = {
  readEpicInstalledGames,
  findEpicLibraryCacheFile,
  buildEpicGamesFromCache,
  readEpicLibraryGames,
  epicProtocolUrl,
};
