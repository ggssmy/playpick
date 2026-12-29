'use strict';

const STATE_VERSION = 5;
const BLOCK_TYPES = new Set(['temp', 'perm']);
const THEMES = new Set(['classic', 'aurora', 'sky', 'midnight', 'sakura']);
const BUILTIN_TOOL_IDS = new Set(['lsfg', 'waittool']);
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function createDefaultState() {
  return {
    version: STATE_VERSION,
    round: 1,
    blocks: {},
    lastDrawId: null,
    settings: {
      includeTools: false,
      theme: 'aurora',
      steamApiKey: '',
      hardwareAcceleration: true,
      memoryCleanupPrompt: true,
      accentColor: '',
      wallpaperFile: '',
      wallpaperName: '',
      wallpaperOpacity: 0.38,
      wallpaperBlur: 6,
      wallpaperVersion: 0,
    },
    customGames: [],
    tools: [],
    softwareGameIds: [],
    playtime: {},
    epicCache: {
      fetchedAt: null,
      current: [],
      upcoming: [],
    },
  };
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeWallpaperFile(value) {
  const text = asString(value).trim();
  if (!text) return '';
  return text.replace(/[\\/]/g, '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 160);
}

/** A compact, display-ready copy of a game for the restore list. */
function snapshotGame(game) {
  const source = game.source === 'steam' ? 'steam' : game.source === 'epic' ? 'epic' : 'custom';
  return {
    id: game.id,
    source,
    name: game.name,
    appId: game.appId || null,
    path: game.path || null,
    installDir: game.installDir || null,
    isTool: Boolean(game.isTool),
    icon: game.icon || null,
    available: game.available !== false,
    art: game.art
      ? {
          header: game.art.header || null,
          hero: game.art.hero || null,
          capsule: game.art.capsule || null,
        }
      : null,
    lastPlayedAt: game.lastPlayedAt || null,
  };
}

function normalizeCustomEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = asString(entry.id).replace(/^custom:/, '');
  const filePath = asString(entry.path);
  const name = asString(entry.name).trim();
  if (!id || !filePath || !name) return null;
  return {
    id,
    name,
    path: filePath,
    args: asString(entry.args),
    workingDir: asString(entry.workingDir),
    icon: typeof entry.icon === 'string' && entry.icon.startsWith('data:image/') ? entry.icon : null,
    addedAt: asString(entry.addedAt) || new Date().toISOString(),
    updatedAt: asString(entry.updatedAt) || asString(entry.addedAt) || new Date().toISOString(),
  };
}

function normalizeToolEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const rawId = asString(entry.id).replace(/^(?:tool|custom):/, '');
  const name = asString(entry.name).trim();
  if (!rawId || !name) return null;

  if (entry.source === 'steam') {
    const appId = asString(entry.appId).trim();
    if (!appId) return null;
    const addedAt = asString(entry.addedAt) || new Date().toISOString();
    return {
      id: rawId,
      name,
      source: 'steam',
      appId,
      path: null,
      args: '',
      workingDir: '',
      icon: null,
      enabled: entry.enabled !== false,
      builtin: BUILTIN_TOOL_IDS.has(entry.builtin) ? entry.builtin : null,
      addedAt,
      updatedAt: asString(entry.updatedAt) || addedAt,
    };
  }

  const base = normalizeCustomEntry({ ...entry, id: rawId });
  if (!base) return null;
  return {
    ...base,
    source: 'file',
    enabled: entry.enabled !== false,
    builtin: BUILTIN_TOOL_IDS.has(entry.builtin) ? entry.builtin : null,
  };
}

function normalizePlaytime(input) {
  const result = {};
  if (!input || typeof input !== 'object') return result;
  for (const [gameId, rawSeconds] of Object.entries(input)) {
    const seconds = Number(rawSeconds);
    if (gameId && Number.isFinite(seconds) && seconds > 0) {
      result[gameId] = Math.floor(seconds);
    }
  }
  return result;
}

