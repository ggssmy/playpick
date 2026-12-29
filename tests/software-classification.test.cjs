'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { applySoftwareClassification } = require('../electron/services/software-classification.cjs');

test('manual classification marks games as software without touching platform tools', () => {
  const normal = { id: 'steam:1', name: 'Game', isTool: false };
  const automaticSoftware = { id: 'steam:2', name: 'Tool', isTool: true };
  const other = { id: 'steam:3', name: 'Other', isTool: false };

  const result = applySoftwareClassification(
    [normal, automaticSoftware, other],
    ['steam:1', 'steam:2'],
  );

  assert.equal(result.length, 3);
  assert.equal(result[0].isTool, true);
  assert.equal(result[0].manualSoftware, true);
  assert.equal(normal.isTool, false, 'the original game must not be mutated');
  assert.equal(result[1].isTool, true);
  assert.equal(result[1].manualSoftware, undefined);
  assert.equal(result[2].isTool, false);
  assert.equal(result[2], other);
});
