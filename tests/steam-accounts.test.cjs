'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setLoginUsersAccount } = require('../electron/services/steam-accounts.cjs');
const { parseVdf } = require('../electron/services/vdf.cjs');

const SAMPLE = `"users"
{
\t"76561198000000001"
\t{
\t\t"AccountName"\t\t"alpha"
\t\t"PersonaName"\t\t"Alpha"
\t\t"RememberPassword"\t\t"1"
\t\t"AutoLogin"\t\t"1"
\t\t"MostRecent"\t\t"1"
\t\t"timestamp"\t\t"1700000000"
\t}
\t"76561198000000002"
\t{
\t\t"AccountName"\t\t"beta"
\t\t"PersonaName"\t\t"Beta"
\t\t"RememberPassword"\t\t"1"
\t\t"AutoLogin"\t\t"1"
\t\t"MostRecent"\t\t"0"
\t}
}
`;

test('loginusers selection switches MostRecent and AutoLogin without losing fields', () => {
  const next = setLoginUsersAccount(SAMPLE, 'beta');
  const parsed = parseVdf(next);
  assert.equal(parsed.users['76561198000000001'].MostRecent, '0');
  assert.equal(parsed.users['76561198000000001'].AutoLogin, '0');
  assert.equal(parsed.users['76561198000000002'].MostRecent, '1');
  assert.equal(parsed.users['76561198000000002'].AutoLogin, '1');
  assert.equal(parsed.users['76561198000000002'].RememberPassword, '1');
  assert.equal(parsed.users['76561198000000001'].PersonaName, 'Alpha');
  assert.equal(parsed.users['76561198000000001'].timestamp, '1700000000');
  assert.match(next, /\r?\n/);
});

test('loginusers selection rejects unknown or empty targets', () => {
  assert.throws(() => setLoginUsersAccount(SAMPLE, 'nobody'), /没有这个已记住的账号/);
  assert.throws(() => setLoginUsersAccount(SAMPLE, ''), /账号名称无效/);
  assert.throws(() => setLoginUsersAccount('', 'alpha'), /登录配置为空/);
});

test('loginusers selection handles a BOM and selects the account by case-insensitive name', () => {
  const next = setLoginUsersAccount(`\uFEFF${SAMPLE}`, 'BETA');
  assert.equal(next.startsWith('\uFEFF'), true);
  const parsed = parseVdf(next.replace(/^\uFEFF/, ''));
  assert.equal(parsed.users['76561198000000002'].MostRecent, '1');
});
