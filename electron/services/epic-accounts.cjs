'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EPIC_CREDENTIAL_TARGET, readCredential } = require('./windows-credential.cjs');
const { findEpicLibraryCacheFile, buildEpicGamesFromCache } = require('./epic-games.cjs');

function accountsRoot(dataDir) {
  return path.join(dataDir, 'epic-accounts');
}

function safeKey(account, accountRoot) {
  if (account && account.accountId) return String(account.accountId).toLowerCase();
  const identity = String((account && (account.email || account.displayName)) || '').trim().toLowerCase();
  if (identity) return `email-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 24)}`;
  return null;
}

function readManifest(directory) {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''),
    );
    if (!manifest || typeof manifest !== 'object') return null;
    return { ...manifest, directory };
  } catch {
    return null;
  }
}

function readSavedEpicAccounts(dataDir) {
  const root = accountsRoot(dataDir);
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return [];
  }
  const accounts = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const manifest = readManifest(path.join(root, entry.name));
    if (manifest && manifest.key) accounts.push(manifest);
  }
  accounts.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  return accounts;
}

function librarySnapshotDirectory(manifest) {
  return manifest && manifest.directory ? manifest.directory : null;
}

function currentAccountIdentity(account) {
  return {
    accountId: account && account.accountId ? String(account.accountId).toLowerCase() : null,
    email: account && account.email ? String(account.email).trim().toLowerCase() : null,
    displayName: account && account.displayName ? String(account.displayName).trim().toLowerCase() : null,
  };
}

function isSameAccount(manifest, account) {
  const current = currentAccountIdentity(account);
  if (!manifest || !current) return false;
  if (manifest.accountId && current.accountId && String(manifest.accountId).toLowerCase() === current.accountId) {
    return true;
  }
  if (manifest.email && current.email && String(manifest.email).toLowerCase() === current.email) return true;
  return false;
}

function findSavedAccountForCurrent(accounts, account) {
  return accounts.find((manifest) => isSameAccount(manifest, account)) || null;
}

function copyIfExists(source, destination) {
  if (!source || !fs.existsSync(source)) return false;
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  return true;
}

function safeRemoveDirectory(directory) {
  if (fs.existsSync(directory)) fs.rmSync(directory, { recursive: true, force: true });
}

