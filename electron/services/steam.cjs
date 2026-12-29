'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseVdf } = require('./vdf.cjs');

const REG_STEAM_KEY = 'HKCU\\Software\\Valve\\Steam';
const REG_STEAM_MACHINE_KEYS = [
  'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam',
  'HKLM\\SOFTWARE\\Valve\\Steam',
];

// Installed Steam tools / runtimes that should not be treated as games.
// They are still readable when the user enables "包含工具/软件" in the app.
const KNOWN_TOOL_APPIDS = new Set([
  '228980', // Steamworks Common Redistributables
  '250820', // SteamVR
  '1070560', // Steam Linux Runtime 1.0 (scout)
  '1391110', // Steam Linux Runtime 2.0 (soldier)
  '1628350', // Steam Linux Runtime 3.0 (sniper)
  '1493710', // Proton Experimental
  '431960', // Wallpaper Engine
  '993090', // Lossless Scaling
  '1905180', // OBS Studio
  '1447430', // 小黑盒加速器
  '1787090', // MyDockFinder
]);

const TOOL_NAME_RE =
  /^(?:steamworks common redistributables|steam linux runtime\b|steamvr\b|proton\s+(?:experimental|hotfix|next|\d+(?:\.\d+)?)\b|obs studio\b|wallpaper engine\b|lossless scaling\b|mydockfinder\b|小黑盒加速器)/i;

const ART_EXT_RE = /\.(?:jpe?g|png|webp)$/i;

const LANGUAGE_SUFFIX_RE =
  /_(?:english|schinese|tchinese|japanese|koreana|french|german|spanish|latam|brazilian|russian|polish|thai|vietnamese|turkish|italian|portuguese|dutch|swedish|finnish|norwegian|danish|czech|hungarian|romanian|greek|ukrainian|bulgarian|arabic|indonesian)$/i;

const ART_RULES = {
  header: [
    { re: /^header(?:_|$)/, rank: 0 },
    { re: /^library_header(?:_|$)/, rank: 1 },
    { re: /^library_hero(?:_|$)/, rank: 4 },
    { re: /^library_600x900(?:_|$)/, rank: 6 },
  ],
  hero: [
    { re: /^library_hero(?:_|$)/, rank: 0 },
    { re: /^library_header(?:_|$)/, rank: 3 },
    { re: /^header(?:_|$)/, rank: 4 },
    { re: /^library_600x900(?:_|$)/, rank: 6 },
  ],
  capsule: [
    { re: /^library_600x900(?:_|$)/, rank: 0 },
    { re: /^library_portrait(?:_|$)/, rank: 1 },
    { re: /^library_hero(?:_|$)/, rank: 4 },
    { re: /^header(?:_|$)/, rank: 5 },
    { re: /^library_header(?:_|$)/, rank: 6 },
  ],
};

function normalizeSteamPath(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/^"(.*)"$/, '$1').replace(/\//g, '\\');
  if (!cleaned) return null;
  return path.normalize(cleaned);
}

