'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createDefaultState, normalizeState } = require('./game-state.cjs');

class StateStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return createDefaultState();
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return normalizeState(JSON.parse(raw));
    } catch (error) {
      console.error(`[store] 无法读取状态文件，已重新开始: ${error.message}`);
      try {
        if (fs.existsSync(this.filePath)) {
          const backup = `${this.filePath}.corrupt-${Date.now()}`;
          fs.renameSync(this.filePath, backup);
          console.error(`[store] 损坏的状态文件已备份到 ${backup}`);
        }
      } catch {
        // A failed backup must not stop the application from starting.
      }
      return createDefaultState();
    }
  }

  save(state) {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const temp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(temp, this.filePath);
  }
}

module.exports = { StateStore };
