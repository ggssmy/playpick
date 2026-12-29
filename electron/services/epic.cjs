'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const EPIC_ACCOUNT_URL = 'https://www.epicgames.com/account/personal?lang=zh-CN';
const EPIC_FREE_GAMES_PAGE = 'https://store.epicgames.com/zh-CN/free-games';
const EPIC_FREE_GAMES_ENDPOINTS = [
  'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=CN&allowCountries=CN',
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=CN&allowCountries=CN',
];
const REG_EPIC_LAUNCHER = 'HKCU\\Software\\Epic Games\\EpicGamesLauncher';
const REG_EPIC_UNINSTALL =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{D0769F44-D459-450F-B084-CAE38062C75B}';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

function queryRegistryValue(name, key) {
  if (process.platform !== 'win32') return null;
  try {
    const output = execFileSync('reg', ['query', key, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s*(.*)$`, 'i'));
      if (match) return match[1].trim();
    }
  } catch {
    // Missing registry keys simply mean the launcher/account data is absent.
  }
  return null;
}

function stripExecutableSuffix(value) {
  if (!value) return '';
  return value.trim().replace(/^"(.*)"$/, '$1').replace(/,\s*\d+$/, '').trim();
}

function findEpicLauncher() {
  const candidates = [];
  const displayIcon = stripExecutableSuffix(queryRegistryValue('DisplayIcon', REG_EPIC_UNINSTALL));
  if (displayIcon) candidates.push(displayIcon);
  const installLocation = stripExecutableSuffix(queryRegistryValue('InstallLocation', REG_EPIC_UNINSTALL));
  if (installLocation) candidates.push(path.join(installLocation, 'EpicGamesLauncher.exe'));

  if (process.env.LOCALAPPDATA) {
    candidates.push(
      path.join(process.env.LOCALAPPDATA, 'Epic Games', 'Launcher', 'EpicGamesLauncher.exe'),
      path.join(process.env.LOCALAPPDATA, 'Programs', 'Epic Games', 'Launcher', 'EpicGamesLauncher.exe'),
    );
  }
  for (const programFiles of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (!programFiles) continue;
    candidates.push(
      path.join(programFiles, 'Epic Games', 'Launcher', 'EpicGamesLauncher.exe'),
      path.join(programFiles, 'Epic Games', 'Launcher', 'Engine', 'Binaries', 'Win64', 'EpicGamesLauncher.exe'),
      path.join(programFiles, 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe'),
    );
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function findEpicAccountRoot() {
  const candidates = [];
  const appDataPath = stripExecutableSuffix(queryRegistryValue('AppDataPath', REG_EPIC_LAUNCHER));
  if (appDataPath) candidates.push(appDataPath);
  if (process.env.LOCALAPPDATA) {
    candidates.push(
      path.join(process.env.LOCALAPPDATA, 'com.epicgames.eglv2'),
      path.join(process.env.LOCALAPPDATA, 'EpicGamesLauncher'),
    );
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function isEpicRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const output = execFileSync(
      'tasklist',
      ['/FI', 'IMAGENAME eq EpicGamesLauncher.exe', '/FO', 'CSV', '/NH'],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 4000,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return /"EpicGamesLauncher\.exe"/i.test(output);
  } catch {
    return false;
  }
}

function newestAccountMarker(directory, pattern) {
  try {
    const entries = fs
      .readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && pattern.test(entry.name))
      .map((entry) => {
        try {
          return { name: entry.name, mtime: fs.statSync(path.join(directory, entry.name)).mtimeMs };
        } catch {
          return { name: entry.name, mtime: 0 };
        }
      })
      .sort((a, b) => b.mtime - a.mtime);
    return entries[0] ? entries[0].name.replace(/\.dat$/i, '') : null;
  } catch {
    return null;
  }
}

function accountIdFromLogs(directory) {
  let files;
  try {
    files = fs
      .readdirSync(directory)
      .filter((name) => /\.log$/i.test(name))
      .map((name) => {
        const fullPath = path.join(directory, name);
        try {
          return { fullPath, mtime: fs.statSync(fullPath).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return null;
  }
  for (const file of files.slice(0, 3)) {
    try {
      const text = fs.readFileSync(file.fullPath, 'utf8');
      const match = text.match(/LocalUserId=([a-f0-9]{32})/i) || text.match(/account_id[^a-f0-9]+([a-f0-9]{32})/i);
      if (match) return match[1];
    } catch {
      // Ignore unreadable logs and try the next one.
    }
  }
  return null;
}

function readEpicAccount(accountRoot) {
  const empty = {
    displayName: null,
    email: null,
    accountId: null,
    country: null,
    cachedAtMs: null,
    tokenCached: false,
    loggedIn: false,
    source: null,
    accountRoot: accountRoot || null,
  };
  if (!accountRoot) return empty;

  const result = { ...empty, accountRoot };
  const authFile = path.join(accountRoot, 'auth', 'auth.json');
  let authParsed = false;
  try {
    if (fs.existsSync(authFile)) {
      const auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
      const info = auth && auth.prod && auth.prod.account_info;
      if (info && typeof info === 'object') {
        authParsed = true;
        result.displayName = typeof info.display_name === 'string' ? info.display_name : null;
        result.email = typeof info.email === 'string' ? info.email : null;
        result.country = typeof info.country === 'string' ? info.country : null;
        result.cachedAtMs = Number.isFinite(Number(info.cached_at_ms)) ? Number(info.cached_at_ms) : null;
        result.source = 'auth.json';
      }
    }
  } catch {
    // A corrupt auth cache should not prevent free-game features from working.
  }

  const newAccountId = newestAccountMarker(path.join(accountRoot, 'settings', 'account'), /^[a-f0-9]{32}$/i);
  const oldAccountId = newestAccountMarker(path.join(accountRoot, 'Saved', 'Data'), /^[a-f0-9]{32}\.dat$/i);
  result.accountId = newAccountId || oldAccountId || null;
  if (!result.accountId) {
    result.accountId = accountIdFromLogs(path.join(accountRoot, 'logs'));
    if (!result.accountId) result.accountId = accountIdFromLogs(path.join(accountRoot, 'Saved', 'Logs'));
  }

  result.tokenCached =
    fs.existsSync(path.join(accountRoot, 'auth', 'access-token-prod.dpapi')) ||
    fs.existsSync(path.join(accountRoot, 'Saved', 'Config', 'Windows', 'GameUserSettings.ini'));
  result.loggedIn = Boolean((result.displayName || result.accountId) && result.tokenCached);

  if (!authParsed && result.accountId && !result.source) {
    result.source = result.tokenCached ? 'legacy-login' : 'account-marker';
  }
  return result;
}

function readEpicStatus() {
  const launcherPath = findEpicLauncher();
  const accountRoot = findEpicAccountRoot();
  const installed = Boolean(launcherPath);
  const account = readEpicAccount(accountRoot);
  return {
    installed,
    launcherPath,
    running: installed ? isEpicRunning() : false,
    version: queryRegistryValue('DisplayVersion', REG_EPIC_UNINSTALL),
    accountRoot,
    account: account.displayName || account.accountId || account.email ? account : null,
    loggedIn: Boolean(account.loggedIn),
  };
}

function epicFreeGamesUrl(locale = 'zh-CN') {
  return `https://store.epicgames.com/${locale}/free-games`;
}

function epicStoreUrl(slug, locale = 'zh-CN') {
  const cleanSlug = validSlug(slug);
  return cleanSlug
    ? `https://store.epicgames.com/${locale}/p/${encodeURIComponent(cleanSlug)}`
    : null;
}

function epicLauncherUrl(slug) {
  const cleanSlug = validSlug(slug);
  return cleanSlug ? `com.epicgames.launcher://store/product/${encodeURIComponent(cleanSlug)}` : null;
}

function validSlug(value) {
  if (typeof value !== 'string') return null;
  const slug = value.trim();
  if (!slug || slug === '[]' || slug === 'null' || slug === 'undefined') return null;
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) return null;
  return slug;
}

function productSlugOf(element) {
  const direct = validSlug(element.productSlug);
  if (direct) return direct;
  for (const mapping of Array.isArray(element.offerMappings) ? element.offerMappings : []) {
    const slug = validSlug(mapping && mapping.pageSlug);
    if (slug) return slug;
  }
  for (const mapping of element.catalogNs && Array.isArray(element.catalogNs.mappings) ? element.catalogNs.mappings : []) {
    const slug = validSlug(mapping && mapping.pageSlug);
    if (slug) return slug;
  }
  for (const attribute of Array.isArray(element.customAttributes) ? element.customAttributes : []) {
    if (attribute && attribute.key === 'com.epicgames.app.productSlug') {
      const slug = validSlug(attribute.value);
      if (slug) return slug;
    }
  }
  return null;
}

function pickImage(element, preferredTypes) {
  const images = Array.isArray(element.keyImages) ? element.keyImages : [];
  for (const type of preferredTypes) {
    const match = images.find((image) => image && image.type === type && typeof image.url === 'string');
    if (match) return match.url;
  }
  const fallback = images.find((image) => image && typeof image.url === 'string');
  return fallback ? fallback.url : null;
}

function promotionWindows(element) {
  const promotions = element && element.promotions;
  const windows = [];
  for (const [kind, groups] of [
    ['current', promotions && promotions.promotionalOffers],
    ['upcoming', promotions && promotions.upcomingPromotionalOffers],
  ]) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      const offers = group && Array.isArray(group.promotionalOffers) ? group.promotionalOffers : [];
      for (const offer of offers) {
        if (!offer) continue;
        const start = Date.parse(offer.startDate);
        const end = Date.parse(offer.endDate);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        const isFree = Number(offer.discountSetting && offer.discountSetting.discountPercentage) === 0;
        windows.push({ kind, start, end, isFree });
      }
    }
  }
  return windows;
}

