'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildToolGameIndex, isGameHiddenAsTool } = require('../electron/services/tool-links.cjs');

test('games represented by Steam or file game tools are hidden from the game library', () => {
  const index = buildToolGameIndex([
    { id: 'steam-tool', source: 'steam', appId: '730' },
    { id: 'file-tool', source: 'file', path: 'C:\\Games\\One.exe' },
    { id: 'legacy-tool', path: 'C:\\Tools\\two.cmd' },
  ]);

  assert.equal(isGameHiddenAsTool({ source: 'steam', appId: '730' }, index), true);
  assert.equal(isGameHiddenAsTool({ source: 'steam', appId: '570' }, index), false);
  assert.equal(isGameHiddenAsTool({ source: 'custom', path: 'c:\\games\\ONE.exe' }, index), true);
  assert.equal(isGameHiddenAsTool({ source: 'custom', path: 'C:\\Tools\\two.cmd' }, index), true);
  assert.equal(isGameHiddenAsTool({ source: 'custom', path: 'C:\\Games\\Other.exe' }, index), false);
});

test('an empty or malformed game-tools list hides nothing', () => {
  const index = buildToolGameIndex(null);
  assert.equal(isGameHiddenAsTool({ source: 'steam', appId: '730' }, index), false);
  assert.equal(isGameHiddenAsTool({ source: 'custom', path: 'C:\\Games\\One.exe' }, index), false);
  assert.equal(isGameHiddenAsTool({ source: 'custom', path: '' }, buildToolGameIndex([{ path: '' }])), false);
  assert.equal(isGameHiddenAsTool({}, index), false);
});