function normalizeEpicCache(input) {
  const cache = { fetchedAt: null, current: [], upcoming: [] };
  if (!input || typeof input !== 'object') return cache;
  cache.fetchedAt = asString(input.fetchedAt) || null;
  if (Array.isArray(input.current)) {
    cache.current = input.current.filter((item) => item && typeof item === 'object');
  }
  if (Array.isArray(input.upcoming)) {
    cache.upcoming = input.upcoming.filter((item) => item && typeof item === 'object');
  }
  return cache;
}

function normalizeBlock(key, block) {
  if (!block || typeof block !== 'object') return null;
  const snapshot = block.game && typeof block.game === 'object' ? block.game : null;
  const gameId = asString(snapshot && snapshot.id) || key;
  if (!gameId) return null;

  const type = BLOCK_TYPES.has(block.type) ? block.type : 'perm';
  const source =
    snapshot && ['steam', 'epic', 'custom'].includes(snapshot.source)
      ? snapshot.source
      : gameId.startsWith('steam:')
        ? 'steam'
        : gameId.startsWith('epic:')
          ? 'epic'
          : 'custom';
  const game = snapshot
    ? {
        ...snapshotGame({
          ...snapshot,
          id: gameId,
          name: asString(snapshot.name) || '未知游戏',
          source,
        }),
      }
    : snapshotGame({
        id: gameId,
        source,
        name: '未知游戏',
        available: false,
      });

  if (!game.name || game.name === '未知游戏') {
    game.name = asString(snapshot && snapshot.name) || '未知游戏';
  }

  return {
    type,
    at: asString(block.at) || new Date(0).toISOString(),
    round: type === 'temp' && Number.isInteger(block.round) ? block.round : null,
    game,
  };
}

function normalizeState(input) {
  const base = createDefaultState();
  if (!input || typeof input !== 'object') return base;

  const next = base;
  next.round = Number.isInteger(input.round) && input.round > 0 ? input.round : 1;
  next.lastDrawId = asString(input.lastDrawId) || null;
  const inputSettings = input.settings && typeof input.settings === 'object' ? input.settings : {};
  next.settings = {
    includeTools: Boolean(inputSettings.includeTools),
    theme: THEMES.has(inputSettings.theme) ? inputSettings.theme : 'aurora',
    steamApiKey: asString(inputSettings.steamApiKey).trim(),
    hardwareAcceleration: inputSettings.hardwareAcceleration !== false,
    memoryCleanupPrompt: inputSettings.memoryCleanupPrompt !== false,
    accentColor: HEX_COLOR.test(asString(inputSettings.accentColor).trim())
      ? asString(inputSettings.accentColor).trim().toLowerCase()
      : '',
    wallpaperFile: normalizeWallpaperFile(inputSettings.wallpaperFile),
    wallpaperName: asString(inputSettings.wallpaperName).slice(0, 200),
    wallpaperOpacity: clampNumber(inputSettings.wallpaperOpacity, 0.05, 0.95, 0.38),
    wallpaperBlur: clampNumber(inputSettings.wallpaperBlur, 0, 40, 6),
    wallpaperVersion: Number.isFinite(Number(inputSettings.wallpaperVersion))
      ? Math.max(0, Math.floor(Number(inputSettings.wallpaperVersion)))
      : 0,
  };

  if (input.blocks && typeof input.blocks === 'object') {
    for (const [key, block] of Object.entries(input.blocks)) {
      const normalized = normalizeBlock(key, block);
      if (normalized) next.blocks[normalized.game.id] = normalized;
    }
  }

  if (Array.isArray(input.customGames)) {
    const seen = new Set();
    for (const rawEntry of input.customGames) {
      const entry = normalizeCustomEntry(rawEntry);
      if (entry && !seen.has(entry.id)) {
        seen.add(entry.id);
        next.customGames.push(entry);
      }
    }
  }

  if (Array.isArray(input.tools)) {
    const seen = new Set();
    for (const rawEntry of input.tools) {
      const entry = normalizeToolEntry(rawEntry);
      if (entry && !seen.has(entry.id)) {
        seen.add(entry.id);
        next.tools.push(entry);
      }
    }
  }

  if (Array.isArray(input.softwareGameIds)) {
    const seen = new Set();
    for (const rawId of input.softwareGameIds) {
      const id = asString(rawId).trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        next.softwareGameIds.push(id);
      }
    }
  }

  next.playtime = normalizePlaytime(input.playtime);
  next.epicCache = normalizeEpicCache(input.epicCache);

  return next;
}