async function saveEpicAccountSnapshot({ dataDir, accountRoot, account, key: explicitKey = null }) {
  if (!accountRoot || !fs.existsSync(accountRoot)) {
    throw new Error('没有找到 Epic 启动器数据目录');
  }
  const authDirectory = path.join(accountRoot, 'auth');
  if (!fs.existsSync(path.join(authDirectory, 'auth.json'))) {
    throw new Error('当前 Epic 登录数据格式暂不支持保存账号会话');
  }
  const key = explicitKey ? String(explicitKey).toLowerCase() : safeKey(account, accountRoot);
  if (!key) throw new Error('无法识别当前 Epic 账号');
  const root = accountsRoot(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const temporary = path.join(root, `.tmp-${key}-${process.pid}-${Date.now()}`);
  safeRemoveDirectory(temporary);
  fs.mkdirSync(temporary, { recursive: true });

  try {
    fs.cpSync(authDirectory, path.join(temporary, 'auth'), { recursive: true });
    let hasSealedSession = false;
    try {
      const auth = JSON.parse(
        fs.readFileSync(path.join(temporary, 'auth', 'auth.json'), 'utf8').replace(/^\uFEFF/, ''),
      );
      hasSealedSession = Boolean(auth && auth.prod && auth.prod.encrypted_tokens && auth.prod.encrypted_tokens.data);
    } catch {
      // auth.json may live in an older launcher layout without sealed tokens.
    }
    const libraryFile = findEpicLibraryCacheFile(accountRoot, account && account.accountId);
    if (libraryFile) {
      copyIfExists(libraryFile, path.join(temporary, 'library-cache.json'));
    }
    copyIfExists(
      path.join(accountRoot, 'cache', 'prod', 'catalog-cache.json'),
      path.join(temporary, 'catalog-cache.json'),
    );

    let hasCredential = false;
    let credentialError = null;
    try {
      const credential = await readCredential(EPIC_CREDENTIAL_TARGET);
      if (credential) {
        hasCredential = true;
        fs.writeFileSync(
          path.join(temporary, 'credential.json'),
          JSON.stringify({
            target: credential.target,
            userName: credential.userName,
            persist: credential.persist,
            blobBase64: credential.blob.toString('base64'),
          }),
          'utf8',
        );
      }
    } catch (error) {
      // Saving auth.json/library is still useful if the Windows Credential
      // Manager entry is unavailable; switching will report the missing piece.
      credentialError = String(error && error.message ? error.message : error);
      console.warn(`[epic-account] 无法读取 Windows 凭据: ${credentialError}`);
    }

    const manifest = {
      key,
      accountId: account && account.accountId ? String(account.accountId) : null,
      displayName: account && account.displayName ? String(account.displayName) : null,
      email: account && account.email ? String(account.email) : null,
      thread: 'eglv2',
      savedAt: new Date().toISOString(),
      hasCredential,
      hasSealedSession,
      credentialError,
      hasLibrary: Boolean(libraryFile),
      libraryCount: 0,
      cacheFetchedAt: null,
    };

    if (libraryFile) {
      try {
        const catalogFile = path.join(temporary, 'catalog-cache.json');
        const built = buildEpicGamesFromCache(path.join(temporary, 'library-cache.json'), { catalogFile });
        manifest.libraryCount = built.games.length;
        manifest.cacheFetchedAt = built.fetchedAt;
      } catch {
        // Keep the saved session even if the cached library cannot be parsed.
      }
    }

    fs.writeFileSync(path.join(temporary, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    const destination = path.join(root, key);
    const backup = path.join(root, `.old-${key}-${process.pid}-${Date.now()}`);
    if (fs.existsSync(destination)) fs.renameSync(destination, backup);
    try {
      fs.renameSync(temporary, destination);
      safeRemoveDirectory(backup);
    } catch (error) {
      if (fs.existsSync(backup) && !fs.existsSync(destination)) fs.renameSync(backup, destination);
      throw error;
    }
    return readManifest(destination);
  } catch (error) {
    safeRemoveDirectory(temporary);
    throw error;
  }
}

function accountListForUi({ dataDir, account, accountRoot }) {
  const saved = readSavedEpicAccounts(dataDir);
  const current = account || null;
  const currentSaved = findSavedAccountForCurrent(saved, current);
  const rows = saved.map((manifest) => ({
    key: manifest.key,
    accountId: manifest.accountId,
    displayName: manifest.displayName || 'Epic 账号',
    email: manifest.email || '',
    savedAt: manifest.savedAt,
    hasCredential: Boolean(manifest.hasCredential),
    hasSealedSession: Boolean(manifest.hasSealedSession),
    hasLibrary: Boolean(manifest.hasLibrary),
    libraryCount: Number(manifest.libraryCount) || 0,
    current: Boolean(currentSaved && currentSaved.key === manifest.key),
  }));
  if (current && !currentSaved) {
    const key = safeKey(current, accountRoot);
    rows.unshift({
      key,
      accountId: current.accountId || null,
      displayName: current.displayName || '当前 Epic 账号',
      email: current.email || '',
      savedAt: null,
      hasCredential: false,
      hasSealedSession: false,
      hasLibrary: false,
      libraryCount: 0,
      current: true,
      unsaved: true,
    });
  }
  return rows;
}

function getSavedEpicAccount(dataDir, key) {
  const normalized = String(key || '').toLowerCase();
  if (!normalized) return null;
  return readManifest(path.join(accountsRoot(dataDir), normalized));
}

async function applyEpicAccountSnapshot({ dataDir, accountRoot, key }) {
  const manifest = getSavedEpicAccount(dataDir, key);
  if (!manifest) throw new Error('找不到这个已保存的 Epic 账号');
  if (!fs.existsSync(path.join(manifest.directory, 'auth', 'auth.json'))) {
    throw new Error('这个 Epic 账号的登录会话不完整，请重新登录后保存');
  }
  const authDirectory = path.join(accountRoot, 'auth');
  const staged = path.join(accountRoot, `.auth-next-${process.pid}-${Date.now()}`);
  safeRemoveDirectory(staged);
  fs.cpSync(path.join(manifest.directory, 'auth'), staged, { recursive: true });
  safeRemoveDirectory(authDirectory);
  fs.renameSync(staged, authDirectory);

  const credentialFile = path.join(manifest.directory, 'credential.json');
  if (fs.existsSync(credentialFile)) {
    const credential = JSON.parse(fs.readFileSync(credentialFile, 'utf8'));
    const { writeCredential } = require('./windows-credential.cjs');
    await writeCredential({
      target: credential.target || EPIC_CREDENTIAL_TARGET,
      userName: credential.userName || '',
      persist: Number(credential.persist) || 2,
      blob: Buffer.from(String(credential.blobBase64 || ''), 'base64'),
    });
  } else {
    const { deleteCredential } = require('./windows-credential.cjs');
    await deleteCredential(EPIC_CREDENTIAL_TARGET);
  }
  return manifest;
}

function getEpicSnapshotGames({ dataDir, key, installedGames }) {
  const manifest = getSavedEpicAccount(dataDir, key);
  if (!manifest) return { games: [], fetchedAt: null };
  const libraryFile = path.join(manifest.directory, 'library-cache.json');
  if (!fs.existsSync(libraryFile)) return { games: [], fetchedAt: null };
  const catalogFile = path.join(manifest.directory, 'catalog-cache.json');
  const built = buildEpicGamesFromCache(libraryFile, {
    catalogFile: fs.existsSync(catalogFile) ? catalogFile : undefined,
    installedGames,
  });
  return built;
}

module.exports = {
  accountsRoot,
  safeKey,
  readSavedEpicAccounts,
  currentAccountIdentity,
  isSameAccount,
  findSavedAccountForCurrent,
  saveEpicAccountSnapshot,
  accountListForUi,
  getSavedEpicAccount,
  applyEpicAccountSnapshot,
  getEpicSnapshotGames,
};
