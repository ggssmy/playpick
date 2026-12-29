'use strict';

const path = require('node:path');

function normalizeFilePath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return '';
  try {
    return path.resolve(filePath.trim()).toLowerCase();
  } catch {
    return filePath.trim().toLowerCase();
  }
}

/**
 * Builds the source keys represented by the game-tools list. A game that is
 * already represented as a tool is intentionally hidden from the game library
 * and draw pool so the same entry does not appear in both places.
 */
function buildToolGameIndex(tools) {
  const steamAppIds = new Set();
  const filePaths = new Set();
  for (const tool of Array.isArray(tools) ? tools : []) {
    if (!tool || typeof tool !== 'object') continue;
    if (tool.source === 'steam') {
      if (tool.appId) steamAppIds.add(String(tool.appId));
    } else if (tool.path) {
      const key = normalizeFilePath(tool.path);
      if (key) filePaths.add(key);
    }
  }
  return { steamAppIds, filePaths };
}

function isGameHiddenAsTool(game, index) {
  if (!game || !index) return false;
  if (game.source === 'steam') {
    return index.steamAppIds.has(String(game.appId || ''));
  }
  if (game.source === 'custom') {
    const key = normalizeFilePath(game.path);
    return Boolean(key) && index.filePaths.has(key);
  }
  return false;
}

module.exports = { buildToolGameIndex, isGameHiddenAsTool };
