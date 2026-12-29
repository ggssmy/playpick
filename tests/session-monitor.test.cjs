'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { nextSteamMonitorState } = require('../electron/services/session-monitor.cjs');

test('Steam monitor waits for its own app id and ignores a stale foreign id', () => {
  assert.deepEqual(nextSteamMonitorState(false, '1546990', '1174180'), {
    sawGameRunning: false,
    ended: false,
  });
  assert.deepEqual(nextSteamMonitorState(false, '1174180', '1174180'), {
    sawGameRunning: true,
    ended: false,
  });
});

test('Steam monitor stays running while the same app id is visible', () => {
  assert.deepEqual(nextSteamMonitorState(true, '1174180', '1174180'), {
    sawGameRunning: true,
    ended: false,
  });
});

test('Steam monitor ends only after the app id was seen and then switches away', () => {
  assert.deepEqual(nextSteamMonitorState(true, '0', '1174180'), {
    sawGameRunning: true,
    ended: true,
  });
  assert.deepEqual(nextSteamMonitorState(true, null, '1174180'), {
    sawGameRunning: true,
    ended: true,
  });
  assert.deepEqual(nextSteamMonitorState(true, '730', '1174180'), {
    sawGameRunning: true,
    ended: true,
  });
});

test('Steam monitor handles a game that exits before the first poll', () => {
  assert.deepEqual(nextSteamMonitorState(false, null, '1174180'), {
    sawGameRunning: false,
    ended: false,
  });
});
