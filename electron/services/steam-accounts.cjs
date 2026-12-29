'use strict';

const { parseVdf } = require('./vdf.cjs');

function singleQuotedValue(line) {
  const match = line.trim().match(/^"((?:\\.|[^"\\])*)"$/);
  return match ? match[1] : null;
}

/**
 * Updates the remembered-account flags in loginusers.vdf while preserving the
 * rest of the file. Steam reads the chosen auto-login account from these flags
 * and from the HKCU AutoLoginUser registry value, so both must be changed after
 * the client has fully exited.
 */
function setLoginUsersAccount(rawText, targetAccountName) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Steam 登录配置为空');
  }
  const target = String(targetAccountName || '').trim();
  if (!target) throw new Error('Steam 账号名称无效');

  const bom = rawText.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = bom ? rawText.slice(1) : rawText;
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const parsed = parseVdf(body);
  const users = parsed && parsed.users;
  if (!users || typeof users !== 'object') {
    throw new Error('Steam 登录配置格式无法识别');
  }

  const targetEntry = Object.entries(users).find(
    ([, value]) =>
      value &&
      typeof value === 'object' &&
      String(value.AccountName || '').toLowerCase() === target.toLowerCase(),
  );
  if (!targetEntry) throw new Error('Steam 中没有这个已记住的账号');

  const lines = body.split(/\r?\n/);
  const blocks = [];
  let depth = 0;
  let inUsers = false;
  let pendingKey = null;
  let current = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (trimmed === '{') {
      depth += 1;
      if (depth === 1) inUsers = Boolean(pendingKey && pendingKey.toLowerCase() === 'users');
      else if (depth === 2 && inUsers) {
        current = { steamId: pendingKey, start: index, end: null };
      }
      pendingKey = null;
      continue;
    }
    if (trimmed === '}') {
      if (depth === 2 && current) {
        current.end = index;
        blocks.push(current);
        current = null;
      }
      depth -= 1;
      if (depth <= 0) {
        depth = 0;
        inUsers = false;
      }
      pendingKey = null;
      continue;
    }
    if (depth <= 1) {
      const single = singleQuotedValue(trimmed);
      if (single !== null) pendingKey = single;
    } else if (depth >= 2) {
      pendingKey = null;
    }
  }

  const targetSteamId = targetEntry[0];
  const flagPattern = /^\s*"(?:MostRecent|AutoLogin)"\s/i;
  let changed = false;

  for (const block of [...blocks].sort((a, b) => b.start - a.start)) {
    if (block.end === null) continue;
    const user = users[block.steamId];
    if (!user || typeof user !== 'object') continue;
    const accountName = String(user.AccountName || '');
    if (!accountName) continue;
    const isTarget = block.steamId === targetSteamId;
    const interior = lines.slice(block.start + 1, block.end).filter((line) => !flagPattern.test(line));
    const indentationLine = lines.slice(block.start + 1, block.end).find((line) => line.trim());
    const indentMatch = indentationLine && indentationLine.match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1] : '\t\t\t';
    interior.push(`${indent}"MostRecent"\t\t"${isTarget ? '1' : '0'}"`);
    interior.push(`${indent}"AutoLogin"\t\t"${isTarget ? '1' : '0'}"`);
    lines.splice(block.start + 1, block.end - block.start - 1, ...interior);
    changed = true;
  }

  if (!changed) throw new Error('Steam 登录配置中没有可切换的账号');
  return `${bom}${lines.join(eol)}`;
}

module.exports = { setLoginUsersAccount };