function queryRegistryValue(name, key = REG_STEAM_KEY) {
  if (process.platform !== 'win32') return null;
  try {
    const output = execFileSync('reg', ['query', key, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s*(.*)$`, 'i'));
      if (match) return match[1].trim();
    }
  } catch {
    // Missing registry values are normal when Steam is not installed.
  }
  return null;
}

function isSteamRoot(candidate) {
  if (!candidate) return false;
  return (
    fs.existsSync(path.join(candidate, 'steam.exe')) ||
    fs.existsSync(path.join(candidate, 'steamapps'))
  );
}

function findSteamRoot() {
  const candidates = [];

  const fromRegistry = queryRegistryValue('SteamPath');
  if (fromRegistry) candidates.push(fromRegistry);

  if (process.env.SteamPath) candidates.push(process.env.SteamPath);
  if (process.env.STEAM_PATH) candidates.push(process.env.STEAM_PATH);

  if (process.platform === 'win32') {
    if (process.env['ProgramFiles(x86)']) {
      candidates.push(path.join(process.env['ProgramFiles(x86)'], 'Steam'));
    }
    if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, 'Steam'));
    candidates.push('C:\\Steam', 'D:\\Steam', 'E:\\Steam');
  } else {
    candidates.push(
      path.join(os.homedir(), '.steam', 'steam'),
      path.join(os.homedir(), '.local', 'share', 'Steam'),
    );
  }

  for (const candidate of candidates) {
    const normalized = normalizeSteamPath(candidate);
    if (normalized && isSteamRoot(normalized)) return normalized;
  }
  return null;
}

/**
 * Tests whether a PID exists without opening a handle that needs write access.
 * On Windows an access-denied result still proves that the process exists.
 */
function isProcessAlive(pid) {
  const numericPid = Number(pid);
  if (!Number.isInteger(numericPid) || numericPid <= 0) return false;
  try {
    process.kill(numericPid, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === 'EPERM');
  }
}

function getSteamRunningAppId() {
  if (process.platform !== 'win32') return null;
  const raw = queryRegistryValue('RunningAppID');
  const appId = Number(raw);
  return Number.isInteger(appId) && appId > 0 ? String(appId) : null;
}

function readSteamPidFromRegistry() {
  for (const key of REG_STEAM_MACHINE_KEYS) {
    const value = queryRegistryValue('SteamPID', key);
    const pid = Number(value);
    if (Number.isInteger(pid) && pid > 0) return pid;
  }
  return null;
}

function isSteamRunning() {
  if (process.platform !== 'win32') return false;

  let listed = false;
  try {
    const output = execFileSync('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    listed = /"steam\.exe"/i.test(output);
  } catch {
    // Fall through to the registry/PID check below.
  }
  if (listed) return true;

  // A process running at a different integrity level (for example a Steam
  // client started as administrator) can be hidden from tasklist. Steam writes
  // its live PID to the registry, so use that as a second, independent signal.
  return isProcessAlive(readSteamPidFromRegistry());
}

function readLoginUsers(steamRoot) {
  const file = path.join(steamRoot, 'config', 'loginusers.vdf');
  try {
    const parsed = parseVdf(fs.readFileSync(file, 'utf8'));
    const users = parsed.users;
    if (!users || typeof users !== 'object') return [];

    return Object.entries(users)
      .filter(([, value]) => value && typeof value === 'object')
      .map(([steamId, value]) => ({
        steamId,
        accountName: String(value.AccountName || ''),
        personaName: String(value.PersonaName || value.AccountName || 'Steam 用户'),
        autoLogin: String(value.AutoLogin || '') === '1',
        mostRecent: String(value.MostRecent || '') === '1',
        timestampMs: Number(value.timestamp || 0) > 0 ? Number(value.timestamp) * 1000 : null,
      }));
  } catch {
    return [];
  }
}

function selectSteamAccount(users, autoLoginUser) {
  if (!Array.isArray(users) || users.length === 0) return null;

  if (autoLoginUser) {
    const match = users.find(
      (user) => user.accountName.toLowerCase() === autoLoginUser.toLowerCase(),
    );
    if (match) return match;
  }

  const mostRecent = users.find((user) => user.mostRecent);
  if (mostRecent) return mostRecent;

  return [...users].sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0))[0] || null;
}

function readSteamAvatar(steamRoot, steamId) {
  const cacheDir = path.join(steamRoot, 'config', 'avatarcache');
  for (const [ext, mime] of [
    ['.png', 'image/png'],
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
  ]) {
    try {
      const file = path.join(cacheDir, `${steamId}${ext}`);
      if (fs.existsSync(file)) {
        return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
      }
    } catch {
      // Ignore unreadable cache files.
    }
  }
  return null;
}

function readSteamStatus() {
  const root = findSteamRoot();
  const installed = Boolean(root && isSteamRoot(root));

  if (!installed) {
    return {
      installed: false,
      root: null,
      running: false,
      runningAppId: null,
      autoLoginUser: null,
      account: null,
      accounts: [],
      accountsCount: 0,
      detectedAt: new Date().toISOString(),
    };
  }

  const running = isSteamRunning();
  const runningAppId = getSteamRunningAppId();
  const autoLoginUser = queryRegistryValue('AutoLoginUser');
  const users = readLoginUsers(root);
  const account = selectSteamAccount(users, autoLoginUser);
  const accounts = users.map((user) => ({
    ...user,
    avatar: readSteamAvatar(root, user.steamId),
  }));
  const currentId = account ? account.steamId : null;

  return {
    installed: true,
    root,
    running,
    runningAppId,
    autoLoginUser,
    accountsCount: users.length,
    account: account
      ? {
          ...accounts.find((user) => user.steamId === currentId),
          current: true,
        }
      : null,
    accounts: accounts.map((user) => ({
      ...user,
      current: user.steamId === currentId,
    })),
    detectedAt: new Date().toISOString(),
  };
}

function setSteamAutoLoginUser(accountName) {
  if (process.platform !== 'win32') throw new Error('仅支持 Windows 上的 Steam 账号切换');
  const name = String(accountName || '').trim();
  if (!name) throw new Error('Steam 账号名称无效');
  try {
    execFileSync('reg', ['add', REG_STEAM_KEY, '/v', 'AutoLoginUser', '/t', 'REG_SZ', '/d', name, '/f'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    throw new Error(`无法写入 Steam 自动登录配置：${error.message}`);
  }
}

function collectLibraryPaths(steamRoot) {
  // Windows paths are case-insensitive; registry values and libraryfolders.vdf
  // often disagree on the drive-letter case, so dedupe by a folded key.
  const found = new Map();
  const add = (candidate) => {
    const normalized = normalizeSteamPath(candidate);
    if (!normalized) return;
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (!found.has(key)) found.set(key, normalized);
  };

  add(steamRoot);

  const libraryFoldersFile = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
  try {
    const parsed = parseVdf(fs.readFileSync(libraryFoldersFile, 'utf8'));
    const folders = parsed.libraryfolders;
    if (folders && typeof folders === 'object') {
      for (const entry of Object.values(folders)) {
        if (typeof entry === 'string') {
          // Very old Steam client format: "1" "D:\\SteamLibrary"
          add(entry);
        } else if (entry && typeof entry === 'object') {
          add(entry.path);
        }
      }
    }
  } catch {
    // The base installation is still useful if libraryfolders.vdf is missing.
  }

  return [...found.values()];
}

function isNonGameApp(appId, name = '') {
  return KNOWN_TOOL_APPIDS.has(String(appId)) || TOOL_NAME_RE.test(name);
}

function scoreArtCandidate(file, kind) {
  const extension = path.extname(file);
  if (!ART_EXT_RE.test(extension)) return null;
  const base = file.slice(0, -extension.length).toLowerCase();
  if (base.includes('_blur')) return null;

  let kindRank = Infinity;
  for (const rule of ART_RULES[kind]) {
    if (rule.re.test(base)) {
      kindRank = rule.rank;
      break;
    }
  }
  if (kindRank === Infinity) return null;

  let languageRank = 2;
  if (/(^|_)schinese$/i.test(base)) languageRank = 0;
  else if (!LANGUAGE_SUFFIX_RE.test(base)) languageRank = 1;

  const extensionRank = extension.toLowerCase() === '.jpg' || extension.toLowerCase() === '.jpeg' ? 0 : 1;
  return [kindRank, languageRank, extensionRank, base];
}

function compareScores(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

function getCachedArtPaths(steamRoot, appId) {
  const result = { header: null, hero: null, capsule: null };
  if (!steamRoot || !appId) return result;

  const cacheDir = path.join(steamRoot, 'appcache', 'librarycache', String(appId));
  let entries;
  try {
    entries = fs.readdirSync(cacheDir, { withFileTypes: true });
  } catch {
    return result;
  }

  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  for (const kind of Object.keys(ART_RULES)) {
    const candidates = files
      .map((file) => ({ file, score: scoreArtCandidate(file, kind) }))
      .filter((candidate) => candidate.score)
      .sort((a, b) => compareScores(a.score, b.score));
    if (candidates.length > 0) {
      result[kind] = path.join(cacheDir, candidates[0].file);
    }
  }
  return result;
}

function readAppManifest(manifestFile, appId, libraryPath, steamRoot) {
  const raw = fs.readFileSync(manifestFile, 'utf8');
  const parsed = parseVdf(raw);
  const app = parsed.AppState;
  if (!app || typeof app !== 'object') return null;

  const installDirName = String(app.installdir || '');
  const installDir = installDirName
    ? path.join(libraryPath, 'steamapps', 'common', installDirName)
    : null;
  const name = String(app.name || `Steam 应用 ${appId}`).trim() || `Steam 应用 ${appId}`;
  const lastPlayedSeconds = Number(app.LastPlayed || 0);

  return {
    id: `steam:${appId}`,
    source: 'steam',
    appId: String(appId),
    name,
    isTool: isNonGameApp(appId, name),
    available: Boolean(installDir && fs.existsSync(installDir)),
    installDir,
    libraryPath,
    sizeBytes: Number(app.SizeOnDisk || 0) || 0,
    lastPlayedAt: lastPlayedSeconds > 0 ? lastPlayedSeconds * 1000 : null,
    artPaths: getCachedArtPaths(steamRoot, appId),
  };
}

function scanSteamLibrary(steamRoot) {
  const games = [];
  const seen = new Set();
  const libraryPaths = collectLibraryPaths(steamRoot);

  for (const libraryPath of libraryPaths) {
    const steamappsDir = path.join(libraryPath, 'steamapps');
    let manifestFiles;
    try {
      manifestFiles = fs
        .readdirSync(steamappsDir)
        .filter((file) => /^appmanifest_\d+\.acf$/i.test(file));
    } catch {
      continue;
    }

    for (const manifestName of manifestFiles) {
      const match = manifestName.match(/^appmanifest_(\d+)\.acf$/i);
      if (!match) continue;
      const appId = match[1];
      if (seen.has(appId)) continue;

      try {
        const game = readAppManifest(path.join(steamappsDir, manifestName), appId, libraryPath, steamRoot);
        if (!game) continue;
        seen.add(appId);
        games.push(game);
      } catch (error) {
        console.warn(`[steam] 跳过无法读取的清单 ${manifestName}: ${error.message}`);
      }
    }
  }

  games.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }));
  return { games, libraryPaths };
}

module.exports = {
  KNOWN_TOOL_APPIDS,
  findSteamRoot,
  isProcessAlive,
  isSteamRunning,
  getSteamRunningAppId,
  isNonGameApp,
  readLoginUsers,
  selectSteamAccount,
  readSteamStatus,
  setSteamAutoLoginUser,
  collectLibraryPaths,
  getCachedArtPaths,
  scanSteamLibrary,
};