function isGameElement(element) {
  const categories = Array.isArray(element.categories) ? element.categories : [];
  if (categories.length === 0) return true;
  return categories.some((category) => category && category.path === 'games');
}

function buildFreeGame(element, window, flag) {
  const slug = productSlugOf(element);
  const totalPrice = (element.price && element.price.totalPrice) || {};
  const fmtPrice = totalPrice.fmtPrice || {};
  const originalPrice = Number(totalPrice.originalPrice);
  return {
    id: String(element.id || slug || element.title || ''),
    title: String(element.title || 'Untitled'),
    description: typeof element.description === 'string' ? element.description : '',
    seller: element.seller && typeof element.seller.name === 'string' ? element.seller.name : '',
    productSlug: slug,
    urlSlug: typeof element.urlSlug === 'string' ? element.urlSlug : null,
    storeUrl: epicStoreUrl(slug),
    launcherUrl: epicLauncherUrl(slug),
    imageWide: pickImage(element, ['OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail', 'OfferImageTall']),
    imageTall: pickImage(element, ['OfferImageTall', 'OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail']),
    originalPrice: Number.isFinite(originalPrice) && originalPrice > 0 ? originalPrice : 0,
    originalPriceFormatted:
      Number.isFinite(originalPrice) && originalPrice > 0 && typeof fmtPrice.originalPrice === 'string'
        ? fmtPrice.originalPrice
        : null,
    currency: typeof totalPrice.currencyCode === 'string' ? totalPrice.currencyCode : null,
    promoStart: new Date(window.start).toISOString(),
    promoEnd: new Date(window.end).toISOString(),
    freeNow: flag === 'freeNow',
    upcoming: flag === 'upcoming',
  };
}