function assertBlockType(type) {
  if (!BLOCK_TYPES.has(type)) {
    throw new Error('屏蔽类型必须是临时或永久');
  }
}

function blockGame(state, game, type, now = Date.now()) {
  assertBlockType(type);
  if (!game || !game.id || !game.name) throw new Error('找不到要屏蔽的游戏');

  const next = structuredClone(state);
  next.blocks[game.id] = {
    type,
    at: new Date(now).toISOString(),
    round: type === 'temp' ? next.round : null,
    game: snapshotGame(game),
  };
  if (next.lastDrawId === game.id) next.lastDrawId = null;
  return next;
}

function restoreGame(state, gameId) {
  const next = structuredClone(state);
  delete next.blocks[gameId];
  return next;
}

/** type: "temp" | "perm" | "all" */
function restoreAll(state, type) {
  if (type !== 'temp' && type !== 'perm' && type !== 'all') {
    throw new Error('还原类型无效');
  }
  const next = structuredClone(state);
  for (const [gameId, block] of Object.entries(next.blocks)) {
    if (type === 'all' || block.type === type) delete next.blocks[gameId];
  }
  return next;
}

function startNewRound(state) {
  const next = structuredClone(state);
  next.round += 1;
  next.lastDrawId = null;
  for (const [gameId, block] of Object.entries(next.blocks)) {
    if (block.type === 'temp') delete next.blocks[gameId];
  }
  return next;
}

function applyDraw(state, gameId) {
  const next = structuredClone(state);
  next.lastDrawId = gameId;
  return next;
}

function chooseEligibleGame(eligibleGames, randomInt = (max) => Math.floor(Math.random() * max)) {
  if (!Array.isArray(eligibleGames) || eligibleGames.length === 0) {
    throw new Error('签池里没有可抽的游戏');
  }
  const index = randomInt(eligibleGames.length);
  if (!Number.isInteger(index) || index < 0 || index >= eligibleGames.length) {
    throw new Error('随机数超出签池范围');
  }
  return eligibleGames[index];
}

function setIncludeTools(state, includeTools) {
  const next = structuredClone(state);
  next.settings.includeTools = Boolean(includeTools);
  return next;
}

function setSettings(state, patch) {
  if (!patch || typeof patch !== 'object') throw new Error('设置内容无效');
  const next = structuredClone(state);
  if (typeof patch.includeTools === 'boolean') {
    next.settings.includeTools = patch.includeTools;
  }
  if (typeof patch.theme === 'string' && THEMES.has(patch.theme)) {
    next.settings.theme = patch.theme;
  }
  if (typeof patch.steamApiKey === 'string') {
    next.settings.steamApiKey = patch.steamApiKey.trim();
  }
  if (typeof patch.hardwareAcceleration === 'boolean') {
    next.settings.hardwareAcceleration = patch.hardwareAcceleration;
  }
  if (typeof patch.memoryCleanupPrompt === 'boolean') {
    next.settings.memoryCleanupPrompt = patch.memoryCleanupPrompt;
  }
  if (typeof patch.accentColor === 'string') {
    const color = patch.accentColor.trim();
    if (!color || HEX_COLOR.test(color)) next.settings.accentColor = color.toLowerCase();
  }
  if (patch.wallpaperFile !== undefined) {
    next.settings.wallpaperFile = normalizeWallpaperFile(patch.wallpaperFile);
  }
  if (typeof patch.wallpaperName === 'string') {
    next.settings.wallpaperName = patch.wallpaperName.slice(0, 200);
  }
  if (patch.wallpaperOpacity !== undefined) {
    next.settings.wallpaperOpacity = clampNumber(
      patch.wallpaperOpacity,
      0.05,
      0.95,
      next.settings.wallpaperOpacity,
    );
  }
  if (patch.wallpaperBlur !== undefined) {
    next.settings.wallpaperBlur = clampNumber(
      patch.wallpaperBlur,
      0,
      40,
      next.settings.wallpaperBlur,
    );
  }
  if (patch.wallpaperVersion !== undefined) {
    const version = Number(patch.wallpaperVersion);
    if (Number.isFinite(version)) {
      next.settings.wallpaperVersion = Math.max(0, Math.floor(version));
    }
  }
  return next;
}

