'use strict';

/**
 * Minimal reader for Steam's binary appcache/appinfo.vdf.
 *
 * Only `common.name` and `common.type` are extracted for each app id. The
 * format has been stable for several Steam releases; this mirrors the layout
 * used by local Steam library scanners and intentionally ignores malformed
 * records instead of failing the whole scan.
 */

const fs = require('node:fs');
const path = require('node:path');

const APPINFO_MAGIC = new Map([
  [0x07564427, false],
  [0x07564428, true],
  [0x07564429, true],
]);
const SHARD_MAGIC = 0x0756442a;

function readUInt32(buffer, offset) {
  if (offset + 4 > buffer.length) return null;
  return buffer.readUInt32LE(offset);
}

function readInt64(buffer, offset) {
  if (offset + 8 > buffer.length) return null;
  return buffer.readBigInt64LE(offset);
}

function readCString(buffer, offset) {
  if (offset >= buffer.length) return null;
  const end = buffer.indexOf(0, offset);
  if (end === -1) return null;
  return { value: buffer.toString('utf8', offset, end), next: end + 1 };
}

function readStringTable(buffer, offset) {
  if (offset < 0 || offset >= buffer.length) return null;
  let pos = offset;
  const count = readUInt32(buffer, pos);
  if (count === null || count > 1_000_000) return null;
  pos += 4;
  const table = [];
  for (let index = 0; index < count; index += 1) {
    const value = readCString(buffer, pos);
    if (!value) return null;
    table.push(value.value);
    pos = value.next;
  }
  return table;
}

function readKey(buffer, state, strings) {
  if (strings) {
    const index = readUInt32(buffer, state.pos);
    if (index === null) return null;
    state.pos += 4;
    return strings[index] ?? '';
  }
  const value = readCString(buffer, state.pos);
  if (!value) return null;
  state.pos = value.next;
  return value.value;
}

function skipKeyedValue(buffer, state, strings, valueLength) {
  if (readKey(buffer, state, strings) === null) return false;
  state.pos += valueLength;
  return state.pos <= buffer.length;
}

function walkObject(buffer, state, strings, inCommon, meta) {
  while (state.pos < buffer.length) {
    const type = buffer[state.pos];
    state.pos += 1;
    if (type === 0x08) return;
    if (type === 0x00) {
      const key = readKey(buffer, state, strings);
      if (key === null) return;
      walkObject(buffer, state, strings, key.toLowerCase() === 'common', meta);
      continue;
    }
    if (type === 0x01) {
      const key = readKey(buffer, state, strings);
      if (key === null) return;
      const value = readCString(buffer, state.pos);
      if (!value) return;
      state.pos = value.next;
      if (inCommon) {
        if (key.toLowerCase() === 'name') meta.name = value.value;
        else if (key.toLowerCase() === 'type') meta.type = value.value;
      }
      continue;
    }
    if (type === 0x02 || type === 0x03) {
      if (!skipKeyedValue(buffer, state, strings, 4)) return;
      continue;
    }
    if (type === 0x07 || type === 0x0b) {
      if (!skipKeyedValue(buffer, state, strings, 8)) return;
      continue;
    }
    return;
  }
}

function parseAppInfo(buffer) {
  const apps = new Map();
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return apps;
  const magic = readUInt32(buffer, 0);
  if (!APPINFO_MAGIC.has(magic)) return apps;

  let pos = 8;
  const hasVdfSha = APPINFO_MAGIC.get(magic);
  let strings = null;
  if (magic === 0x07564429) {
    const tableOffset = readInt64(buffer, pos);
    if (tableOffset === null) return apps;
    pos += 8;
    strings = readStringTable(buffer, Number(tableOffset));
  }

  const headerTail = 4 + 4 + 8 + 20 + 4 + (hasVdfSha ? 20 : 0);

  while (pos + 8 <= buffer.length) {
    const appId = readUInt32(buffer, pos);
    pos += 4;
    if (appId === 0) break;
    const size = readUInt32(buffer, pos);
    pos += 4;
    if (size === null) break;
    const recordStart = pos;
    const recordEnd = Math.min(buffer.length, recordStart + size);
    const kvStart = recordStart + headerTail;
    if (kvStart <= recordEnd) {
      const meta = { name: '', type: '' };
      const state = { pos: kvStart };
      walkObject(buffer.subarray(0, recordEnd), state, strings, false, meta);
      if (meta.name) apps.set(appId, meta);
    }
    pos = recordEnd;
  }

  return apps;
}

function parseAppInfoShard(buffer) {
  const apps = new Map();
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return apps;
  if (readUInt32(buffer, 0) !== SHARD_MAGIC) return apps;

  const appCount = readUInt32(buffer, 16);
  const indexSize = readUInt32(buffer, 20);
  const stringCount = readUInt32(buffer, 24);
  const stringTableSize = readUInt32(buffer, 28);
  if (
    appCount === null ||
    indexSize === null ||
    stringCount === null ||
    stringTableSize === null ||
    appCount > 1_000_000 ||
    stringCount > 1_000_000
  ) {
    return apps;
  }

  const indexStart = 44;
  const stringStart = indexStart + indexSize;
  const dataStart = stringStart + stringTableSize;
  if (dataStart > buffer.length) return apps;

  let keyPos = stringStart;
  const strings = [];
  for (let index = 0; index < stringCount; index += 1) {
    const value = readCString(buffer, keyPos);
    if (!value) return apps;
    strings.push(value.value);
    keyPos = value.next;
  }

  let pos = indexStart;
  for (let index = 0; index < appCount; index += 1) {
    if (pos + 16 > stringStart) break;
    const appId = readUInt32(buffer, pos);
    const dataOffset = readUInt32(buffer, pos + 4);
    const dataSize = readUInt32(buffer, pos + 8);
    const summarySize = readUInt32(buffer, pos + 12);
    pos += 16;
    if (appId === null || dataOffset === null || dataSize === null || summarySize === null) break;
    pos += summarySize;
    if (pos > stringStart) break;
    if (!appId || dataSize < 20) continue;

    const recordStart = dataStart + dataOffset;
    const recordEnd = Math.min(buffer.length, recordStart + dataSize);
    if (recordStart + 20 > recordEnd) continue;
    const record = buffer.subarray(recordStart + 20, recordEnd);
    const meta = { name: '', type: '' };
    walkObject(record, { pos: 0 }, strings, false, meta);
    if (meta.name) apps.set(appId, meta);
  }

  return apps;
}

function readSteamAppInfo(steamRoot) {
  const apps = new Map();
  if (!steamRoot) return apps;

  const shardDir = path.join(steamRoot, 'appcache', 'appinfo');
  try {
    const shardFiles = fs
      .readdirSync(shardDir)
      .filter((name) => /^appinfo_[0-9a-f]{2}\.vdf$/i.test(name));
    for (const name of shardFiles) {
      try {
        const shardApps = parseAppInfoShard(fs.readFileSync(path.join(shardDir, name)));
        for (const [appId, meta] of shardApps) apps.set(appId, meta);
      } catch {
        // One damaged shard should not break the other app metadata.
      }
    }
    if (apps.size > 0) return apps;
  } catch {
    // Older Steam layouts have appcache/appinfo.vdf instead.
  }

  try {
    const monolithic = parseAppInfo(fs.readFileSync(path.join(steamRoot, 'appcache', 'appinfo.vdf')));
    for (const [appId, meta] of monolithic) apps.set(appId, meta);
  } catch {
    // No app metadata cache available.
  }
  return apps;
}

module.exports = { parseAppInfo, parseAppInfoShard, readSteamAppInfo };
