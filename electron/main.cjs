'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  net,
  protocol,
  shell,
} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const {
  readSteamStatus,
  scanSteamLibrary,
  getSteamRunningAppId,
  setSteamAutoLoginUser,
  isSteamRunning,
} = require('./services/steam.cjs');
const { setLoginUsersAccount } = require('./services/steam-accounts.cjs');
const { readLocalSteamGames, buildSteamGamesFromApi } = require('./services/steam-owned.cjs');
const {
  blockGame,
  restoreGame,
  restoreAll,
  startNewRound,
  applyDraw,
  chooseEligibleGame,
  setSettings,
  upsertCustomGame,
  removeCustomGame,
  createDefaultState,
  snapshotGame,
  upsertTool,
  removeTool,
  setToolEnabled,
  addPlaytime,
  setEpicCache,
  setGameSoftware,
} = require('./services/game-state.cjs');
const { buildViewModel } = require('./services/view-state.cjs');
const { StateStore } = require('./services/store.cjs');
const { normalizeCustomInput } = require('./services/custom-games.cjs');
const {
  launchCustomGame,
  launchSteamGame,
  launchEpicGame,
  isProcessRunningByName,
} = require('./services/launcher.cjs');
const {
  readEpicStatus,
  fetchEpicPromotions,
  epicStoreUrl,
  epicLauncherUrl,
  isEpicRunning,
  EPIC_ACCOUNT_URL,
  EPIC_FREE_GAMES_PAGE,
} = require('./services/epic.cjs');
const {
  readEpicInstalledGames,
  readEpicLibraryGames,
  epicProtocolUrl,
} = require('./services/epic-games.cjs');
const {
  safeKey: epicAccountKey,
  readSavedEpicAccounts,
  findSavedAccountForCurrent,
  saveEpicAccountSnapshot,
  accountListForUi,
  getSavedEpicAccount,
  applyEpicAccountSnapshot,
  getEpicSnapshotGames,
} = require('./services/epic-accounts.cjs');
const {
  deleteCredential,
  EPIC_CREDENTIAL_TARGET,
  setBridgeTempDirectory,
} = require('./services/windows-credential.cjs');
const { nextSteamMonitorState } = require('./services/session-monitor.cjs');
const { buildToolGameIndex, isGameHiddenAsTool } = require('./services/tool-links.cjs');
const { cleanMemory, setMemoryTempDirectory } = require('./services/memory-cleaner.cjs');
const { pathExists } = require('./services/file-exists.cjs');
const { applySoftwareClassification } = require('./services/software-classification.cjs');

app.setName('PlayPick');

const CLI_DATA_DIR = process.argv
  .find((arg) => arg.startsWith('--data-dir='))
  ?.slice('--data-dir='.length);
const DATA_DIR = path.resolve(
  process.env.GAMEDRAW_DATA_DIR || CLI_DATA_DIR || path.join(app.getPath('appData'), 'PlayPick'),
);
app.setPath('userData', DATA_DIR);
setBridgeTempDirectory(path.join(DATA_DIR, 'temp'));
setMemoryTempDirectory(path.join(DATA_DIR, 'temp'));

// Hardware acceleration is a process-startup switch in Chromium. Read just the
// state file before Electron becomes ready so the preference applies on this
// launch; the full store load (with corrupt-file recovery) still happens later.
try {
  const bootRaw = fs.readFileSync(path.join(DATA_DIR, 'state.json'), 'utf8').replace(/^\uFEFF/, '');
  const bootState = JSON.parse(bootRaw);
  if (bootState && bootState.settings && bootState.settings.hardwareAcceleration === false) {
    app.disableHardwareAcceleration();
  }
} catch {
  // Missing or corrupt state is handled by StateStore.load() after ready.
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.playpick.desktop');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gamedraw',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const APP_TITLE = '玩什么 PlayPick';
const WINDOW_THEMES = {
  classic: { background: '#090b09', overlay: '#0b0d0a', symbol: '#c7ccbc' },
  aurora: { background: '#070b1a', overlay: '#070b1a', symbol: '#eaf3ff' },
  sky: { background: '#edf5ff', overlay: '#f7fbff', symbol: '#14213d' },
  midnight: { background: '#070810', overlay: '#070810', symbol: '#eef0ff' },
  sakura: { background: '#170b18', overlay: '#170b18', symbol: '#fff2f8' },
};

function windowTheme(theme) {
  return WINDOW_THEMES[theme] || WINDOW_THEMES.aurora;
}
const MIME_BY_EXTENSION = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};
const WALLPAPER_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif'];

const LSFG_STEAM_APP_ID = '993090';
const BUILTIN_TOOL_DEFS = [
  {
    id: 'lsfg',
    name: 'LSFG',
    title: 'LSFG · Lossless Scaling',
    subtitle: 'Lossless Scaling',
    description: 'Lossless Scaling 的 LSFG 帧生成工具',
    steamAppId: LSFG_STEAM_APP_ID,
    aliases: ['lossless scaling', 'losslessscaling', 'lsfg'],
    hint: 'Steam 安装 Lossless Scaling 后会自动移除游戏库并加入游戏工具；未安装时可选择可执行文件安装路径。',
  },
  {
    id: 'waittool',
    name: 'Watt Toolkit',
    title: 'Watt Toolkit（Waittool）',
    subtitle: 'Waittool / Steam++',
    description: 'Watt Toolkit（原 Steam++）网络与游戏工具',
    aliases: ['watt toolkit', 'waittool', 'steam++', 'steampp', '瓦特工具箱'],
    hint: '检测到会从游戏库移入游戏工具；未安装时可选择 Steam++.exe 或 WattToolkit.exe 的安装路径。',
  },
];

function wattToolkitCandidates() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return [
    localAppData && path.join(localAppData, 'Microsoft', 'WindowsApps', 'Steam++.exe'),
    localAppData && path.join(localAppData, 'Microsoft', 'WindowsApps', 'WattToolkit.exe'),
    localAppData && path.join(localAppData, 'Programs', 'Watt Toolkit', 'WattToolkit.exe'),
    localAppData && path.join(localAppData, 'Programs', 'Steam++', 'Steam++.exe'),
    path.join(programFiles, 'Watt Toolkit', 'WattToolkit.exe'),
    path.join(programFilesX86, 'Watt Toolkit', 'WattToolkit.exe'),
    path.join(programFiles, 'Steam++', 'Steam++.exe'),
    path.join(programFilesX86, 'Steam++', 'Steam++.exe'),
  ].filter(Boolean);
}

function findWattToolkitPath() {
  return wattToolkitCandidates().find((candidate) => pathExists(candidate)) || null;
}

let mainWindow = null;
let store = null;
let appState = createDefaultState();
let artPaths = new Map();
let steamCache = {
  steam: {
    installed: false,
    root: null,
    running: false,
    autoLoginUser: null,
    account: null,
    accountsCount: 0,
    detectedAt: new Date().toISOString(),
  },
  steamGames: [],
  installedGames: [],
  libraryPaths: [],
};
let epicInfo = {
  installed: false,
  launcherPath: null,
  running: false,
  version: null,
  accountRoot: null,
  account: null,
  loggedIn: false,
};
let epicGames = [];
let epicGamesMeta = {
  accountKey: null,
  source: null,
  fetchedAt: null,
  updatedAt: 0,
};
let epicInstalledGames = [];
let steamOwnedCache = new Map();
let steamOwnedMeta = {
  source: 'local-cache',
  accountSteamId: null,
  fetchedAt: null,
  error: null,
  count: 0,
};
let steamOwnershipInFlight = null;
let activeSession = null;
let activeSessionMonitor = null;

function errorMessage(error) {
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return '操作没有成功，请稍后再试';
}

function getAllCustomGames() {
  return appState.customGames.map((entry) => ({
    id: `custom:${entry.id}`,
    source: 'custom',
    name: entry.name,
    path: entry.path,
    args: entry.args,
    workingDir: entry.workingDir,
    icon: entry.icon,
    isTool: false,
    available: pathExists(entry.path),
    installDir: null,
    art: { header: null, hero: null, capsule: null },
    lastPlayedAt: null,
  }));
}

