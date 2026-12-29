'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVdf } = require('../electron/services/vdf.cjs');

test('parses nested Steam-style blocks, quoted strings and escaped paths', () => {
  const source = String.raw`
    "libraryfolders"
    {
      "0"
      {
        "path" "C:\\Program Files (x86)\\Steam"
        "apps"
        {
          "730" "71821851173"
        }
      }
      "1"
      {
        "path" "D:\\SteamLibrary"
        "apps"
        {
          "440" "12345"
        }
      }
    }
  `;
  const parsed = parseVdf(source);
  assert.equal(parsed.libraryfolders['0'].path, 'C:\\Program Files (x86)\\Steam');
  assert.equal(parsed.libraryfolders['0'].apps['730'], '71821851173');
  assert.equal(parsed.libraryfolders['1'].path, 'D:\\SteamLibrary');
});

test('parses loginusers.vdf and unescapes quoted values', () => {
  const source = String.raw`
    "users"
    {
      "76561197960265729"
      {
        "AccountName" "fixture-player"
        "PersonaName" "Test \"Player\""
        "RememberPassword" "1"
        "MostRecent" "1"
        "timestamp" "1798211271"
      }
    }
  `;
  const parsed = parseVdf(source);
  const user = parsed.users['76561197960265729'];
  assert.equal(user.AccountName, 'fixture-player');
  assert.equal(user.PersonaName, 'Test "Player"');
  assert.equal(user.MostRecent, '1');
});

test('supports bare tokens, BOM, comments and unquoted values', () => {
  const source = '\uFEFF// leading comment\n"root"\n{\n  appid 730\n  /* block\n     comment */\n  "name" "Counter-Strike 2" // trailing\n}';
  const parsed = parseVdf(source);
  assert.equal(parsed.root.appid, '730');
  assert.equal(parsed.root.name, 'Counter-Strike 2');
});

test('does not treat a slash in a normal value as a comment', () => {
  const parsed = parseVdf('"root" { "path" "steam://open/main" }');
  assert.equal(parsed.root.path, 'steam://open/main');
});

test('rejects malformed documents', () => {
  assert.throws(() => parseVdf('"root" { "name" "unterminated }'), /引号/);
  assert.throws(() => parseVdf('"root" { "name" "value"'), /花括号/);
  assert.throws(() => parseVdf('"root" { "name" "value" } }'), /多余的右花括号/);
});
