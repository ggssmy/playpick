'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ALLOWED_EXTENSIONS = new Set(['.exe', '.bat', '.cmd', '.com', '.lnk']);

function stripWrappingQuotes(value) {
  const trimmed = String(value || '').trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Splits a Windows-style argument string without invoking a shell.
 * Double quotes group whitespace; \" is a literal quote and backslashes
 * follow the usual Windows command-line escaping rules.
 */
function splitCommandLine(input) {
  if (input === null || input === undefined) return [];
  const text = String(input);
  const args = [];
  let current = '';
  let inQuotes = false;
  let hasToken = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (ch === '\\') {
      let slashes = 1;
      while (text[i + 1] === '\\') {
        slashes += 1;
        i += 1;
      }
      hasToken = true;
      if (text[i + 1] === '"') {
        current += '\\'.repeat(Math.floor(slashes / 2));
        if (slashes % 2 === 1) {
          current += '"';
        } else {
          inQuotes = !inQuotes;
        }
        i += 1;
      } else {
        current += '\\'.repeat(slashes);
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = !inQuotes;
      hasToken = true;
      continue;
    }

    if (!inQuotes && (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n')) {
      if (hasToken) {
        args.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (inQuotes) throw new Error('启动参数中的双引号没有闭合');
  if (hasToken) args.push(current);
  return args;
}

function normalizeCustomInput(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('自定义游戏信息不完整');

  const rawPath = stripWrappingQuotes(payload.path);
  if (!rawPath) throw new Error('请选择游戏源文件');
  const sourcePath = path.resolve(rawPath);

  let stat;
  try {
    stat = fs.statSync(sourcePath);
  } catch {
    throw new Error('源文件不存在，请检查路径');
  }
  if (!stat.isFile()) throw new Error('请选择游戏的可执行文件，而不是文件夹');

  const extension = path.extname(sourcePath).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error('仅支持 .exe、.bat、.cmd、.com 或 .lnk 源文件');
  }

  const args = typeof payload.args === 'string' ? payload.args.trim() : '';
  if (args.length > 2000) throw new Error('启动参数过长');
  splitCommandLine(args);

  const rawWorkingDir = stripWrappingQuotes(payload.workingDir);
  let workingDir = '';
  if (rawWorkingDir) {
    workingDir = path.resolve(rawWorkingDir);
    let dirStat;
    try {
      dirStat = fs.statSync(workingDir);
    } catch {
      throw new Error('工作目录不存在，请重新选择');
    }
    if (!dirStat.isDirectory()) throw new Error('工作目录必须是一个文件夹');
  }

  let name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) name = path.basename(sourcePath, extension);
  if (name.length > 80) name = name.slice(0, 80);

  return {
    name,
    path: sourcePath,
    args,
    workingDir,
    icon: typeof payload.icon === 'string' && payload.icon.startsWith('data:image/') ? payload.icon : null,
  };
}

module.exports = {
  ALLOWED_EXTENSIONS,
  stripWrappingQuotes,
  splitCommandLine,
  normalizeCustomInput,
};