function normalizeBuiltinPath(filePath) {
  if (!filePath) return '';
  try {
    return path.resolve(filePath).toLowerCase();
  } catch {
    return String(filePath).toLowerCase();
  }
}

function findInstalledSteamGame(appId) {
  const target = String(appId || '');
  return (
    (steamCache.installedGames || []).find(
      (game) => String(game.appId || '') === target && game.available !== false,
    ) ||
    steamCache.steamGames.find(
      (game) => String(game.appId || '') === target && game.available,
    ) ||
    null
  );
}

function builtinInstallInfo(def) {
  if (def.steamAppId) {
    const steamGame = findInstalledSteamGame(def.steamAppId);
    if (steamGame) {
      return {
        installed: true,
        source: 'steam',
        appId: def.steamAppId,
        path: steamGame.installDir || null,
      };
    }
  }
  if (def.id === 'waittool') {
    const found = findWattToolkitPath();
    if (found) return { installed: true, source: 'file', appId: null, path: found };
  }
  return { installed: false, source: null, appId: null, path: null };
}

function findBuiltinTool(def, tools = appState.tools, detection = null) {
  const list = Array.isArray(tools) ? tools : [];
  const direct = list.find((tool) => tool.builtin === def.id);
  if (direct) return direct;
  if (def.steamAppId) {
    const steamTool = list.find(
      (tool) => tool.source === 'steam' && String(tool.appId || '') === def.steamAppId,
    );
    if (steamTool) return steamTool;
  }
  if (detection && detection.source === 'file' && detection.path) {
    const target = normalizeBuiltinPath(detection.path);
    const fileTool = list.find(
      (tool) => tool.source !== 'steam' && normalizeBuiltinPath(tool.path) === target,
    );
    if (fileTool) return fileTool;
  }
  return null;
}

function ensureBuiltinTools() {
  const now = new Date().toISOString();
  let next = appState;
  let changed = false;

  for (const def of BUILTIN_TOOL_DEFS) {
    const detection = builtinInstallInfo(def);
    let existing = findBuiltinTool(def, next.tools, detection);

    // An executable path chosen by the user (or an existing standalone tool)
    // wins over automatic Steam detection, so switching installations does not
    // silently replace a working custom path.
    if (existing && existing.source !== 'steam' && existing.path && pathExists(existing.path)) {
      if (existing.builtin !== def.id) {
        next = upsertTool(next, { ...existing, builtin: def.id, updatedAt: now });
        changed = true;
      }
      continue;
    }

    if (!detection.installed) continue;

    if (detection.source === 'steam') {
      if (
        !existing ||
        existing.source !== 'steam' ||
        String(existing.appId || '') !== detection.appId ||
        existing.builtin !== def.id
      ) {
        const entry = {
          id: existing?.id || `builtin-${def.id}`,
          name: existing?.name || def.name,
          source: 'steam',
          appId: detection.appId,
          path: null,
          args: '',
          workingDir: '',
          icon: null,
          enabled: existing ? existing.enabled !== false : false,
          builtin: def.id,
          addedAt: existing?.addedAt || now,
          updatedAt: now,
        };
        next = upsertTool(next, entry);
        changed = true;
      }
      continue;
    }

    if (
      !existing ||
      existing.source === 'steam' ||
      normalizeBuiltinPath(existing.path) !== normalizeBuiltinPath(detection.path) ||
      existing.builtin !== def.id
    ) {
      const entry = {
        id: existing?.id || `builtin-${def.id}`,
        name: existing?.name || def.name,
        source: 'file',
        path: detection.path,
        args: '',
        workingDir: path.dirname(detection.path),
        icon: existing?.icon || null,
        enabled: existing ? existing.enabled !== false : false,
        builtin: def.id,
        addedAt: existing?.addedAt || now,
        updatedAt: now,
      };
      next = upsertTool(next, entry);
      changed = true;
    }
  }

  if (changed) commit(next);
  return changed;
}

function getBuiltinToolViews() {
  return BUILTIN_TOOL_DEFS.map((def) => {
    const detection = builtinInstallInfo(def);
    const tool = findBuiltinTool(def, appState.tools, detection);
    let installed = detection.installed;
    let source = detection.source;
    let detectedPath = detection.path;

    if (tool) {
      if (tool.source === 'steam') {
        const game = findSteamGameByAppId(tool.appId);
        if (game && game.available) {
          installed = true;
          source = 'steam';
          detectedPath = game.installDir || detectedPath;
        }
      } else if (tool.path && pathExists(tool.path)) {
        installed = true;
        source = 'file';
        detectedPath = tool.path;
      }
    }

    return {
      id: def.id,
      name: def.name,
      title: def.title,
      subtitle: def.subtitle,
      description: def.description,
      hint: def.hint,
      installed,
      source,
      path: detectedPath || null,
      toolId: tool?.id || null,
      toolAvailable: Boolean(
        tool &&
          (tool.source === 'steam'
            ? (() => {
                const game = findSteamGameByAppId(tool.appId);
                return Boolean(game && game.available);
              })()
            : pathExists(tool.path)),
      ),
    };
  });
}

function builtinLibraryAliases() {
  const aliases = new Set();
  for (const tool of appState.tools) {
    if (!tool.builtin) continue;
    const def = BUILTIN_TOOL_DEFS.find((item) => item.id === tool.builtin);
    if (!def) continue;
    for (const alias of def.aliases) aliases.add(alias);
  }
  return aliases;
}

function getAllGames() {
  const index = buildToolGameIndex(appState.tools);
  const hiddenBuiltinNames = builtinLibraryAliases();
  const visible = [...steamCache.steamGames, ...epicGames, ...getAllCustomGames()].filter((game) => {
    if (isGameHiddenAsTool(game, index)) return false;
    if (hiddenBuiltinNames.size > 0) {
      const name = String(game.name || '').trim().toLowerCase();
      if (hiddenBuiltinNames.has(name)) return false;
    }
    return true;
  });
  return applySoftwareClassification(visible, appState.softwareGameIds);
}

function findGame(gameId) {
  if (typeof gameId !== 'string') return null;
  return getAllGames().find((game) => game.id === gameId) || null;
}

function findSteamGameByAppId(appId) {
  const target = String(appId || '');
  return steamCache.steamGames.find((game) => game.appId === target) || null;
}

function getToolViews() {
  return appState.tools.map((tool) => {
    const isSteam = tool.source === 'steam';
    const steamGame = isSteam ? findSteamGameByAppId(tool.appId) : null;
    return {
      ...tool,
      source: isSteam ? 'steam' : 'file',
      available: isSteam ? Boolean(steamGame && steamGame.available) : pathExists(tool.path),
      extension: isSteam ? null : path.extname(tool.path).replace(/^\./, '').toLowerCase(),
      art: isSteam && steamGame ? steamGame.art : null,
      installDir: isSteam && steamGame ? steamGame.installDir : null,
    };
  });
}

function toolSnapshot(tool, enabled) {
  const isSteam = tool.source === 'steam';
  const steamGame = isSteam ? findSteamGameByAppId(tool.appId) : null;
  return {
    id: tool.id,
    name: tool.name,
    source: isSteam ? 'steam' : 'file',
    appId: isSteam ? tool.appId : null,
    path: isSteam ? null : tool.path,
    args: isSteam ? '' : tool.args,
    workingDir: isSteam ? '' : tool.workingDir,
    icon: isSteam ? null : tool.icon || null,
    art: isSteam && steamGame ? steamGame.art : null,
    extension: isSteam ? null : path.extname(tool.path).replace(/^\./, '').toLowerCase(),
    available: isSteam ? Boolean(steamGame && steamGame.available) : pathExists(tool.path),
    enabled,
    status: enabled ? 'pending' : 'off',
    error: null,
  };
}

async function launchToolEntry(tool) {
  if (tool.source === 'steam') {
    const game = findSteamGameByAppId(tool.appId);
    if (!steamCache.steam.installed) throw new Error('未检测到 Steam，无法启动该游戏工具');
    if (!game || !game.available) throw new Error('该 Steam 游戏当前未安装或不可用');
    await launchSteamGame({ appId: tool.appId }, { shell });
    return;
  }
  await launchCustomGame(
    { path: tool.path, args: tool.args, workingDir: tool.workingDir },
    { spawn, shell },
  );
}

