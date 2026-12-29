'use strict';

/**
 * Pure state transition for Steam's RunningAppID monitor.
 *
 * The registry value can belong to another game before our launch starts, so a
 * session only auto-ends after we have seen this exact app id running and then
 * seen it switch away.
 */
function nextSteamMonitorState(sawGameRunning, runningAppId, appId) {
  if (runningAppId && appId && runningAppId === appId) {
    return { sawGameRunning: true, ended: false };
  }
  if (sawGameRunning) return { sawGameRunning: true, ended: true };
  return { sawGameRunning: false, ended: false };
}

module.exports = { nextSteamMonitorState };
