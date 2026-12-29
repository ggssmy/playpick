export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const datePart = sameYear
    ? `${date.getMonth() + 1} 月 ${date.getDate()} 日`
    : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
  return `${datePart} ${time}`;
}

export function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return sameYear
    ? `${date.getMonth() + 1} 月 ${date.getDate()} 日`
    : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function formatPlayedAt(ms) {
  if (!ms) return '还没有游玩记录';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '还没有游玩记录';
  const now = new Date();
  const days = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (days <= 0) return '最近游玩 · 今天';
  if (days === 1) return '最近游玩 · 昨天';
  return `最近游玩 · ${formatDate(ms)}`;
}

export function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return `${String(hours).padStart(2, '0')}:${pad2(minutes)}:${pad2(rest)}`;
}

export function formatPlaytime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (seconds < 60) return seconds > 0 ? `${seconds} 秒` : '还没有记录';
  const totalMinutes = Math.floor(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `${totalHours} 小时 ${minutes} 分` : `${totalHours} 小时`;
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
}

export function steamId3(steamId) {
  try {
    const id = BigInt(steamId);
    if (id <= 76561197960265728n) return '';
    return (id - 76561197960265728n).toString();
  } catch {
    return '';
  }
}

export function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  if (diff >= 0 && diff < 60000) return '刚刚';
  if (diff >= 0 && diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff >= 0 && diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff >= 0 && diff < 172800000) return '昨天';
  return formatDate(value);
}

export function formatSize(bytes) {
  if (!bytes || !Number.isFinite(bytes)) return '';
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export function extensionOf(filePath) {
  const base = String(filePath || '').split(/[\\/]/).pop() || '';
  const index = base.lastIndexOf('.');
  return index === -1 ? '' : base.slice(index + 1).toLowerCase();
}

export function gameNameFromPath(filePath) {
  const base = String(filePath || '').split(/[\\/]/).pop() || '';
  const index = base.lastIndexOf('.');
  return (index === -1 ? base : base.slice(0, index)).trim();
}

export function fileNameFromPath(filePath) {
  return String(filePath || '').split(/[\\/]/).pop() || filePath || '';
}

export function initialsOf(name) {
  const text = String(name || '').trim();
  if (!text) return '?';
  if (/[\u3400-\u9fff]/.test(text)) return text.replace(/[\s·:：\-]/g, '').slice(0, 2);
  const words = text.split(/[\s\-_:：·]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return text.slice(0, 2).toUpperCase();
}

export function hashString(text) {
  let hash = 0;
  const value = String(text || '');
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function fallbackGradient(seed) {
  const hue = 68 + (hashString(seed) % 90);
  return {
    background: `radial-gradient(120% 120% at 20% 10%, hsl(${hue} 35% 24%), transparent 55%), radial-gradient(100% 100% at 85% 95%, hsl(${hue + 38} 45% 22%), transparent 50%), #12150f`,
  };
}

export function sourceLabel(source) {
  if (source === 'steam') return 'Steam';
  if (source === 'epic') return 'Epic';
  return '自定义';
}

export function isBlockedTypeLabel(type) {
  return type === 'temp' ? '临时屏蔽' : '永久屏蔽';
}

export function pickRandomName(names) {
  if (!Array.isArray(names) || names.length === 0) return '';
  return names[Math.floor(Math.random() * names.length)];
}

export function seededShuffle(items, seed) {
  const list = [...items];
  let state = hashString(seed) || 1;
  for (let i = list.length - 1; i > 0; i -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const j = state % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function gameArt(game, variant = 'header') {
  if (!game || !game.art) return null;
  if (variant === 'hero') return game.art.hero || game.art.header || game.art.capsule || null;
  if (variant === 'poster') return game.art.capsule || game.art.header || game.art.hero || null;
  return game.art.header || game.art.capsule || game.art.hero || null;
}

export function blockMapFromState(state) {
  const map = new Map();
  for (const block of [...state.blocks.temp, ...state.blocks.perm]) {
    map.set(block.id, block);
  }
  return map;
}

export function findBlock(state, gameId) {
  return (
    [...state.blocks.temp, ...state.blocks.perm].find((block) => block.id === gameId) || null
  );
}

export function eligibleGamesFromState(state) {
  const set = new Set(state.pool);
  return state.library.games.filter((game) => set.has(game.id));
}