function getEpicView() {
  const accounts = accountListForUi({
    dataDir: DATA_DIR,
    account: epicInfo.account,
    accountRoot: epicInfo.accountRoot,
  });
  return {
    ...epicInfo,
    freeGames: appState.epicCache,
    accountUrl: EPIC_ACCOUNT_URL,
    freeGamesPageUrl: EPIC_FREE_GAMES_PAGE,
    accounts,
    gamesCount: epicGames.length,
    installedGamesCount: epicInstalledGames.length,
    downloadUrl: 'https://store.epicgames.com/zh-CN/download',
  };
}

function getViewModel() {
  const games = getAllGames();
  const base = buildViewModel(appState, {
    steam: steamCache.steam,
    steamGames: games.filter((game) => game.source === 'steam'),
    epicGames: games.filter((game) => game.source === 'epic'),
    customGames: games.filter((game) => game.source === 'custom'),
  });

  return {
    ...base,
    steam: {
      ...steamCache.steam,
      ownership: { ...steamOwnedMeta },
    },
    tools: getToolViews(),
    builtinTools: getBuiltinToolViews(),
    runtime: {
      hardwareAccelerationActive: app.isHardwareAccelerationEnabled(),
      version: app.getVersion(),
      platform: process.platform,
      dataDir: DATA_DIR,
    },
    activeSession: activeSession ? structuredClone(activeSession) : null,
    playtime: { ...appState.playtime },
    epic: getEpicView(),
    epicGamesMeta: { ...epicGamesMeta },
  };
}

function registerArt(steamRoot, games) {
  artPaths = new Map();
  if (!steamRoot) return [];

  return games.map((game) => {
    const art = { header: null, hero: null, capsule: null };
    for (const kind of ['header', 'hero', 'capsule']) {
      const filePath = game.artPaths && game.artPaths[kind];
      if (!filePath) continue;
      const key = `steam/${game.appId}/${kind}`;
      artPaths.set(key, filePath);
      art[kind] = `gamedraw://art/${key}`;
    }
    const { artPaths: _artPaths, ...rest } = game;
    return { ...rest, art };
  });
}

function steamApiKey() {
  return String(appState.settings.steamApiKey || '').trim();
}

function steamOwnedCacheKey(steamId, apiKey) {
  const secret = apiKey ? crypto.createHash('sha256').update(apiKey).digest('hex') : 'none';
  return `${steamId || 'none'}:${secret}`;
}

function refreshSteamCache() {
  const steam = readSteamStatus();
  let steamGames = [];
  let libraryPaths = [];
  let installedGames = [];
  if (steam.installed && steam.root) {
    const scan = scanSteamLibrary(steam.root);
    libraryPaths = scan.libraryPaths;
    installedGames = scan.games;
    const apiKey = steamApiKey();
    const cacheKey = steam.account && apiKey
      ? steamOwnedCacheKey(steam.account.steamId, apiKey)
      : null;
    const cached = cacheKey ? steamOwnedCache.get(cacheKey) : null;
    let games = installedGames;
    let source = 'installed';
    let fetchedAt = null;
    let error = cached && cached.error ? cached.error : null;

    if (steam.account && cacheKey && cached && Array.isArray(cached.apiGames)) {
      games = buildSteamGamesFromApi(cached.apiGames, {
        steamRoot: steam.root,
        installedGames,
      });
      source = 'api';
      fetchedAt = cached.fetchedAt || null;
    } else if (steam.account) {
      try {
        const local = readLocalSteamGames(steam.root, {
          steamId: steam.account.steamId,
          installedGames,
        });
        if (local.length > 0) {
          games = local;
          source = 'local-cache';
        }
      } catch (caught) {
        console.warn(`[steam-owned] 本机拥有列表读取失败: ${caught.message}`);
        if (!error) error = '本机 Steam 拥有列表读取失败';
      }
    }

    if (!steam.account) {
      source = 'installed';
      error = null;
    }
    steamGames = registerArt(steam.root, games);
    steamOwnedMeta = {
      source,
      accountSteamId: steam.account ? steam.account.steamId : null,
      fetchedAt,
      error,
      count: steamGames.length,
    };
  } else {
    artPaths = new Map();
    steamOwnedMeta = {
      source: 'installed',
      accountSteamId: null,
      fetchedAt: null,
      error: null,
      count: 0,
    };
  }
  steamCache = { steam, steamGames, installedGames, libraryPaths };
  return steamCache;
}