function upsertCustomGame(state, entry) {
  const next = structuredClone(state);
  const index = next.customGames.findIndex((item) => item.id === entry.id);
  if (index === -1) next.customGames.push(entry);
  else next.customGames[index] = entry;

  const gameId = `custom:${entry.id}`;
  if (next.blocks[gameId]) {
    const old = next.blocks[gameId].game;
    next.blocks[gameId].game = {
      ...old,
      source: 'custom',
      name: entry.name,
      path: entry.path,
      icon: entry.icon,
      available: true,
    };
  }
  return next;
}

function removeCustomGame(state, customId) {
  const next = structuredClone(state);
  next.customGames = next.customGames.filter((entry) => entry.id !== customId);
  const gameId = `custom:${customId}`;
  next.softwareGameIds = (next.softwareGameIds || []).filter((id) => id !== gameId);
  delete next.blocks[gameId];
  if (next.lastDrawId === gameId) next.lastDrawId = null;
  return next;
}

function setGameSoftware(state, gameId, isSoftware) {
  if (typeof gameId !== 'string' || !gameId.trim()) throw new Error('游戏编号无效');
  if (typeof isSoftware !== 'boolean') throw new Error('软件分类参数无效');
  const next = structuredClone(state);
  const id = gameId.trim();
  const ids = new Set(Array.isArray(next.softwareGameIds) ? next.softwareGameIds : []);
  if (isSoftware) ids.add(id);
  else ids.delete(id);
  next.softwareGameIds = [...ids];
  if (next.lastDrawId === id) next.lastDrawId = null;
  return next;
}

function countBlocks(state, type) {
  return Object.values(state.blocks).filter((block) => !type || block.type === type).length;
}

function upsertTool(state, entry) {
  const next = structuredClone(state);
  const index = next.tools.findIndex((item) => item.id === entry.id);
  if (index === -1) next.tools.push(entry);
  else next.tools[index] = { ...next.tools[index], ...entry };
  return next;
}

function removeTool(state, toolId) {
  const next = structuredClone(state);
  next.tools = next.tools.filter((item) => item.id !== toolId);
  return next;
}

function setToolEnabled(state, toolId, enabled) {
  const next = structuredClone(state);
  const tool = next.tools.find((item) => item.id === toolId);
  if (!tool) throw new Error('找不到这个游戏工具');
  tool.enabled = Boolean(enabled);
  return next;
}

function setToolsEnabledByIds(state, enabledIds) {
  const next = structuredClone(state);
  const enabled = new Set(Array.isArray(enabledIds) ? enabledIds : []);
  for (const tool of next.tools) {
    tool.enabled = enabled.has(tool.id);
  }
  return next;
}

function addPlaytime(state, gameId, seconds, maxSeconds = 7 * 86400) {
  const next = structuredClone(state);
  const rounded = Math.max(0, Math.min(maxSeconds, Math.round(Number(seconds) || 0)));
  if (!gameId || rounded === 0) return next;
  next.playtime[gameId] = (next.playtime[gameId] || 0) + rounded;
  return next;
}

function setEpicCache(state, cache) {
  const next = structuredClone(state);
  next.epicCache = normalizeEpicCache(cache);
  return next;
}

module.exports = {
  STATE_VERSION,
  createDefaultState,
  normalizeState,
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
  countBlocks,
  upsertTool,
  removeTool,
  setToolEnabled,
  setToolsEnabledByIds,
  addPlaytime,
  setEpicCache,
  setGameSoftware,
};
