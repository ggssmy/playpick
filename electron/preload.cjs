'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const api = {
  getState: () => ipcRenderer.invoke('state:get'),
  refreshLibrary: () => ipcRenderer.invoke('library:refresh'),
  refreshSteam: () => ipcRenderer.invoke('steam:refresh'),
  openSteam: () => ipcRenderer.invoke('steam:open'),
  draw: () => ipcRenderer.invoke('draw:pick'),
  block: (gameId, type) => ipcRenderer.invoke('game:block', gameId, type),
  setGameSoftware: (gameId, software) =>
    ipcRenderer.invoke('game:set-software', gameId, software),
  restore: (gameId) => ipcRenderer.invoke('game:restore', gameId),
  restoreAll: (type) => ipcRenderer.invoke('game:restore-all', type),
  startNewRound: () => ipcRenderer.invoke('round:new'),
  reveal: (gameId) => ipcRenderer.invoke('game:reveal', gameId),
  installGame: (gameId) => ipcRenderer.invoke('game:install', gameId),
  pickGameFile: () => ipcRenderer.invoke('dialog:pick-game-file'),
  pickToolFile: () => ipcRenderer.invoke('dialog:pick-tool-file'),
  pickDirectory: () => ipcRenderer.invoke('dialog:pick-directory'),
  saveCustomGame: (payload) => ipcRenderer.invoke('custom:save', payload),
  removeCustomGame: (customId) => ipcRenderer.invoke('custom:remove', customId),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  pickWallpaper: () => ipcRenderer.invoke('wallpaper:pick'),
  clearWallpaper: () => ipcRenderer.invoke('wallpaper:clear'),
  cleanMemory: () => ipcRenderer.invoke('memory:clean'),
  pickBuiltinPath: (kind) => ipcRenderer.invoke('builtin:pick-path', kind),
  openDataDir: () => ipcRenderer.invoke('app:open-data-dir'),

  saveTool: (payload) => ipcRenderer.invoke('tool:save', payload),
  addGameTool: (gameId) => ipcRenderer.invoke('tool:add-from-game', gameId),
  removeTool: (toolId) => ipcRenderer.invoke('tool:remove', toolId),
  setToolEnabled: (toolId, enabled) => ipcRenderer.invoke('tool:set-enabled', toolId, enabled),
  launchTool: (toolId) => ipcRenderer.invoke('tool:launch', toolId),
  revealTool: (toolId) => ipcRenderer.invoke('tool:reveal', toolId),

  startSession: (gameId, enabledToolIds) =>
    ipcRenderer.invoke('session:start', { gameId, enabledToolIds }),
  endSession: () => ipcRenderer.invoke('session:end'),
  onSessionEnded: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('onSessionEnded requires a callback');
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('session:ended', listener);
    return () => ipcRenderer.removeListener('session:ended', listener);
  },

  refreshEpic: () => ipcRenderer.invoke('epic:refresh'),
  openEpicAccount: (target) => ipcRenderer.invoke('epic:open-account', target),
  openEpicFreeGame: (itemId, target) => ipcRenderer.invoke('epic:open-free-game', itemId, target),
  openEpicFreeGamesPage: () => ipcRenderer.invoke('epic:open-free-games-page'),
  saveEpicAccount: () => ipcRenderer.invoke('epic:save-account'),
  switchEpicAccount: (key) => ipcRenderer.invoke('epic:switch-account', key),

  openSteamAccount: (target) => ipcRenderer.invoke('steam:open-account', target),
  switchSteamAccount: (accountName) => ipcRenderer.invoke('steam:switch-account', accountName),
  openSteamGameStore: (gameId, target) =>
    ipcRenderer.invoke('steam:open-game-store', gameId, target),
};

contextBridge.exposeInMainWorld('playpick', Object.freeze(api));