async function fetchSteamOwnedGames(apiKey, steamId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const url =
      'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/' +
      `?key=${encodeURIComponent(apiKey)}&steamid=${encodeURIComponent(steamId)}` +
      '&include_appinfo=1&include_played_free_games=1&format=json';
    const response = await fetchEpicUrl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Steam API Key 无效，或该账号没有公开游戏详情');
      }
      throw new Error(`Steam 接口返回 HTTP ${response.status}`);
    }
    const payload = await response.json();
    const data = payload && payload.response;
    if (!data || !Array.isArray(data.games)) {
      throw new Error('无法读取 Steam 拥有列表：请确认 API Key 有效且账号游戏详情已公开');
    }
    return data.games;
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('获取 Steam 拥有列表超时');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForSteamExit(timeoutMs = 30000) {
  const started = Date.now();
  while (isSteamRunning()) {
    if (Date.now() - started > timeoutMs) throw new Error('Steam 没有关闭，请手动退出 Steam 后重试');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

function startSteamClient() {
  return new Promise((resolve, reject) => {
    const steamExe = path.join(steamCache.steam.root || '', 'steam.exe');
    if (!steamCache.steam.root || !fs.existsSync(steamExe)) {
      reject(new Error('未找到 steam.exe'));
      return;
    }
    let child;
    try {
      child = spawn(steamExe, [], { detached: true, stdio: 'ignore', windowsHide: false });
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    child.once('spawn', () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve();
    });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

let steamSwitchInFlight = false;

async function switchSteamAccount(accountName) {
  if (steamSwitchInFlight) throw new Error('Steam 账号正在切换，请稍候');
  const targetName = String(accountName || '').trim();
  if (!targetName) throw new Error('Steam 账号名称无效');
  refreshSteamCache();
  if (!steamCache.steam.installed || !steamCache.steam.root) {
    throw new Error('未检测到 Steam，无法切换账号');
  }
  const target = (steamCache.steam.accounts || []).find(
    (account) => account.accountName.toLowerCase() === targetName.toLowerCase(),
  );
  if (!target) throw new Error('Steam 中没有这个已记住的账号');
  if (steamCache.steam.account && steamCache.steam.account.steamId === target.steamId) {
    return { alreadyCurrent: true };
  }
  if (getSteamRunningAppId()) {
    throw new Error('Steam 正在运行游戏，请先退出游戏再切换账号');
  }

  const loginUsersFile = path.join(steamCache.steam.root, 'config', 'loginusers.vdf');
  let previousLoginUsers = null;
  let previousAutoLoginUser = steamCache.steam.autoLoginUser || null;
  let wroteLoginUsers = false;
  let wroteRegistry = false;
  let closed = false;

  try {
    previousLoginUsers = fs.readFileSync(loginUsersFile, 'utf8');
    steamSwitchInFlight = true;

    if (isSteamRunning()) {
      const steamExe = path.join(steamCache.steam.root, 'steam.exe');
      try {
        spawn(steamExe, ['-shutdown'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } catch {
        // Fall through to the process check below.
      }
      closed = true;
      await waitForSteamExit();
    }

    const nextLoginUsers = setLoginUsersAccount(previousLoginUsers, target.accountName);
    const temporary = `${loginUsersFile}.playpick-${process.pid}.tmp`;
    fs.writeFileSync(temporary, nextLoginUsers, 'utf8');
    fs.renameSync(temporary, loginUsersFile);
    wroteLoginUsers = true;
    setSteamAutoLoginUser(target.accountName);
    wroteRegistry = true;

    await startSteamClient();
    await new Promise((resolve) => setTimeout(resolve, 900));
    refreshSteamCache();
    await refreshSteamOwned({ force: true });
    return { manifest: target };
  } catch (error) {
    try {
      if (wroteLoginUsers && previousLoginUsers !== null) {
        fs.writeFileSync(loginUsersFile, previousLoginUsers, 'utf8');
      }
      if (wroteRegistry) {
        if (previousAutoLoginUser) {
          execFileSync(
            'reg',
            [
              'add',
              'HKCU\\Software\\Valve\\Steam',
              '/v',
              'AutoLoginUser',
              '/t',
              'REG_SZ',
              '/d',
              previousAutoLoginUser,
              '/f',
            ],
            { windowsHide: true, stdio: 'ignore' },
          );
        } else {
          execFileSync(
            'reg',
            ['delete', 'HKCU\\Software\\Valve\\Steam', '/v', 'AutoLoginUser', '/f'],
            { windowsHide: true, stdio: 'ignore' },
          );
        }
      }
      if (closed) {
        try {
          await startSteamClient();
        } catch {
          // The original switch error is more useful than a failed recovery.
        }
      }
    } catch {
      // Preserve the main switch error.
    }
    throw error;
  } finally {
    steamSwitchInFlight = false;
  }
}

async function refreshSteamOwned({ force = false } = {}) {
  const steam = readSteamStatus();
  const apiKey = steamApiKey();
  if (!steam.installed || !steam.account || !apiKey) {
    refreshSteamCache();
    return;
  }
  const steamId = steam.account.steamId;
  const cacheKey = steamOwnedCacheKey(steamId, apiKey);
  const cached = steamOwnedCache.get(cacheKey);
  if (!force && cached && Array.isArray(cached.apiGames)) {
    refreshSteamCache();
    return;
  }
  if (steamOwnershipInFlight && steamOwnershipInFlight.key === cacheKey) {
    await steamOwnershipInFlight.promise;
    refreshSteamCache();
    return;
  }

  const promise = (async () => {
    try {
      const apiGames = await fetchSteamOwnedGames(apiKey, steamId);
      steamOwnedCache.set(cacheKey, {
        apiGames,
        fetchedAt: new Date().toISOString(),
        error: null,
      });
    } catch (error) {
      const previous = steamOwnedCache.get(cacheKey);
      steamOwnedCache.set(cacheKey, {
        apiGames: previous && previous.apiGames ? previous.apiGames : null,
        fetchedAt: previous && previous.fetchedAt ? previous.fetchedAt : null,
        error: errorMessage(error),
      });
    }
  })();
  steamOwnershipInFlight = { key: cacheKey, promise };
  try {
    await promise;
  } finally {
    if (steamOwnershipInFlight && steamOwnershipInFlight.promise === promise) {
      steamOwnershipInFlight = null;
    }
  }
  refreshSteamCache();
}

/**
 * Lightweight status refresh used by polling and window-focus events.
 * If Steam appeared/disappeared or moved, the game library is rescanned too.
 */
function refreshSteamOnly() {
  const nextSteam = readSteamStatus();
  const accountChanged =
    (nextSteam.account && nextSteam.account.steamId) !==
    (steamCache.steam.account && steamCache.steam.account.steamId);
  if (nextSteam.root !== steamCache.steam.root || accountChanged) {
    return refreshSteamCache();
  }
  steamCache = { ...steamCache, steam: nextSteam };
  return steamCache;
}

function commit(nextState) {
  store.save(nextState);
  appState = nextState;
}

function sendSessionEvent(payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('session:ended', payload);
}

function stopSessionMonitor() {
  if (!activeSessionMonitor) return;
  if (activeSessionMonitor.intervalId) clearInterval(activeSessionMonitor.intervalId);
  if (activeSessionMonitor.timeoutId) clearTimeout(activeSessionMonitor.timeoutId);
  if (activeSessionMonitor.child && activeSessionMonitor.onExit) {
    activeSessionMonitor.child.removeListener('exit', activeSessionMonitor.onExit);
  }
  activeSessionMonitor = null;
}

function finishActiveSession({ notify = false, reason = 'manual' } = {}) {
  if (!activeSession) return null;
  const session = activeSession;
  const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(session.startedAt)) / 1000));
  activeSession = null;
  stopSessionMonitor();
  commit(addPlaytime(appState, session.gameId, elapsed));
  const ended = {
    sessionId: session.id,
    gameId: session.gameId,
    gameName: session.gameName,
    durationSeconds: elapsed,
    reason,
  };
  if (notify) {
    sendSessionEvent({ ...ended, state: getViewModel() });
  }
  return ended;
}

function startSessionMonitor(sessionId, game, launchInfo) {
  stopSessionMonitor();

  if (game.source === 'steam') {
    const appId = String(game.appId || '');
    let sawGameRunning = false;
    const intervalId = setInterval(() => {
      if (!activeSession || activeSession.id !== sessionId) {
        clearInterval(intervalId);
        if (activeSessionMonitor && activeSessionMonitor.sessionId === sessionId) {
          activeSessionMonitor = null;
        }
        return;
      }
      const next = nextSteamMonitorState(sawGameRunning, getSteamRunningAppId(), appId);
      sawGameRunning = next.sawGameRunning;
      if (next.ended) finishActiveSession({ notify: true, reason: 'steam-exit' });
    }, 2500);
    activeSessionMonitor = { sessionId, kind: 'steam', intervalId };
    return;
  }

  if (launchInfo && launchInfo.processName) {
    let sawRunning = false;
    const intervalId = setInterval(() => {
      if (!activeSession || activeSession.id !== sessionId) {
        clearInterval(intervalId);
        if (activeSessionMonitor && activeSessionMonitor.sessionId === sessionId) {
          activeSessionMonitor = null;
        }
        return;
      }
      const running = isProcessRunningByName(launchInfo.processName);
      if (running) sawRunning = true;
      else if (sawRunning) {
        clearInterval(intervalId);
        finishActiveSession({ notify: true, reason: 'process-exit' });
      }
    }, 2500);
    activeSessionMonitor = { sessionId, kind: 'process-name', intervalId };
    return;
  }

  if (!launchInfo || !launchInfo.autoEnd || !launchInfo.child) {
    activeSessionMonitor = { sessionId, kind: 'manual' };
    return;
  }

  const child = launchInfo.child;
  const monitor = { sessionId, kind: 'process', child, onExit: null, timeoutId: null };
  activeSessionMonitor = monitor;

  const scheduleFinalize = () => {
    if (!activeSessionMonitor || activeSessionMonitor !== monitor) return;
    const elapsed = activeSession ? Date.now() - Date.parse(activeSession.startedAt) : 1500;
    monitor.timeoutId = setTimeout(() => {
      if (activeSession && activeSession.id === sessionId) {
        finishActiveSession({ notify: true, reason: 'process-exit' });
      }
    }, Math.max(0, 1500 - elapsed));
  };

  monitor.onExit = scheduleFinalize;
  if (child.exitCode !== null) scheduleFinalize();
  else child.once('exit', scheduleFinalize);
}

async function fetchEpicUrl(url, init) {
  try {
    const response = await net.fetch(url, init);
    if (response && response.ok) return response;
    try {
      return await fetch(url, init);
    } catch {
      return response;
    }
  } catch {
    return fetch(url, init);
  }
}

function refreshEpicInfo() {
  const next = readEpicStatus();
  if (next.account) {
    const saved = findSavedAccountForCurrent(readSavedEpicAccounts(DATA_DIR), next.account);
    if (saved && saved.accountId) {
      next.account = { ...next.account, accountId: saved.accountId, savedAccountKey: saved.key };
    }
  }
  epicInfo = next;
  return epicInfo;
}

function refreshEpicGames() {
  refreshEpicInfo();
  epicInstalledGames = readEpicInstalledGames();
  let next = { games: [], fetchedAt: null, source: 'none', accountKey: null };
  if (epicInfo.installed) {
    const saved = readSavedEpicAccounts(DATA_DIR);
    const currentSaved = findSavedAccountForCurrent(saved, epicInfo.account);
    if (currentSaved && currentSaved.hasLibrary) {
      const snapshot = getEpicSnapshotGames({
        dataDir: DATA_DIR,
        key: currentSaved.key,
        installedGames: epicInstalledGames,
      });
      next = {
        games: snapshot.games || [],
        fetchedAt: snapshot.fetchedAt || currentSaved.cacheFetchedAt || null,
        source: 'saved-session',
        accountKey: currentSaved.key,
      };
    } else {
      const live = readEpicLibraryGames({
        accountRoot: epicInfo.accountRoot,
        accountId: epicInfo.account ? epicInfo.account.accountId : null,
        installedGames: epicInstalledGames,
      });
      next = {
        games: live.games || [],
        fetchedAt: live.fetchedAt || null,
        source: 'live-cache',
        accountKey: epicInfo.account ? epicAccountKey(epicInfo.account, epicInfo.accountRoot) : null,
      };
    }
  }
  epicGames = next.games;
  epicGamesMeta = {
    accountKey: next.accountKey,
    source: next.source,
    fetchedAt: next.fetchedAt,
    updatedAt: Date.now(),
  };
  return epicGames;
}

let epicAccountSaveInFlight = null;

async function ensureCurrentEpicAccountSaved({ force = false } = {}) {
  refreshEpicInfo();
  if (!epicInfo.installed || !epicInfo.account || !epicInfo.accountRoot) return null;
  const authFile = path.join(epicInfo.accountRoot, 'auth', 'auth.json');
  if (!fs.existsSync(authFile)) return null;
  if (epicAccountSaveInFlight) await epicAccountSaveInFlight;

  const work = (async () => {
    const saved = readSavedEpicAccounts(DATA_DIR);
    const currentSaved = findSavedAccountForCurrent(saved, epicInfo.account);
    if (
      currentSaved &&
      !force &&
      (currentSaved.hasCredential || currentSaved.hasSealedSession) &&
      currentSaved.hasLibrary
    ) {
      return currentSaved;
    }
    const account = currentSaved && currentSaved.accountId
      ? { ...epicInfo.account, accountId: currentSaved.accountId }
      : epicInfo.account;
    const manifest = await saveEpicAccountSnapshot({
      dataDir: DATA_DIR,
      accountRoot: epicInfo.accountRoot,
      account,
      key: currentSaved ? currentSaved.key : null,
    });
    refreshEpicGames();
    return manifest;
  })();
  epicAccountSaveInFlight = work;
  try {
    return await work;
  } finally {
    if (epicAccountSaveInFlight === work) epicAccountSaveInFlight = null;
  }
}

function closeEpicLauncher() {
  try {
    execFileSync('taskkill', ['/IM', 'EpicGamesLauncher.exe', '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 10000,
    });
  } catch {
    // The launcher may already be closed.
  }
}

async function waitForEpicExit(timeoutMs = 15000) {
  const started = Date.now();
  while (isEpicRunning()) {
    if (Date.now() - started > timeoutMs) throw new Error('Epic 启动器没有关闭，请手动退出后重试');
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
}

function startEpicLauncher(launcherPath) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(launcherPath, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    child.once('spawn', () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve();
    });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

let epicSwitchInFlight = false;

async function switchEpicAccount(key) {
  if (epicSwitchInFlight) throw new Error('Epic 账号正在切换，请稍候');
  refreshEpicInfo();
  if (!epicInfo.installed || !epicInfo.launcherPath) {
    throw new Error('未检测到 Epic Games Launcher');
  }
  const target = getSavedEpicAccount(DATA_DIR, key);
  if (!target) throw new Error('找不到这个已保存的 Epic 账号');

  epicSwitchInFlight = true;
  let previousKey = null;
  let closed = false;
  let applied = false;
  try {
    const currentSaved = await ensureCurrentEpicAccountSaved({ force: true });
    previousKey = currentSaved ? currentSaved.key : null;
    if (previousKey && previousKey === target.key) {
      return { alreadyCurrent: true };
    }

    // Saving the outgoing session is mandatory before replacing the launcher
    // credential. Without a credential entry or a sealed auth token there is
    // no safe way to come back.
    if (!previousKey) {
      throw new Error('无法保存当前 Epic 登录会话，已取消切换');
    }
    if (!currentSaved.hasCredential && !currentSaved.hasSealedSession) {
      throw new Error('无法保存当前 Epic 登录凭据，已取消切换');
    }
    if (!target.hasCredential && !target.hasSealedSession) {
      throw new Error('目标 Epic 账号缺少可用的登录会话，请先在 Epic 中登录并保存');
    }

    if (isEpicRunning()) {
      closeEpicLauncher();
      closed = true;
      await waitForEpicExit();
    }
    await applyEpicAccountSnapshot({
      dataDir: DATA_DIR,
      accountRoot: epicInfo.accountRoot,
      key: target.key,
    });
    applied = true;
    await startEpicLauncher(epicInfo.launcherPath);
    await new Promise((resolve) => setTimeout(resolve, 800));
    refreshEpicInfo();
    refreshEpicGames();
    return { manifest: target };
  } catch (error) {
    if (closed) {
      try {
        if (previousKey) {
          await applyEpicAccountSnapshot({
            dataDir: DATA_DIR,
            accountRoot: epicInfo.accountRoot,
            key: previousKey,
          });
        } else if (applied) {
          await deleteCredential(EPIC_CREDENTIAL_TARGET);
        }
        if (epicInfo.launcherPath) await startEpicLauncher(epicInfo.launcherPath);
      } catch {
        // Preserve the original error; the user can still open Epic manually.
      }
    }
    throw error;
  } finally {
    epicSwitchInFlight = false;
  }
}

function registerHandler(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      const payload = await handler(event, ...args);
      return { ok: true, ...(payload || {}) };
    } catch (error) {
      console.error(`[ipc:${channel}]`, error);
      return { ok: false, error: errorMessage(error) };
    }
  });
}

function statePayload(extra = {}) {
  return { state: getViewModel(), ...extra };
}

function validateBlockType(type) {
  if (type !== 'temp' && type !== 'perm') throw new Error('屏蔽类型必须是临时或永久');
}

async function extractFileIcon(filePath) {
  try {
    const image = await app.getFileIcon(filePath, { size: 'large' });
    if (!image.isEmpty()) return image.toDataURL();
  } catch (error) {
    console.warn(`[custom] 无法读取文件图标: ${error.message}`);
  }
  return null;
}

function wallpaperDirectory() {
  return path.join(DATA_DIR, 'wallpapers');
}

function cleanupWallpaperFiles(keepFile = '') {
  const directory = wallpaperDirectory();
  try {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name === keepFile) continue;
      try {
        fs.rmSync(path.join(directory, entry.name), { force: true });
      } catch {
        // A stale wallpaper must not prevent changing the active one.
      }
    }
  } catch (error) {
    console.warn(`[wallpaper] 清理旧壁纸失败: ${error.message}`);
  }
}

