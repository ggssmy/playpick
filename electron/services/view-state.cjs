'use strict';

/**
 * Turns persisted state + freshly scanned libraries into the single view model
 * consumed by the renderer. Nothing here touches Electron or the filesystem.
 */
function buildBlockList(state, allGames, type) {
  const byId = new Map(allGames.map((game) => [game.id, game]));
  return Object.entries(state.blocks)
    .filter(([, block]) => block.type === type)
    .map(([id, block]) => {
      const current = byId.get(id);
      const game = current
        ? { ...block.game, ...current }
        : { ...block.game, available: false };
      return {
        id,
        type: block.type,
        at: block.at,
        round: block.round,
        inLibrary: Boolean(current),
        available: Boolean(current && current.available),
        game,
      };
    })
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function buildViewModel(state, libraries) {
  const { steam, steamGames = [], epicGames = [], customGames = [] } = libraries;
  const allGames = [...steamGames, ...epicGames, ...customGames];
  const includeTools = Boolean(state.settings.includeTools);
  const visibleGames = allGames.filter((game) => Boolean(game.isTool) === includeTools);

  const blockedTemp = buildBlockList(state, allGames, 'temp');
  const blockedPerm = buildBlockList(state, allGames, 'perm');
  const blockedIds = new Set([...blockedTemp, ...blockedPerm].map((item) => item.id));

  const eligible = visibleGames.filter((game) => game.available && !blockedIds.has(game.id));
  const lastDrawCandidate = state.lastDrawId ? allGames.find((game) => game.id === state.lastDrawId) : null;
  const lastDraw =
    lastDrawCandidate &&
    lastDrawCandidate.available &&
    !blockedIds.has(lastDrawCandidate.id) &&
    Boolean(lastDrawCandidate.isTool) === includeTools
      ? lastDrawCandidate
      : null;

  const hiddenTools = includeTools ? 0 : allGames.filter((game) => game.isTool).length;

  return {
    steam,
    library: {
      games: visibleGames,
      hiddenToolsCount: hiddenTools,
      allGameCount: allGames.length,
      missingCount: visibleGames.filter((game) => !game.available).length,
    },
    blocks: {
      temp: blockedTemp,
      perm: blockedPerm,
    },
    counts: {
      eligible: eligible.length,
      eligibleSteam: eligible.filter((game) => game.source === 'steam').length,
      eligibleEpic: eligible.filter((game) => game.source === 'epic').length,
      eligibleCustom: eligible.filter((game) => game.source === 'custom').length,
      visible: visibleGames.length,
      blockedTemp: blockedTemp.length,
      blockedPerm: blockedPerm.length,
      blocked: blockedTemp.length + blockedPerm.length,
      hiddenTools,
      missing: visibleGames.filter((game) => !game.available).length,
    },
    round: state.round,
    pool: eligible.map((game) => game.id),
    lastDraw,
    settings: {
      includeTools,
      theme: state.settings.theme || 'aurora',
      steamApiKeySet: Boolean(state.settings.steamApiKey),
      hardwareAcceleration: state.settings.hardwareAcceleration !== false,
      memoryCleanupPrompt: state.settings.memoryCleanupPrompt !== false,
      accentColor: state.settings.accentColor || '',
      wallpaperUrl: state.settings.wallpaperFile
        ? `gamedraw://wallpaper?v=${encodeURIComponent(String(state.settings.wallpaperVersion || 0))}`
        : null,
      wallpaperName: state.settings.wallpaperName || '',
      wallpaperOpacity:
        typeof state.settings.wallpaperOpacity === 'number'
          ? state.settings.wallpaperOpacity
          : 0.38,
      wallpaperBlur:
        typeof state.settings.wallpaperBlur === 'number' ? state.settings.wallpaperBlur : 6,
    },
  };
}

module.exports = { buildViewModel };
