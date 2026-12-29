'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeEpicPromotions,
  fetchEpicPromotions,
  readEpicAccount,
  epicStoreUrl,
  epicLauncherUrl,
} = require('../electron/services/epic.cjs');

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'epic-free-promotions.json'), 'utf8'),
);

test('normalizes current and upcoming Epic free games with store and launcher links', () => {
  const normalized = normalizeEpicPromotions(fixture, new Date('2026-12-26T05:00:00Z'));
  assert.deepEqual(normalized.current.map((item) => item.title), ['DEATHLOOP']);
  assert.deepEqual(normalized.upcoming.map((item) => item.title), [
    'Mystery Game 11 - Holiday Sale 2026',
  ]);

  const deathloop = normalized.current[0];
  assert.equal(deathloop.productSlug, 'deathloop');
  assert.equal(deathloop.freeNow, true);
  assert.equal(deathloop.upcoming, false);
  assert.equal(deathloop.storeUrl, 'https://store.epicgames.com/zh-CN/p/deathloop');
  assert.equal(deathloop.launcherUrl, 'com.epicgames.launcher://store/product/deathloop');
  assert.match(deathloop.imageWide, /^https:\/\/cdn1\.epicgames\.com\//);
  assert.equal(deathloop.promoEnd, '2026-12-26T16:00:00.000Z');

  const mystery = normalized.upcoming[0];
  assert.equal(mystery.productSlug, null);
  assert.equal(mystery.storeUrl, null);
  assert.equal(mystery.launcherUrl, null);
  assert.equal(mystery.freeNow, false);
  assert.equal(mystery.upcoming, true);
  assert.equal(mystery.promoStart, '2026-12-26T16:00:00.000Z');
});

test('moves upcoming items to current as their promotion window opens, then expires them', () => {
  const atStart = normalizeEpicPromotions(fixture, new Date('2026-12-26T16:00:00Z'));
  assert.deepEqual(atStart.current.map((item) => item.title), [
    'Mystery Game 11 - Holiday Sale 2026',
  ]);
  assert.deepEqual(atStart.upcoming, []);

  const expired = normalizeEpicPromotions(fixture, new Date('2026-12-28T00:00:00Z'));
  assert.deepEqual(expired.current, []);
  assert.deepEqual(expired.upcoming, []);
});

test('rejects payloads that do not contain a search store', () => {
  assert.throws(() => normalizeEpicPromotions({}, new Date()), /无法识别/);
  assert.throws(() => normalizeEpicPromotions(null, new Date()), /无法识别/);
});

test('falls back to the IPv4 endpoint when the first Epic request fails', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (calls.length === 1) throw new Error('network down');
    return { ok: true, json: async () => fixture };
  };
  const result = await fetchEpicPromotions(fakeFetch, { now: new Date('2026-12-26T05:00:00Z') });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /store-site-backend-static-ipv4/);
  assert.equal(result.fetchedAt, '2026-12-26T05:00:00.000Z');
  assert.equal(result.current[0].title, 'DEATHLOOP');
});

test('reports a friendly error when every Epic endpoint fails', async () => {
  await assert.rejects(
    () => fetchEpicPromotions(async () => ({ ok: false, status: 503 }), { timeoutMs: 100 }),
    /获取 Epic 喜加一失败：HTTP 503/,
  );
});

test('builds valid Epic links and keeps the API host whitelisted by shape', () => {
  assert.equal(epicStoreUrl('deathloop'), 'https://store.epicgames.com/zh-CN/p/deathloop');
  assert.equal(
    epicLauncherUrl('deathloop'),
    'com.epicgames.launcher://store/product/deathloop',
  );
  assert.equal(epicStoreUrl('[]'), null);
  assert.equal(epicLauncherUrl(null), null);
});

test('reads the current Epic launcher auth cache and newest account marker', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-epic-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'auth'), { recursive: true });
  fs.mkdirSync(path.join(root, 'settings', 'account'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'auth', 'auth.json'),
    JSON.stringify({
      prod: {
        account_info: {
          email: 'player@example.com',
          display_name: 'TestPlayer',
          cached_at_ms: 1796137053244,
          country: 'CN',
        },
      },
    }),
  );
  fs.writeFileSync(path.join(root, 'auth', 'access-token-prod.dpapi'), 'sealed');
  fs.writeFileSync(path.join(root, 'settings', 'account', '0123456789abcdef0123456789abcdef'), '');

  const account = readEpicAccount(root);
  assert.equal(account.displayName, 'TestPlayer');
  assert.equal(account.email, 'player@example.com');
  assert.equal(account.accountId, '0123456789abcdef0123456789abcdef');
  assert.equal(account.country, 'CN');
  assert.equal(account.tokenCached, true);
  assert.equal(account.loggedIn, true);
  assert.equal(account.source, 'auth.json');
});

test('falls back to the legacy Epic account marker layout', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playpick-epic-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'Saved', 'Data'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Saved', 'Config', 'Windows'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Saved', 'Data', 'a'.repeat(32) + '.dat'), '');
  fs.writeFileSync(path.join(root, 'Saved', 'Config', 'Windows', 'GameUserSettings.ini'), '[x]');

  const account = readEpicAccount(root);
  assert.equal(account.displayName, null);
  assert.equal(account.accountId, 'a'.repeat(32));
  assert.equal(account.tokenCached, true);
  assert.equal(account.loggedIn, true);
  assert.equal(account.accountRoot, root);
  assert.equal(readEpicAccount(null).accountId, null);
});