function normalizeEpicPromotions(payload, now = new Date()) {
  const elements =
    payload &&
    payload.data &&
    payload.data.Catalog &&
    payload.data.Catalog.searchStore &&
    payload.data.Catalog.searchStore.elements;
  if (!Array.isArray(elements)) {
    throw new Error('Epic 免费游戏接口返回了无法识别的数据');
  }

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const current = [];
  const upcoming = [];

  for (const element of elements) {
    if (!element || typeof element !== 'object' || !isGameElement(element)) continue;
    const windows = promotionWindows(element).filter((window) => window.isFree);
    const activeWindows = windows
      .filter((window) => window.start <= nowMs && nowMs < window.end)
      .sort((a, b) => a.end - b.end);
    if (activeWindows.length > 0) {
      current.push({ element, window: activeWindows[0], flag: 'freeNow' });
      continue;
    }
    const upcomingWindows = windows
      .filter((window) => window.start > nowMs)
      .sort((a, b) => a.start - b.start);
    if (upcomingWindows.length > 0) {
      upcoming.push({ element, window: upcomingWindows[0], flag: 'upcoming' });
    }
  }

  current.sort((a, b) => a.window.end - b.window.end);
  upcoming.sort((a, b) => a.window.start - b.window.start);
  return {
    current: current.map(({ element, window, flag }) => buildFreeGame(element, window, flag)),
    upcoming: upcoming.map(({ element, window, flag }) => buildFreeGame(element, window, flag)),
  };
}

async function fetchEpicPromotions(fetchImpl, options = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('缺少网络请求实现');
  const now = options.now instanceof Date ? options.now : new Date();
  const timeoutMs = options.timeoutMs || 15000;
  let lastError = null;

  for (const endpoint of EPIC_FREE_GAMES_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          'User-Agent': USER_AGENT,
        },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const normalized = normalizeEpicPromotions(payload, now);
      return { fetchedAt: now.toISOString(), current: normalized.current, upcoming: normalized.upcoming };
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
  }

  const reason = lastError && lastError.name === 'AbortError' ? '请求超时' : lastError && lastError.message;
  throw new Error(`获取 Epic 喜加一失败${reason ? `：${reason}` : ''}`);
}

module.exports = {
  EPIC_ACCOUNT_URL,
  EPIC_FREE_GAMES_PAGE,
  EPIC_FREE_GAMES_ENDPOINTS,
  findEpicLauncher,
  findEpicAccountRoot,
  isEpicRunning,
  readEpicAccount,
  readEpicStatus,
  epicFreeGamesUrl,
  epicStoreUrl,
  epicLauncherUrl,
  normalizeEpicPromotions,
  fetchEpicPromotions,
};
