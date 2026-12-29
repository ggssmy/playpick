'use strict';

/**
 * Applies the user's manual "归为软件" marks on top of platform metadata.
 * Platform-populated tools/software keep their existing flag; a normal game
 * becomes software only while its id is in the persisted classification list.
 */
function applySoftwareClassification(games, softwareGameIds) {
  const list = Array.isArray(games) ? games : [];
  const ids = new Set(Array.isArray(softwareGameIds) ? softwareGameIds : []);
  if (ids.size === 0) return list;
  return list.map((game) => {
    if (!game || game.isTool || !ids.has(game.id)) return game;
    return { ...game, isTool: true, manualSoftware: true };
  });
}

module.exports = { applySoftwareClassification };
