'use strict';

const fs = require('node:fs');

/**
 * Node's existsSync/statSync follows AppExecutionAlias reparse points and can
 * report EACCES for Microsoft Store aliases (for example Watt Toolkit's
 * `Steam++.exe`). lstatSync still sees the alias itself, so WindowsApps entries
 * are treated as existing files. Launchers must then use ShellExecute rather
 * than CreateProcess for these aliases.
 */
function pathExists(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false;
  try {
    if (fs.existsSync(filePath)) return true;
  } catch {
    // Fall through to the WindowsApps alias fallback.
  }
  if (!/[\\/]microsoft[\\/]windowsapps[\\/]/i.test(filePath)) return false;
  try {
    fs.lstatSync(filePath);
    return true;
  } catch {
    return false;
  }
}

module.exports = { pathExists };