function registerIpc() {
  registerHandler('state:get', async () => {
    refreshSteamOnly();
    ensureBuiltinTools();
    refreshEpicInfo();
    refreshEpicGames();
    return statePayload();
  });

  registerHandler('library:refresh', async () => {
    refreshSteamCache();
    ensureBuiltinTools();
    await refreshSteamOwned({ force: true });
    try {
      await ensureCurrentEpicAccountSaved({ force: true });
    } catch (error) {
      console.warn(`[epic-account] 同步当前账号失败: ${error.message}`);
    }
    refreshEpicInfo();
    refreshEpicGames();
    return statePayload();
  });

  registerHandler('steam:refresh', async () => {
    refreshSteamOnly();
    ensureBuiltinTools();
    await refreshSteamOwned({ force: false });
    return statePayload();
  });

  registerHandler('steam:open', async () => {
    if (!steamCache.steam.installed) throw new Error('未检测到 Steam，无法打开');
    await shell.openExternal('steam://open/main');
    return statePayload();
  });

  registerHandler('steam:switch-account', async (_event, accountName) => {
    if (activeSession) throw new Error('正在计时一款游戏，请先结束本次计时再切换账号');
    const result = await switchSteamAccount(accountName);
    return statePayload({ alreadyCurrent: Boolean(result && result.alreadyCurrent) });
  });

  registerHandler('draw:pick', async () => {
    const blockedIds = new Set(Object.keys(appState.blocks));
    const eligible = getAllGames().filter(
      (game) =>
        game.available &&
        !blockedIds.has(game.id) &&
        Boolean(game.isTool) === Boolean(appState.settings.includeTools),
    );
    const picked = chooseEligibleGame(eligible, (max) => crypto.randomInt(max));
    commit(applyDraw(appState, picked.id));
    return statePayload({ drawnId: picked.id });
  });

  registerHandler('game:block', async (_event, gameId, type) => {
    validateBlockType(type);
    const game = findGame(gameId);
    if (!game) throw new Error('未找到要屏蔽的游戏');
    commit(blockGame(appState, game, type));
    return statePayload();
  });

  registerHandler('game:set-software', async (_event, gameId, software) => {
    const game = findGame(gameId);
    if (!game) throw new Error('未找到要分类的游戏');
    if (typeof software !== 'boolean') throw new Error('软件分类参数无效');
    if (game.isTool && !game.manualSoftware) {
      throw new Error('这个条目已经被平台识别为软件');
    }
    commit(setGameSoftware(appState, game.id, software));
    return statePayload({ manualSoftware: software });
  });

  registerHandler('game:restore', async (_event, gameId) => {
    if (typeof gameId !== 'string') throw new Error('游戏编号无效');
    commit(restoreGame(appState, gameId));
    return statePayload();
  });

  registerHandler('game:restore-all', async (_event, type) => {
    if (type !== 'temp' && type !== 'perm' && type !== 'all') {
      throw new Error('还原类型无效');
    }
    commit(restoreAll(appState, type));
    return statePayload();
  });

  registerHandler('round:new', async () => {
    commit(startNewRound(appState));
    return statePayload();
  });

  registerHandler('session:start', async (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('启动参数无效');
    const game = findGame(payload.gameId);
    if (!game) throw new Error('未找到要启动的游戏');
    if (!game.available) {
      if (game.source === 'steam') throw new Error('该 Steam 游戏当前未安装，或安装目录缺失');
      if (game.source === 'epic') throw new Error('该 Epic 游戏当前未安装，或安装目录缺失');
      throw new Error('该游戏的源文件不存在，可能已被移动或删除');
    }

    const enabledIds = new Set(
      (Array.isArray(payload.enabledToolIds) ? payload.enabledToolIds : []).filter(
        (id) => typeof id === 'string',
      ),
    );
    const startedAt = Date.now();
    let launchInfo = null;

    if (game.source === 'steam') {
      if (!steamCache.steam.installed) throw new Error('未检测到 Steam，无法启动该游戏');
      await launchSteamGame(game, { shell });
    } else if (game.source === 'epic') {
      refreshEpicInfo();
      if (!epicInfo.installed) throw new Error('未检测到 Epic Games Launcher，无法启动该游戏');
      launchInfo = await launchEpicGame(game, { shell });
    } else {
      launchInfo = await launchCustomGame(game, { spawn, shell });
    }

    // The new game has started successfully. Close any previous timing session.
    const endedPrevious = activeSession ? finishActiveSession({ notify: false, reason: 'new-session' }) : null;

    const toolSnapshots = appState.tools.map((tool) => toolSnapshot(tool, enabledIds.has(tool.id)));

    let startedToolCount = 0;
    for (const snapshot of toolSnapshots) {
      if (!snapshot.enabled) continue;
      try {
        await launchToolEntry(snapshot);
        snapshot.status = 'started';
        startedToolCount += 1;
      } catch (error) {
        snapshot.status = 'failed';
        snapshot.error = errorMessage(error);
      }
    }

    activeSession = {
      id: crypto.randomUUID(),
      gameId: game.id,
      gameName: game.name,
      gameSource: game.source,
      startedAt: new Date(startedAt).toISOString(),
      game: snapshotGame(game),
      tools: toolSnapshots,
      tracking: game.source === 'steam' ? 'steam' : launchInfo && launchInfo.autoEnd && (launchInfo.child || launchInfo.processName) ? 'process' : 'manual',
    };

    startSessionMonitor(activeSession.id, game, launchInfo);

    return statePayload({
      sessionId: activeSession.id,
      startedToolCount,
      endedPrevious,
    });
  });

  registerHandler('session:end', async () => {
    const ended = finishActiveSession({ notify: false, reason: 'manual' });
    return statePayload({ endedSession: ended });
  });

  registerHandler('tool:save', async (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('工具信息不完整');
    const requestedId = String(payload.toolId || '').replace(/^tool:/, '');
    const existing = requestedId ? appState.tools.find((tool) => tool.id === requestedId) : null;
    if (requestedId && !existing) throw new Error('找不到要编辑的游戏工具');
    if (existing && existing.builtin) {
      throw new Error('内置工具由系统自动识别和管理，不能手动编辑');
    }
    const now = new Date().toISOString();

    if (existing && existing.source === 'steam') {
      let name = typeof payload.name === 'string' ? payload.name.trim() : '';
      if (!name) name = existing.name;
      if (name.length > 80) name = name.slice(0, 80);
      commit(upsertTool(appState, { ...existing, name, updatedAt: now }));
      return statePayload({ toolId: existing.id });
    }

    if (!existing && payload.source === 'steam') {
      throw new Error('Steam 游戏工具请从游戏库卡片添加');
    }

    const normalized = normalizeCustomInput(payload);
    const icon = await extractFileIcon(normalized.path);
    const entry = {
      id: existing ? existing.id : crypto.randomUUID(),
      name: normalized.name,
      source: 'file',
      path: normalized.path,
      args: normalized.args,
      workingDir: normalized.workingDir,
      icon: icon || (existing && existing.icon) || null,
      enabled: existing ? existing.enabled : true,
      addedAt: existing ? existing.addedAt : now,
      updatedAt: now,
    };

    commit(upsertTool(appState, entry));
    return statePayload({ toolId: entry.id });
  });

  registerHandler('tool:add-from-game', async (_event, gameId) => {
    const game = findGame(gameId);
    if (!game) throw new Error('未找到这个游戏');
    if (game.source === 'epic') throw new Error('Epic 游戏暂不支持转换为游戏工具');
    if (!game.available) {
      if (game.source === 'steam') {
        throw new Error('该 Steam 游戏当前未安装，无法添加到游戏工具');
      }
      throw new Error('该游戏的源文件不存在，无法添加到游戏工具');
    }

    const existing = appState.tools.find((tool) => {
      if (game.source === 'steam') {
        return tool.source === 'steam' && String(tool.appId) === String(game.appId);
      }
      if (tool.source === 'steam' || !tool.path) return false;
      return path.resolve(tool.path).toLowerCase() === path.resolve(game.path).toLowerCase();
    });
    if (existing) return statePayload({ toolId: existing.id, existing: true });

    const now = new Date().toISOString();
    const isSteam = game.source === 'steam';
    const entry = isSteam
      ? {
          id: crypto.randomUUID(),
          name: game.name,
          source: 'steam',
          appId: String(game.appId),
          path: null,
          args: '',
          workingDir: '',
          icon: null,
          enabled: true,
          addedAt: now,
          updatedAt: now,
        }
      : {
          id: crypto.randomUUID(),
          name: game.name,
          source: 'file',
          path: game.path,
          args: game.args || '',
          workingDir: game.workingDir || '',
          icon: game.icon || null,
          enabled: true,
          addedAt: now,
          updatedAt: now,
        };

    commit(upsertTool(appState, entry));
    return statePayload({ toolId: entry.id, existing: false });
  });

  registerHandler('tool:remove', async (_event, toolIdValue) => {
    const toolId = String(toolIdValue || '').replace(/^tool:/, '');
    if (!toolId) throw new Error('游戏工具编号无效');
    const targetTool = appState.tools.find((tool) => tool.id === toolId);
    if (!targetTool) {
      throw new Error('找不到要移除的游戏工具');
    }
    if (targetTool.builtin) {
      throw new Error('内置工具不能移除；如需停用，请在启动台中取消勾选');
    }
    commit(removeTool(appState, toolId));
    return statePayload();
  });

  registerHandler('tool:set-enabled', async (_event, toolIdValue, enabled) => {
    const toolId = String(toolIdValue || '');
    if (typeof enabled !== 'boolean') throw new Error('工具开关状态无效');
    commit(setToolEnabled(appState, toolId, enabled));
    return statePayload();
  });

  registerHandler('tool:launch', async (_event, toolIdValue) => {
    const toolId = String(toolIdValue || '');
    const tool = appState.tools.find((item) => item.id === toolId);
    if (!tool) throw new Error('找不到要启动的游戏工具');
    await launchToolEntry(tool);
    return statePayload();
  });

  registerHandler('tool:reveal', async (_event, toolIdValue) => {
    const toolId = String(toolIdValue || '');
    const tool = appState.tools.find((item) => item.id === toolId);
    if (!tool) throw new Error('找不到这个游戏工具');
    if (tool.source === 'steam') {
      const game = findSteamGameByAppId(tool.appId);
      if (!game || !game.installDir || !fs.existsSync(game.installDir)) {
        throw new Error('Steam 游戏安装目录不存在');
      }
      const errorText = await shell.openPath(game.installDir);
      if (errorText) throw new Error(errorText);
      return {};
    }
    if (!pathExists(tool.path)) throw new Error('工具源文件不存在');
    shell.showItemInFolder(tool.path);
    return {};
  });

  registerHandler('game:install', async (_event, gameId) => {
    const game = findGame(gameId);
    if (!game) throw new Error('未找到这个游戏');
    if (game.available) throw new Error('这个游戏已经安装');
    if (game.source === 'steam') {
      if (!steamCache.steam.installed) throw new Error('未检测到 Steam，无法调用官方安装');
      await shell.openExternal(`steam://install/${encodeURIComponent(game.appId)}`);
    } else if (game.source === 'epic') {
      refreshEpicInfo();
      if (!epicInfo.installed) throw new Error('未检测到 Epic Games Launcher，无法调用官方安装');
      await shell.openExternal(epicProtocolUrl(game.epicAppName, 'install'));
    } else {
      throw new Error('自定义游戏没有官方安装入口');
    }
    return statePayload();
  });

  registerHandler('steam:open-account', async (_event, target) => {
    if (target === 'browser-account') {
      await shell.openExternal('https://store.steampowered.com/account/');
      return {};
    }
    if (target === 'browser-download' || target === 'steam-download') {
      await shell.openExternal('https://store.steampowered.com/about/');
      return {};
    }
    if (target === 'browser-apikey') {
      await shell.openExternal('https://steamcommunity.com/dev/apikey');
      return {};
    }
    const account = steamCache.steam.account;
    if (!account || !account.steamId) throw new Error('未检测到已登录的 Steam 账号');
    if (target === 'browser-profile') {
      await shell.openExternal(`https://steamcommunity.com/profiles/${encodeURIComponent(account.steamId)}/`);
    } else if (target === 'steam-profile') {
      if (!steamCache.steam.installed) throw new Error('未检测到 Steam，无法在客户端打开资料');
      await shell.openExternal(`steam://url/SteamIDPage/${encodeURIComponent(account.steamId)}`);
    } else {
      throw new Error('不支持的 Steam 账户跳转方式');
    }
    return {};
  });

  registerHandler('steam:open-game-store', async (_event, gameId, target) => {
    const game = findGame(gameId);
    if (!game) throw new Error('未找到这个游戏');
    if (game.source !== 'steam' || !game.appId) throw new Error('只有 Steam 游戏有商店详情页');
    if (target === 'browser') {
      await shell.openExternal(`https://store.steampowered.com/app/${encodeURIComponent(game.appId)}/`);
    } else if (target === 'steam') {
      if (!steamCache.steam.installed) throw new Error('未检测到 Steam，无法在客户端打开商店页');
      await shell.openExternal(`steam://url/StoreAppPage/${encodeURIComponent(game.appId)}`);
    } else {
      throw new Error('不支持的详情页跳转方式');
    }
    return {};
  });

  registerHandler('epic:refresh', async () => {
    refreshEpicInfo();
    let warning = null;
    try {
      await ensureCurrentEpicAccountSaved({ force: true });
    } catch (error) {
      warning = errorMessage(error);
    }
    try {
      const cache = await fetchEpicPromotions((url, init) => fetchEpicUrl(url, init));
      commit(setEpicCache(appState, cache));
    } catch (error) {
      warning = errorMessage(error);
    }
    refreshEpicInfo();
    refreshEpicGames();
    return statePayload({ warning });
  });

  registerHandler('epic:save-account', async () => {
    const manifest = await ensureCurrentEpicAccountSaved({ force: true });
    refreshEpicInfo();
    refreshEpicGames();
    return statePayload({ manifest });
  });

  registerHandler('epic:switch-account', async (_event, key) => {
    if (activeSession) throw new Error('正在计时一款游戏，请先结束本次计时再切换账号');
    const result = await switchEpicAccount(key);
    return statePayload({ alreadyCurrent: Boolean(result && result.alreadyCurrent) });
  });

  registerHandler('epic:open-account', async (_event, target) => {
    if (target === 'browser') {
      await shell.openExternal(EPIC_ACCOUNT_URL);
      return {};
    }
    if (target === 'download') {
      await shell.openExternal('https://store.epicgames.com/zh-CN/download');
      return {};
    }
    if (target === 'launcher') {
      refreshEpicInfo();
      if (!epicInfo.installed || !epicInfo.launcherPath) {
        throw new Error('未检测到 Epic Games Launcher');
      }
      const errorText = await shell.openPath(epicInfo.launcherPath);
      if (errorText) throw new Error(errorText);
      return {};
    }
    throw new Error('不支持的 Epic 账户跳转方式');
  });

  registerHandler('epic:open-free-games-page', async () => {
    await shell.openExternal(EPIC_FREE_GAMES_PAGE);
    return {};
  });

  registerHandler('epic:open-free-game', async (_event, itemId, target) => {
    const items = [...appState.epicCache.current, ...appState.epicCache.upcoming];
    const item = items.find((entry) => entry.id === itemId);
    if (!item) throw new Error('找不到这个 Epic 免费游戏，请刷新后再试');
    if (target === 'browser') {
      const storeUrl = epicStoreUrl(item.productSlug);
      if (!storeUrl) throw new Error('这个游戏的商店详情页尚未公布');
      await shell.openExternal(storeUrl);
      return {};
    }
    if (target === 'launcher') {
      refreshEpicInfo();
      if (!epicInfo.installed) throw new Error('未检测到 Epic Games Launcher');
      const launcherUrl = epicLauncherUrl(item.productSlug);
      if (!launcherUrl) throw new Error('这个游戏的商店详情页尚未公布');
      await shell.openExternal(launcherUrl);
      return {};
    }
    throw new Error('不支持的详情页跳转方式');
  });

  registerHandler('game:reveal', async (_event, gameId) => {
    const game = findGame(gameId);
    if (!game) throw new Error('未找到该游戏');
    if (game.source === 'custom') {
      if (!pathExists(game.path)) throw new Error('源文件不存在');
      shell.showItemInFolder(game.path);
    } else {
      if (!game.installDir || !fs.existsSync(game.installDir)) {
        throw new Error('游戏安装目录不存在');
      }
      const errorText = await shell.openPath(game.installDir);
      if (errorText) throw new Error(errorText);
    }
    return {};
  });

  registerHandler('dialog:pick-game-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择游戏源文件',
      properties: ['openFile'],
      filters: [
        { name: '可启动文件', extensions: ['exe', 'bat', 'cmd', 'com', 'lnk'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return { path: result.canceled ? null : result.filePaths[0] };
  });

  registerHandler('dialog:pick-tool-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择游戏工具源文件',
      properties: ['openFile'],
      filters: [
        { name: '可启动文件', extensions: ['exe', 'bat', 'cmd', 'com', 'lnk'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return { path: result.canceled ? null : result.filePaths[0] };
  });

  registerHandler('dialog:pick-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择工作目录',
      properties: ['openDirectory'],
    });
    return { path: result.canceled ? null : result.filePaths[0] };
  });

  registerHandler('custom:save', async (_event, payload) => {
    const normalized = normalizeCustomInput(payload);
    const requestedId = String(payload.customId || '').replace(/^custom:/, '');
    const icon = await extractFileIcon(normalized.path);
    const now = new Date().toISOString();

    const existing = requestedId
      ? appState.customGames.find((entry) => entry.id === requestedId)
      : null;
    if (requestedId && !existing) throw new Error('找不到要编辑的自定义游戏');

    const entry = {
      id: existing ? existing.id : crypto.randomUUID(),
      name: normalized.name,
      path: normalized.path,
      args: normalized.args,
      workingDir: normalized.workingDir,
      icon,
      addedAt: existing ? existing.addedAt : now,
      updatedAt: now,
    };

    commit(upsertCustomGame(appState, entry));
    return statePayload({ customId: entry.id });
  });

  registerHandler('custom:remove', async (_event, customIdValue) => {
    const customId = String(customIdValue || '').replace(/^custom:/, '');
    if (!customId) throw new Error('自定义游戏编号无效');
    if (!appState.customGames.some((entry) => entry.id === customId)) {
      throw new Error('找不到要移除的自定义游戏');
    }
    commit(removeCustomGame(appState, customId));
    return statePayload();
  });

  registerHandler('settings:update', async (_event, patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('设置内容无效');
    if (typeof patch.steamApiKey === 'string') {
      const key = patch.steamApiKey.trim();
      if (key && !/^[a-f0-9]{32}$/i.test(key)) {
        throw new Error('Steam Web API Key 应为 32 位十六进制字符串');
      }
    }
    // Only the fields owned by the settings page may be changed here. Wallpaper
    // files are handled by the two dedicated IPC calls below so the renderer
    // can never point the app at an arbitrary path.
    const allowedPatch = {};
    for (const key of [
      'includeTools',
      'theme',
      'steamApiKey',
      'hardwareAcceleration',
      'memoryCleanupPrompt',
      'accentColor',
      'wallpaperOpacity',
      'wallpaperBlur',
    ]) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) allowedPatch[key] = patch[key];
    }
    const next = setSettings(appState, allowedPatch);
    commit(next);
    if (typeof allowedPatch.theme === 'string' && mainWindow && !mainWindow.isDestroyed()) {
      const chrome = windowTheme(next.settings.theme);
      mainWindow.setBackgroundColor(chrome.background);
      if (process.platform === 'win32') {
        try {
          mainWindow.setTitleBarOverlay({ color: chrome.overlay, symbolColor: chrome.symbol, height: 42 });
        } catch {
          // Older Electron may not expose dynamic title bar overlay colour.
        }
      }
    }
    if (typeof allowedPatch.steamApiKey === 'string') {
      refreshSteamCache();
      await refreshSteamOwned({ force: true });
    }
    return statePayload();
  });

  registerHandler('wallpaper:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择自定义壁纸',
      properties: ['openFile'],
      filters: [
        {
          name: '图片',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'],
        },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const sourcePath = result.filePaths[0];
    const extension = path.extname(sourcePath).toLowerCase();
    if (!WALLPAPER_EXTENSIONS.includes(extension)) {
      throw new Error('壁纸只支持 JPG、PNG、WEBP、BMP 或 GIF');
    }
    const directory = wallpaperDirectory();
    fs.mkdirSync(directory, { recursive: true });
    const fileName = `wallpaper-${Date.now()}${extension}`;
    const targetPath = path.join(directory, fileName);
    fs.copyFileSync(sourcePath, targetPath);
    try {
      commit(
        setSettings(appState, {
          wallpaperFile: fileName,
          wallpaperName: path.basename(sourcePath),
          wallpaperVersion: Date.now(),
        }),
      );
    } catch (error) {
      try {
        fs.rmSync(targetPath, { force: true });
      } catch {
        // Keep the original error from saving state.
      }
      throw error;
    }
    cleanupWallpaperFiles(fileName);
    return statePayload({ canceled: false });
  });

  registerHandler('wallpaper:clear', async () => {
    commit(
      setSettings(appState, {
        wallpaperFile: '',
        wallpaperName: '',
        wallpaperVersion: Date.now(),
      }),
    );
    cleanupWallpaperFiles('');
    return statePayload();
  });

  registerHandler('builtin:pick-path', async (_event, kind) => {
    const def = BUILTIN_TOOL_DEFS.find((item) => item.id === kind);
    if (!def) throw new Error('未知的内置工具');
    const result = await dialog.showOpenDialog(mainWindow, {
      title: `选择 ${def.title} 的安装路径`,
      properties: ['openFile'],
      filters: [
        {
          name: '可执行文件',
          extensions: ['exe', 'bat', 'cmd', 'com', 'lnk'],
        },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const selectedPath = result.filePaths[0];
    if (!pathExists(selectedPath)) throw new Error('选择的安装路径不存在');

    const detection = builtinInstallInfo(def);
    const existing = findBuiltinTool(def, appState.tools, detection);
    let icon = existing?.icon || null;
    try {
      icon = (await extractFileIcon(selectedPath)) || icon;
    } catch {
      // Keep the previous icon if Windows cannot extract one.
    }
    const now = new Date().toISOString();
    const entry = {
      id: existing?.id || `builtin-${def.id}`,
      name: existing?.name || def.name,
      source: 'file',
      path: selectedPath,
      args: '',
      workingDir: path.dirname(selectedPath),
      icon,
      enabled: existing ? existing.enabled !== false : false,
      builtin: def.id,
      addedAt: existing?.addedAt || now,
      updatedAt: now,
    };
    commit(upsertTool(appState, entry));
    return statePayload({ canceled: false, builtinId: def.id });
  });

  registerHandler('memory:clean', async () => cleanMemory());

  registerHandler('app:open-data-dir', async () => {
    const error = await shell.openPath(DATA_DIR);
    if (error) throw new Error(error);
    return {};
  });
}

function registerArtProtocol() {
  protocol.handle('gamedraw', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname === 'wallpaper') {
        const fileName = appState.settings.wallpaperFile;
        if (!fileName) return new Response('Not found', { status: 404 });
        const filePath = path.join(wallpaperDirectory(), path.basename(fileName));
        if (!fs.existsSync(filePath)) return new Response('Not found', { status: 404 });
        const data = await fs.promises.readFile(filePath);
        return new Response(data, {
          headers: {
            'Content-Type':
              MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-store',
          },
        });
      }
      if (url.hostname !== 'art') return new Response('Not found', { status: 404 });
      const key = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const filePath = artPaths.get(key);
      if (!filePath) return new Response('Not found', { status: 404 });
      const data = await fs.promises.readFile(filePath);
      return new Response(data, {
        headers: {
          'Content-Type': MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    } catch (error) {
      console.warn(`[art] 无法读取封面: ${error.message}`);
      return new Response('Not found', { status: 404 });
    }
  });
}

function createWindow() {
  const isWindows = process.platform === 'win32';
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');
  const chrome = windowTheme(appState.settings.theme);

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    backgroundColor: chrome.background,
    title: APP_TITLE,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    titleBarStyle: isWindows ? 'hidden' : 'default',
    titleBarOverlay: isWindows
      ? { color: chrome.overlay, symbolColor: chrome.symbol, height: 42 }
      : undefined,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    const builtFile = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
    if (!url.startsWith(builtFile)) event.preventDefault();
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
    if (process.env.GAMEDRAW_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerArtProtocol();
    store = new StateStore(path.join(app.getPath('userData'), 'state.json'));
    appState = store.load();
    refreshSteamCache();
    ensureBuiltinTools();
    refreshEpicInfo();
    refreshEpicGames();
    registerIpc();
    createWindow();
    if (appState.settings.steamApiKey) {
      refreshSteamOwned({ force: false }).catch((error) =>
        console.warn(`[steam-owned] 启动时拉取拥有列表失败: ${error.message}`),
      );
    }
    ensureCurrentEpicAccountSaved({ force: false }).catch((error) =>
      console.warn(`[epic-account] 启动时保存当前账号失败: ${error.message}`),
    );

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    if (!activeSession) return;
    try {
      finishActiveSession({ notify: false, reason: 'app-quit' });
    } catch (error) {
      console.error('[session] 退出时保存游戏时长失败', error);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

process.on('uncaughtException', (error) => {
  console.error('[uncaughtException]', error);
});
process.on('unhandledRejection', (error) => {
  console.error('[unhandledRejection]', error);
});
