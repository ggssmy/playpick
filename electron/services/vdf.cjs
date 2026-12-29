'use strict';

/**
 * Small, dependency-free reader for Valve's text KeyValues format (VDF/ACF).
 * It intentionally only reads; PlayPick never edits Steam's own files.
 *
 * Supported syntax: quoted and unquoted tokens, nested blocks, line/block comments,
 * and the usual backslash escapes used in Steam paths.
 */
function parseVdf(input) {
  if (typeof input !== 'string') {
    throw new TypeError('parseVdf expects a string');
  }

  const text = input.replace(/^\uFEFF/, '');
  const len = text.length;
  let pos = 0;

  function skipTrivia() {
    while (pos < len) {
      const ch = text[pos];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        pos += 1;
        continue;
      }
      if (ch === '/' && text[pos + 1] === '/') {
        pos += 2;
        while (pos < len && text[pos] !== '\n' && text[pos] !== '\r') pos += 1;
        continue;
      }
      if (ch === '/' && text[pos + 1] === '*') {
        const end = text.indexOf('*/', pos + 2);
        if (end === -1) throw new Error('VDF 中存在未闭合的块注释');
        pos = end + 2;
        continue;
      }
      break;
    }
  }

  function readQuoted() {
    pos += 1; // opening quote
    let value = '';
    while (pos < len) {
      const ch = text[pos];
      pos += 1;
      if (ch === '"') return value;
      if (ch !== '\\') {
        value += ch;
        continue;
      }
      if (pos >= len) {
        value += '\\';
        break;
      }
      const next = text[pos];
      pos += 1;
      if (next === 'n') value += '\n';
      else if (next === 't') value += '\t';
      else if (next === 'r') value += '\r';
      else if (next === '\\' || next === '"') value += next;
      else value += `\\${next}`;
    }
    throw new Error('VDF 中存在未闭合的引号');
  }

  function readBare() {
    const start = pos;
    while (pos < len) {
      const ch = text[pos];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '{' || ch === '}' || ch === '"') {
        break;
      }
      pos += 1;
    }
    if (pos === start) {
      throw new Error(`VDF 在第 ${pos + 1} 个字符附近出现意外内容`);
    }
    return text.slice(start, pos);
  }

  function readToken() {
    skipTrivia();
    if (pos >= len) return null;
    if (text[pos] === '"') return readQuoted();
    return readBare();
  }

  function setPair(target, key, value) {
    // Steam files occasionally repeat a key. Keeping the last value matches
    // how the client's own simple map-like structures behave.
    target[key] = value;
  }

  function readObject(expectClosingBrace) {
    const object = {};
    for (;;) {
      skipTrivia();
      if (pos >= len) {
        if (expectClosingBrace) throw new Error('VDF 块缺少右花括号');
        return object;
      }
      if (text[pos] === '}') {
        if (!expectClosingBrace) throw new Error('VDF 中出现多余的右花括号');
        pos += 1;
        return object;
      }
      if (text[pos] === '{') {
        throw new Error('VDF 缺少键名');
      }

      const key = readToken();
      if (key === null) {
        if (expectClosingBrace) throw new Error('VDF 块缺少右花括号');
        return object;
      }

      skipTrivia();
      if (pos >= len) throw new Error(`VDF 键 "${key}" 缺少值`);

      if (text[pos] === '{') {
        pos += 1;
        setPair(object, key, readObject(true));
      } else {
        const value = readToken();
        if (value === null) throw new Error(`VDF 键 "${key}" 缺少值`);
        setPair(object, key, value);
      }
    }
  }

  skipTrivia();
  if (pos < len && text[pos] === '{') {
    pos += 1;
    return readObject(true);
  }
  return readObject(false);
}

module.exports = { parseVdf };
