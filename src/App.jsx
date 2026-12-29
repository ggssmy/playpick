import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { BlocksView } from './components/BlocksView.jsx';
import { BrandMark } from './components/BrandMark.jsx';
import { ConfirmDialog } from './components/ConfirmDialog.jsx';
import { CustomGameModal } from './components/CustomGameModal.jsx';
import { DrawHall } from './components/DrawHall.jsx';
import { EpicAccountModal } from './components/EpicAccountModal.jsx';
import { EpicView } from './components/EpicView.jsx';
import { GameDetailsModal } from './components/GameDetailsModal.jsx';
import { LaunchStage } from './components/LaunchStage.jsx';
import { LibraryView } from './components/LibraryView.jsx';
import { SettingsView } from './components/SettingsView.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { SteamAccountModal } from './components/SteamAccountModal.jsx';
import { ToastStack } from './components/Toasts.jsx';
import { ToolModal } from './components/ToolModal.jsx';
import { ToolsView } from './components/ToolsView.jsx';
import { Topbar } from './components/Topbar.jsx';
import { findBlock, formatPlaytime, formatSize, pickRandomName } from './lib/utils.js';

const SPIN_MS = 1550;
const POLL_MS = 25000;
const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
const ACCENT_VARIABLES = [
  '--accent',
  '--accent-bright',
  '--accent-ink',
  '--accent-wash',
  '--accent-wash-soft',
  '--accent-wash-strong',
  '--accent-border',
  '--accent-border-soft',
  '--accent-glow',
  '--accent-ring',
];

function messageOf(error, fallback = '操作没有成功，请稍后再试') {
  return error && typeof error.message === 'string' && error.message ? error.message : fallback;
}

function hexToRgb(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value || '').trim());
  if (!match) return null;
  const number = parseInt(match[1], 16);
  return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
}

function mixRgb(base, target, amount) {
  const mix = (channel, targetChannel) => Math.round(channel + (targetChannel - channel) * amount);
  return {
    r: mix(base.r, target.r),
    g: mix(base.g, target.g),
    b: mix(base.b, target.b),
  };
}

function rgbToHex({ r, g, b }) {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function applyAccentOverride(color, themeId) {
  const style = document.documentElement.style;
  const rgb = hexToRgb(color);
  if (!rgb) {
    for (const variable of ACCENT_VARIABLES) style.removeProperty(variable);
    return;
  }
  const lightTheme = themeId === 'sky';
  const white = { r: 255, g: 255, b: 255 };
  const black = { r: 0, g: 0, b: 0 };
  const luminance = (rgb.r * 0.299 + rgb.g * 0.587 + rgb.b * 0.114) / 255;
  const bright = mixRgb(rgb, lightTheme ? black : white, lightTheme ? 0.18 : 0.26);
  const ink = luminance > 0.56 ? '#061018' : '#ffffff';
  const rgba = (alpha) => `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  style.setProperty('--accent', rgbToHex(rgb));
  style.setProperty('--accent-bright', rgbToHex(bright));
  style.setProperty('--accent-ink', ink);
  style.setProperty('--accent-wash', rgba(lightTheme ? 0.1 : 0.14));
  style.setProperty('--accent-wash-soft', rgba(lightTheme ? 0.06 : 0.07));
  style.setProperty('--accent-wash-strong', rgba(lightTheme ? 0.16 : 0.22));
  style.setProperty('--accent-border', rgba(0.34));
  style.setProperty('--accent-border-soft', rgba(0.2));
  style.setProperty('--accent-glow', rgba(lightTheme ? 0.26 : 0.32));
  style.setProperty('--accent-ring', rgba(lightTheme ? 0.14 : 0.16));
}

export default function App() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState(null);
  const [view, setView] = useState('draw');
  const [drawPhase, setDrawPhase] = useState('idle');
  const [spinName, setSpinName] = useState('');
  const [drawSerial, setDrawSerial] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [launchGameId, setLaunchGameId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [steamRefreshing, setSteamRefreshing] = useState(false);
  const [epicRefreshing, setEpicRefreshing] = useState(false);
  const [epicWarning, setEpicWarning] = useState(null);
  const [testingToolId, setTestingToolId] = useState(null);
  const [modal, setModal] = useState(null);

  const toastSeqRef = useRef(0);
  const spinLockRef = useRef(false);
  const spinTimerRef = useRef(null);
  const spinStopRef = useRef(false);
  const loadedRef = useRef(false);
  const stateRef = useRef(null);
  const epicRefreshingRef = useRef(false);
  const epicLastAttemptRef = useRef(0);

  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const addToast = useCallback(
    (toast) => {
      const id = (toastSeqRef.current += 1);
      const duration = toast.duration ?? (toast.type === 'error' ? 6500 : 4500);
      setToasts((list) => [...list.slice(-2), { id, type: 'info', ...toast }]);
      if (duration > 0) {
        window.setTimeout(() => dismissToast(id), duration);
      }
    },
    [dismissToast],
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const theme = state?.settings?.theme;
    if (!theme) return;
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('playpick.theme', theme);
    } catch {
      // Theme is still persisted in state.json by the main process.
    }
  }, [state?.settings?.theme]);

  useEffect(() => {
    applyAccentOverride(state?.settings?.accentColor, state?.settings?.theme);
  }, [state?.settings?.accentColor, state?.settings?.theme]);

  useEffect(() => {
    if (!window.playpick?.onSessionEnded) return undefined;
    const unsubscribe = window.playpick.onSessionEnded((payload) => {
      if (!payload || !payload.state) return;
      const current = stateRef.current;
      if (
        current &&
        current.activeSession &&
        payload.sessionId &&
        current.activeSession.id !== payload.sessionId
      ) {
        // A newer session has already started; do not let an old finish event
        // overwrite the new session and its timer.
        return;
      }
      setState((previous) => {
        if (!previous) return payload.state;
        // Auto-end only changes session/playtime. Keep any newer draw, tool or
        // Epic state that may have arrived while the event was in flight.
        return {
          ...previous,
          activeSession: payload.state.activeSession,
          playtime: payload.state.playtime,
        };
      });
      addToast({
        type: 'success',
        title: '游戏已结束',
        message: `《${payload.gameName || '游戏'}》本次记录了 ${formatPlaytime(payload.durationSeconds)}。`,
        duration: 5500,
      });
    });
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [addToast]);

  /**
   * Steam polling only needs to refresh the Steam card. Merging it into the
   * current view prevents an in-flight status request from overwriting a draw,
   * block or custom-game edit that happened while the request was travelling.
   */
  function applySteamSnapshot(nextState) {
    setState((previous) => {
      if (!previous) return nextState;
      const installChanged =
        previous.steam.installed !== nextState.steam.installed ||
        previous.steam.root !== nextState.steam.root;
      const accountChanged =
        (previous.steam.account && previous.steam.account.steamId) !==
        (nextState.steam.account && nextState.steam.account.steamId);
      const previousOwned = previous.steam.ownership || {};
      const nextOwned = nextState.steam.ownership || {};
      const ownershipChanged =
        previousOwned.source !== nextOwned.source ||
        previousOwned.accountSteamId !== nextOwned.accountSteamId ||
        previousOwned.count !== nextOwned.count;
      // The owned-game list is part of the library. If Steam/API ownership
      // changed, take the fresh full view from main so counts and the draw pool
      // stay in sync. Otherwise merge only the Steam card to avoid clobbering
      // a draw or block that happened while the poll was in flight.
      if (installChanged || accountChanged || ownershipChanged) return nextState;
      return { ...previous, steam: nextState.steam };
    });
  }

  function applyEpicSnapshot(nextState) {
    if (!nextState || !nextState.epic) return;
    setState((previous) => {
      if (!previous) return nextState;
      return { ...previous, epic: nextState.epic };
    });
  }

  async function loadInitialState() {
    setLoading(true);
    setBootError(null);
    try {
      const result = await window.playpick.getState();
      if (!result.ok) throw new Error(result.error || '读取游戏库失败');
      loadedRef.current = true;
      setState(result.state);
      setDrawPhase(result.state.lastDraw ? 'revealed' : 'idle');
      // Fetch Epic information in the background. The page and nav badge update
      // as soon as the request finishes; errors are kept as an inline warning.
      void runEpicRefresh();
    } catch (error) {
      setBootError(messageOf(error, '读取游戏库失败，请点击重试'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInitialState();
    return () => {
      spinStopRef.current = true;
      window.clearTimeout(spinTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (view !== 'epic' || !loadedRef.current) return;
    if (Date.now() - epicLastAttemptRef.current > 60_000) {
      void runEpicRefresh();
    }
  }, [view]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (loadedRef.current && document.visibilityState !== 'hidden') void runEpicRefresh();
    }, 30 * 60 * 1000);
    const handleFocus = () => {
      if (loadedRef.current && Date.now() - epicLastAttemptRef.current > 120_000) {
        void runEpicRefresh();
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const silentRefresh = async () => {
      if (cancelled || !loadedRef.current || document.visibilityState === 'hidden') return;
      try {
        const result = await window.playpick.refreshSteam();
        if (!cancelled && result.ok) applySteamSnapshot(result.state);
      } catch {
        // Automatic polling is intentionally silent; manual refresh surfaces errors.
      }
    };

    const timer = window.setInterval(silentRefresh, POLL_MS);
    const handleFocus = () => silentRefresh();
    window.addEventListener('focus', handleFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  async function refreshSteamLater() {
    try {
      const result = await window.playpick.refreshSteam();
      if (result.ok) applySteamSnapshot(result.state);
    } catch {
      // Best-effort refresh after starting Steam.
    }
  }

  function scheduleSteamRefreshes(delays) {
    for (const delay of delays) {
      window.setTimeout(refreshSteamLater, delay);
    }
  }

  function scheduleEpicRefreshes(delays) {
    for (const delay of delays) {
      window.setTimeout(() => {
        void runEpicRefresh();
      }, delay);
    }
  }

  async function handleRefreshSteam() {
    if (steamRefreshing) return;
    setSteamRefreshing(true);
    try {
      const result = await window.playpick.refreshSteam();
      if (!result.ok) throw new Error(result.error || '刷新 Steam 状态失败');
      applySteamSnapshot(result.state);
    } catch (error) {
      addToast({ type: 'error', title: 'Steam 状态刷新失败', message: messageOf(error) });
    } finally {
      setSteamRefreshing(false);
    }
  }

  async function handleRefreshLibrary() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const result = await window.playpick.refreshLibrary();
      if (!result.ok) throw new Error(result.error || '刷新游戏库失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: '游戏库已刷新',
        message: `当前有 ${result.state.counts.eligible} 款可抽游戏。`,
      });
    } catch (error) {
      addToast({ type: 'error', title: '刷新游戏库失败', message: messageOf(error) });
    } finally {
      setRefreshing(false);
    }
  }

  async function handleDraw() {
    if (spinLockRef.current || !state) return;
    if (state.counts.eligible === 0) {
      addToast({ type: 'info', title: '签池是空的', message: '先还原一些屏蔽，或往游戏库里添加游戏。' });
      return;
    }

    const byId = new Map(state.library.games.map((game) => [game.id, game]));
    const names = state.pool.map((id) => byId.get(id)?.name).filter(Boolean);
    if (names.length === 0) {
      addToast({ type: 'error', title: '抽签失败', message: '签池数据不一致，请刷新游戏库后再试。' });
      return;
    }

    spinLockRef.current = true;
    spinStopRef.current = false;
    window.clearTimeout(spinTimerRef.current);
    setDrawPhase('spinning');

    const startedAt = performance.now();
    const tick = () => {
      if (spinStopRef.current) return;
      setSpinName(pickRandomName(names));
      const elapsed = performance.now() - startedAt;
      const delay = elapsed < 800 ? 65 : elapsed < 1150 ? 95 : elapsed < 1450 ? 140 : 210;
      spinTimerRef.current = window.setTimeout(tick, delay);
    };
    tick();

    let result;
    try {
      result = await window.playpick.draw();
    } catch (error) {
      result = { ok: false, error: messageOf(error, '抽签失败') };
    }

    const remaining = Math.max(0, SPIN_MS - (performance.now() - startedAt));
    if (remaining > 0) await sleep(remaining);

    spinStopRef.current = true;
    window.clearTimeout(spinTimerRef.current);
    spinTimerRef.current = null;
    spinLockRef.current = false;

    if (!result || !result.ok) {
      setDrawPhase('idle');
      addToast({ type: 'error', title: '抽签失败', message: result?.error || '请稍后再试' });
      return;
    }

    setState(result.state);
    setDrawSerial((value) => value + 1);
    setDrawPhase('revealed');
  }

  async function runEpicRefresh({ manual = false } = {}) {
    if (epicRefreshingRef.current) return null;
    epicRefreshingRef.current = true;
    epicLastAttemptRef.current = Date.now();
    setEpicRefreshing(true);
    try {
      const result = await window.playpick.refreshEpic();
      if (!result.ok) throw new Error(result.error || '获取 Epic 数据失败');
      applyEpicSnapshot(result.state);
      setEpicWarning(result.warning || null);
      if (manual) {
        if (result.warning) {
          addToast({
            type: 'error',
            title: 'Epic 数据更新失败',
            message: result.warning,
            duration: 6500,
          });
        } else {
          const count =
            (result.state.epic?.freeGames?.current?.length || 0) +
            (result.state.epic?.freeGames?.upcoming?.length || 0);
          addToast({
            type: 'success',
            title: 'Epic 数据已更新',
            message:
              count > 0
                ? `获取到 ${count} 款免费或即将免费的游戏。`
                : '当前没有正在免费或即将免费的游戏。',
          });
        }
      }
      return result;
    } catch (error) {
      const message = messageOf(error, '获取 Epic 数据失败');
      setEpicWarning(message);
      if (manual) {
        addToast({ type: 'error', title: 'Epic 数据更新失败', message });
      }
      return { ok: false, error: message };
    } finally {
      epicRefreshingRef.current = false;
      setEpicRefreshing(false);
    }
  }

  function openLaunchStage(game) {
    if (!game) return;
    setLaunchGameId(game.id);
  }

  function openActiveSession() {
    if (!state?.activeSession) return;
    setLaunchGameId(state.activeSession.gameId);
  }

  async function handleStartSession(game, enabledToolIds) {
    if (!game) return { ok: false, error: '未找到要启动的游戏' };
    try {
      const result = await window.playpick.startSession(game.id, enabledToolIds);
      if (!result.ok) throw new Error(result.error || '启动失败');
      setState((previous) =>
        previous
          ? {
              ...previous,
              activeSession: result.state.activeSession,
              playtime: result.state.playtime,
              tools: result.state.tools,
            }
          : result.state,
      );

      const failedTools =
        result.state.activeSession?.tools.filter((tool) => tool.status === 'failed') || [];
      if (failedTools.length > 0) {
        addToast({
          type: 'error',
          title: '游戏已启动，但部分工具失败',
          message: `${failedTools.length} 个工具启动失败：${failedTools
            .map((tool) => tool.name)
            .join('、')}。已启动的工具仍会保留状态板块。`,
          duration: 6500,
        });
      } else {
        const parts = [];
        if (result.endedPrevious) {
          parts.push(
            `已结束上一段《${result.endedPrevious.gameName}》计时（${formatPlaytime(
              result.endedPrevious.durationSeconds,
            )}）`,
          );
        }
        if (result.startedToolCount > 0) parts.push(`已同时启动 ${result.startedToolCount} 个工具`);
        else parts.push('未开启游戏工具，启动台仍会逐项显示');
        addToast({ type: 'success', title: '游戏已启动', message: `${parts.join('；')}。` });
      }

      if (game.source === 'steam') {
        scheduleSteamRefreshes([2500, 6000, 12000]);
      }
      return result;
    } catch (error) {
      const message = messageOf(error, '启动失败');
      addToast({ type: 'error', title: '启动失败', message, duration: 6500 });
      return { ok: false, error: message };
    }
  }

  async function handleEndSession() {
    try {
      const result = await window.playpick.endSession();
      if (!result.ok) throw new Error(result.error || '结束本次计时失败');
      setState((previous) =>
        previous
          ? {
              ...previous,
              activeSession: result.state.activeSession,
              playtime: result.state.playtime,
            }
          : result.state,
      );
      if (result.endedSession) {
        addToast({
          type: 'success',
          title: '已结束本次计时',
          message: `《${result.endedSession.gameName}》本次记录了 ${formatPlaytime(
            result.endedSession.durationSeconds,
          )}，累计时长已经更新。`,
        });
      }
      return result;
    } catch (error) {
      const message = messageOf(error, '结束本次计时失败');
      addToast({ type: 'error', title: '结束计时失败', message });
      return { ok: false, error: message };
    }
  }

  async function handleBlock(game, type) {
    if (!game) return;
    try {
      const result = await window.playpick.block(game.id, type);
      if (!result.ok) throw new Error(result.error || '屏蔽失败');
      setState(result.state);
      const temporary = type === 'temp';
      addToast({
        type: 'success',
        title: temporary ? '已临时屏蔽' : '已永久屏蔽',
        message: temporary
          ? `《${game.name}》本轮不会再被抽到，可在“屏蔽与还原”中找回。`
          : `《${game.name}》在手动还原前都不会再被抽到。`,
        duration: 6500,
        action: { label: '还原', onClick: () => handleRestore(game.id, game.name) },
      });
    } catch (error) {
      addToast({ type: 'error', title: '屏蔽失败', message: messageOf(error) });
    }
  }

  async function handleSetSoftware(game, software) {
    if (!game) return;
    try {
      const result = await window.playpick.setGameSoftware(game.id, Boolean(software));
      if (!result.ok) throw new Error(result.error || '保存软件分类失败');
      setState(result.state);
      const inSoftwareMode = Boolean(state?.settings?.includeTools);
      let action = null;
      if (software && !inSoftwareMode) {
        action = { label: '查看软件', onClick: () => handleToggleTools(true) };
      } else if (!software && inSoftwareMode) {
        action = { label: '查看游戏', onClick: () => handleToggleTools(false) };
      }
      addToast({
        type: 'success',
        title: software ? '已归为软件' : '已移回游戏',
        message: software
          ? `《${game.name}》现在归在软件分类，不再出现在游戏分类和游戏签池中。`
          : `《${game.name}》已回到游戏分类和游戏签池中。`,
        action,
      });
    } catch (error) {
      addToast({
        type: 'error',
        title: '保存软件分类失败',
        message: messageOf(error),
      });
    }
  }

  async function handleRestore(gameId, fallbackName) {
    const entry = state ? findBlock(state, gameId) : null;
    const name = fallbackName || entry?.game?.name || '游戏';
    const entryAvailable = entry ? entry.available : null;

    try {
      const result = await window.playpick.restore(gameId);
      if (!result.ok) throw new Error(result.error || '还原失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: '已还原',
        message:
          entryAvailable === false
            ? `《${name}》已经解除屏蔽；它当前不在游戏库中，或源文件不可用。`
            : `《${name}》已重新进入签池。`,
      });
    } catch (error) {
      addToast({ type: 'error', title: '还原失败', message: messageOf(error) });
    }
  }

  async function handleRestoreAll(type) {
    if (!state) return;
    const count = type === 'temp' ? state.blocks.temp.length : state.blocks.perm.length;
    if (count === 0) return;
    try {
      const result = await window.playpick.restoreAll(type);
      if (!result.ok) throw new Error(result.error || '还原失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: '已全部还原',
        message: `已解除 ${count} 款${type === 'temp' ? '临时' : '永久'}屏蔽，它们会重新进入签池。`,
      });
    } catch (error) {
      addToast({ type: 'error', title: '还原失败', message: messageOf(error) });
    }
  }

  function requestNewRound() {
    if (!state || spinLockRef.current) return;
    if (state.blocks.temp.length > 0) {
      setModal({
        type: 'confirm-new-round',
        tempCount: state.blocks.temp.length,
        nextRound: state.round + 1,
      });
      return;
    }
    performNewRound(0);
  }

  async function performNewRound(tempCount) {
    if (!state) return;
    try {
      const result = await window.playpick.startNewRound();
      if (!result.ok) throw new Error(result.error || '开始新一轮失败');
      setState(result.state);
      setDrawPhase('idle');
      setDrawSerial((value) => value + 1);
      addToast({
        type: 'success',
        title: `第 ${result.state.round} 轮开始了`,
        message:
          tempCount > 0
            ? `${tempCount} 款临时屏蔽已自动解除，并回到签池。`
            : '签池和抽签结果已刷新，永久屏蔽保持不变。',
      });
    } catch (error) {
      addToast({ type: 'error', title: '无法开始新一轮', message: messageOf(error) });
    }
  }

  async function handleToggleTools(includeTools) {
    try {
      const result = await window.playpick.updateSettings({ includeTools });
      if (!result.ok) throw new Error(result.error || '保存设置失败');
      setState(result.state);
      addToast({
        type: 'info',
        title: includeTools ? '已切换到软件库' : '已切换到游戏库',
        message: includeTools
          ? '现在游戏库和抽签池都只显示、只抽取软件。'
          : '现在游戏库和抽签池都只包含游戏。',
      });
    } catch (error) {
      addToast({ type: 'error', title: '保存设置失败', message: messageOf(error) });
    }
  }

  async function handleThemeChange(theme) {
    document.documentElement.dataset.theme = theme;
    try {
      const result = await window.playpick.updateSettings({ theme });
      if (!result.ok) throw new Error(result.error || '保存主题失败');
      setState(result.state);
    } catch (error) {
      addToast({ type: 'error', title: '主题切换失败', message: messageOf(error) });
      if (state?.settings?.theme) document.documentElement.dataset.theme = state.settings.theme;
    }
  }

  async function handleUpdateSettings(patch) {
    try {
      const result = await window.playpick.updateSettings(patch);
      if (!result.ok) throw new Error(result.error || '保存设置失败');
      setState(result.state);
      if (Object.prototype.hasOwnProperty.call(patch, 'hardwareAcceleration')) {
        addToast({
          type: 'info',
          title: '硬件加速设置已保存',
          message: '完全退出并重新打开 PlayPick 后生效。',
          duration: 5500,
        });
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'memoryCleanupPrompt')) {
        addToast({
          type: 'info',
          title: patch.memoryCleanupPrompt ? '已开启内存清理询问' : '已关闭内存清理询问',
          message: patch.memoryCleanupPrompt
            ? '之后每次启动游戏前都会先询问是否清理内存。'
            : '启动游戏时将不再弹出内存清理询问，仍可在设置或游戏工具页手动清理。',
        });
      }
    } catch (error) {
      addToast({ type: 'error', title: '保存设置失败', message: messageOf(error) });
    }
  }

  async function handlePickWallpaper() {
    try {
      const result = await window.playpick.pickWallpaper();
      if (result.canceled) return;
      if (!result.ok) throw new Error(result.error || '设置壁纸失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: '壁纸已应用',
        message: '壁纸已经复制到应用数据目录；可以在设置页调整透明度和模糊。',
      });
    } catch (error) {
      addToast({ type: 'error', title: '设置壁纸失败', message: messageOf(error) });
    }
  }

  async function handleClearWallpaper() {
    try {
      const result = await window.playpick.clearWallpaper();
      if (!result.ok) throw new Error(result.error || '移除壁纸失败');
      setState(result.state);
      addToast({ type: 'success', title: '已移除壁纸', message: '界面已恢复为当前主题的默认背景。' });
    } catch (error) {
      addToast({ type: 'error', title: '移除壁纸失败', message: messageOf(error) });
    }
  }

  async function handleCleanMemory() {
    try {
      const result = await window.playpick.cleanMemory();
      if (!result.ok) throw new Error(result.error || '内存清理失败');
      const freed = result.freedBytes ? formatSize(result.freedBytes) : '0 MB';
      const parts = [];
      if (result.trimmedProcesses > 0) {
        parts.push(`已清理 ${result.trimmedProcesses} 个进程工作集，工作集减少约 ${freed}`);
      } else if (!result.systemPurge) {
        parts.push('没有可清理的进程工作集');
      }
      if (result.systemPurge) parts.push('已整理系统待机与缓存列表');
      else parts.push('系统级缓存清理需要管理员权限');
      addToast({
        type: 'success',
        title: '内存清理完成',
        message: `${parts.join('；')}。`,
        duration: 6500,
      });
      return result;
    } catch (error) {
      const message = messageOf(error, '内存清理失败');
      addToast({ type: 'error', title: '内存清理失败', message, duration: 6500 });
      return { ok: false, error: message };
    }
  }

  async function handlePickBuiltinPath(kind) {
    try {
      const result = await window.playpick.pickBuiltinPath(kind);
      if (result.canceled) return;
      if (!result.ok) throw new Error(result.error || '设置内置工具路径失败');
      setState(result.state);
      const builtin = result.state?.builtinTools?.find((item) => item.id === result.builtinId);
      addToast({
        type: 'success',
        title: '内置工具安装路径已保存',
        message: result.state?.tools?.some(
          (tool) => tool.builtin === result.builtinId && tool.available !== false,
        )
          ? `${builtin?.title || '内置工具'} 已自动加入游戏工具。`
          : '已保存路径，但暂时无法启动它，请检查文件是否存在。',
      });
    } catch (error) {
      addToast({ type: 'error', title: '设置内置工具路径失败', message: messageOf(error) });
    }
  }

  async function handleOpenDataDir() {
    try {
      const result = await window.playpick.openDataDir();
      if (!result.ok) throw new Error(result.error || '无法打开应用数据目录');
    } catch (error) {
      addToast({ type: 'error', title: '无法打开数据目录', message: messageOf(error) });
    }
  }

  async function handleSaveSteamApiKey(key) {
    try {
      const result = await window.playpick.updateSettings({ steamApiKey: key });
      if (!result.ok) throw new Error(result.error || '保存 Steam API Key 失败');
      setState(result.state);
      const ownership = result.state.steam?.ownership;
      if (ownership?.error) {
        addToast({
          type: 'error',
          title: 'Steam 拥有列表更新失败',
          message: `${ownership.error}。当前仍显示本机缓存列表。`,
          duration: 6500,
        });
      } else if (key) {
        addToast({
          type: 'success',
          title: 'Steam API Key 已保存',
          message:
            ownership?.source === 'api'
              ? `已读取当前账号的 ${ownership.count} 个 Steam 条目。`
              : '已保存；有可用 Steam 账号时会自动获取完整拥有列表。',
        });
      } else {
        addToast({
          type: 'info',
          title: 'Steam API Key 已清除',
          message: '已切回本机 Steam 缓存列表。',
        });
      }
      return result;
    } catch (error) {
      const message = messageOf(error, '保存 Steam API Key 失败');
      addToast({ type: 'error', title: '保存 Steam API Key 失败', message });
      return { ok: false, error: message };
    }
  }

  async function handleSwitchSteamAccount(accountName) {
    try {
      const result = await window.playpick.switchSteamAccount(accountName);
      if (!result.ok) throw new Error(result.error || 'Steam 账号切换失败');
      setState(result.state);
      const nextAccount = result.state.steam?.account;
      if (result.alreadyCurrent) {
        addToast({
          type: 'info',
          title: '当前已是这个账号',
          message: `Steam 正在使用 @${nextAccount?.accountName || accountName}。`,
        });
      } else {
        addToast({
          type: 'success',
          title: 'Steam 账号已切换',
          message: `现在使用 @${nextAccount?.accountName || accountName}；游戏库已切换到该账号拥有的游戏。`,
          duration: 6500,
        });
        scheduleSteamRefreshes([1800, 4500, 9000]);
      }
      return result;
    } catch (error) {
      const message = messageOf(error, 'Steam 账号切换失败');
      addToast({ type: 'error', title: 'Steam 账号切换失败', message, duration: 6500 });
      return { ok: false, error: message };
    }
  }

  async function handleInstallGame(game) {
    try {
      const result = await window.playpick.installGame(game.id);
      if (!result.ok) throw new Error(result.error || '无法启动官方安装');
      if (result.state) setState(result.state);
      addToast({
        type: 'success',
        title: '已调用官方安装',
        message: `已请求 ${
          game.source === 'steam' ? 'Steam' : 'Epic Games Launcher'
        } 安装《${game.name}》；安装完成后刷新游戏库即可启动。`,
        duration: 6500,
      });
    } catch (error) {
      addToast({
        type: 'error',
        title: '官方安装请求失败',
        message: messageOf(error),
        duration: 6500,
      });
    }
  }

  async function handleOpenSteam() {
    try {
      const result = await window.playpick.openSteam();
      if (!result.ok) throw new Error(result.error || '无法打开 Steam');
      applySteamSnapshot(result.state);
      addToast({ type: 'success', title: '正在打开 Steam', message: '载入后会自动刷新登录状态。' });
      scheduleSteamRefreshes([1600, 4000, 8000, 15000]);
    } catch (error) {
      addToast({ type: 'error', title: '无法打开 Steam', message: messageOf(error) });
    }
  }

  async function handleReveal(game) {
    try {
      const result = await window.playpick.reveal(game.id);
      if (!result.ok) throw new Error(result.error || '无法打开所在位置');
    } catch (error) {
      addToast({ type: 'error', title: '无法打开所在位置', message: messageOf(error) });
    }
  }

  async function handleOpenSteamAccountTarget(target) {
    try {
      const result = await window.playpick.openSteamAccount(target);
      if (!result.ok) throw new Error(result.error || '无法打开 Steam 页面');
      return result;
    } catch (error) {
      addToast({ type: 'error', title: '无法打开 Steam 页面', message: messageOf(error) });
      return { ok: false, error: messageOf(error) };
    }
  }

  function handleShowSteamAccount() {
    setModal({ type: 'steam-account' });
  }

  async function handleOpenSteamStore(game, target) {
    try {
      const result = await window.playpick.openSteamGameStore(game.id, target);
      if (!result.ok) throw new Error(result.error || '无法打开 Steam 商店页');
      return result;
    } catch (error) {
      addToast({ type: 'error', title: '无法打开 Steam 商店页', message: messageOf(error) });
      return { ok: false, error: messageOf(error) };
    }
  }

  function handleShowGameDetails(game) {
    if (!game) return;
    setModal({ type: 'game-details', gameId: game.id });
  }

  function handleOpenLaunchFromModal(game) {
    setModal(null);
    openLaunchStage(game);
  }

  async function handleOpenEpicAccount(target) {
    try {
      const result = await window.playpick.openEpicAccount(target);
      if (!result.ok) throw new Error(result.error || '无法打开 Epic 页面');
      if (target === 'launcher') scheduleEpicRefreshes([3000, 8000]);
      return result;
    } catch (error) {
      addToast({ type: 'error', title: '无法打开 Epic 页面', message: messageOf(error) });
      return { ok: false, error: messageOf(error) };
    }
  }

  async function handleOpenEpicFreeGame(itemId, target) {
    try {
      const result = await window.playpick.openEpicFreeGame(itemId, target);
      if (!result.ok) throw new Error(result.error || '无法打开 Epic 游戏详情页');
      if (target === 'launcher') scheduleEpicRefreshes([3500, 9000]);
      return result;
    } catch (error) {
      addToast({
        type: 'error',
        title: '无法打开 Epic 游戏详情页',
        message: messageOf(error),
      });
      return { ok: false, error: messageOf(error) };
    }
  }

  async function handleOpenEpicFreeGamesPage() {
    try {
      const result = await window.playpick.openEpicFreeGamesPage();
      if (!result.ok) throw new Error(result.error || '无法打开 Epic 免费游戏页');
      return result;
    } catch (error) {
      addToast({ type: 'error', title: '无法打开 Epic 免费游戏页', message: messageOf(error) });
      return { ok: false, error: messageOf(error) };
    }
  }

  function handleShowEpicAccounts() {
    setModal({ type: 'epic-account' });
  }

  async function handleSaveEpicAccount() {
    try {
      const result = await window.playpick.saveEpicAccount();
      if (!result.ok) throw new Error(result.error || '保存 Epic 账号失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: 'Epic 账号会话已保存',
        message: `已保存当前账号 ${result.state.epic?.account?.email || ''} 的登录会话与拥有游戏缓存。`,
      });
      return result;
    } catch (error) {
      const message = messageOf(error, '保存 Epic 账号失败');
      addToast({ type: 'error', title: '保存 Epic 账号失败', message });
      return { ok: false, error: message };
    }
  }

  async function handleSwitchEpicAccount(key) {
    try {
      const result = await window.playpick.switchEpicAccount(key);
      if (!result.ok) throw new Error(result.error || 'Epic 账号切换失败');
      setState(result.state);
      const nextAccount = result.state.epic?.account;
      if (result.alreadyCurrent) {
        addToast({
          type: 'info',
          title: '当前已是这个账号',
          message: `Epic 正在使用 ${nextAccount?.displayName || nextAccount?.email || '这个账号'}。`,
        });
      } else {
        addToast({
          type: 'success',
          title: 'Epic 账号已切换',
          message: `已切换到 ${nextAccount?.displayName || nextAccount?.email || '目标账号'}；游戏库已切换到该账号拥有的 Epic 游戏。`,
          duration: 6500,
        });
        scheduleEpicRefreshes([2500, 7000]);
      }
      return result;
    } catch (error) {
      const message = messageOf(error, 'Epic 账号切换失败');
      addToast({ type: 'error', title: 'Epic 账号切换失败', message, duration: 6500 });
      return { ok: false, error: message };
    }
  }

  function handleToolSaved(result, info) {
    setState(result.state);
    setModal(null);
    addToast({
      type: 'success',
      title: info.mode === 'edit' ? '已保存工具修改' : '已添加游戏工具',
      message: `《${info.name}》现在会显示在启动台里。`,
    });
  }

  async function handleAddGameTool(game) {
    try {
      const result = await window.playpick.addGameTool(game.id);
      if (!result.ok) throw new Error(result.error || '添加游戏工具失败');
      setState(result.state);
      if (result.existing) {
        addToast({
          type: 'info',
          title: '已经在游戏工具中',
          message: `《${game.name}》已经是游戏工具，不会再显示在游戏库和签池中。`,
          action: { label: '查看', onClick: () => navigate('tools') },
        });
      } else {
        addToast({
          type: 'success',
          title: '已加入游戏工具',
          message: `《${game.name}》已从游戏库和签池移到游戏工具；需要找回时在“游戏工具”页移除它即可。`,
          action: { label: '查看', onClick: () => navigate('tools') },
        });
      }
    } catch (error) {
      addToast({ type: 'error', title: '添加游戏工具失败', message: messageOf(error) });
    }
  }

  function openAddTool() {
    setModal({ type: 'tool', mode: 'add', tool: null });
  }

  function openEditTool(tool) {
    setModal({ type: 'tool', mode: 'edit', tool });
  }

  function requestRemoveTool(tool) {
    setModal({ type: 'confirm-remove-tool', tool });
  }

  async function performRemoveTool(tool) {
    setModal(null);
    try {
      const result = await window.playpick.removeTool(tool.id);
      if (!result.ok) throw new Error(result.error || '移除工具失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: '已移除游戏工具',
        message: `《${tool.name}》已从工具列表移除。如果它来自游戏库，原游戏会重新出现在游戏库和签池中；源文件不会被删除。`,
      });
    } catch (error) {
      addToast({ type: 'error', title: '移除工具失败', message: messageOf(error) });
    }
  }

  async function handleTestTool(tool) {
    if (!tool || testingToolId) return;
    setTestingToolId(tool.id);
    try {
      const result = await window.playpick.launchTool(tool.id);
      if (!result.ok) throw new Error(result.error || '启动工具失败');
      addToast({
        type: 'success',
        title: '测试运行已发出',
        message: `已尝试启动游戏工具《${tool.name}》。`,
      });
    } catch (error) {
      addToast({ type: 'error', title: '启动游戏工具失败', message: messageOf(error) });
    } finally {
      setTestingToolId(null);
    }
  }

  async function handleRevealTool(tool) {
    try {
      const result = await window.playpick.revealTool(tool.id);
      if (!result.ok) throw new Error(result.error || '无法打开工具所在位置');
    } catch (error) {
      addToast({ type: 'error', title: '无法打开工具所在位置', message: messageOf(error) });
    }
  }

  function handleOpenToolsFromStage() {
    setLaunchGameId(null);
    setView('tools');
  }

  function handleCustomSaved(result, info) {
    setState(result.state);
    setModal(null);
    addToast({
      type: 'success',
      title: info.mode === 'edit' ? '已保存修改' : '已添加自定义游戏',
      message: `《${info.name}》已经进入游戏库和签池。`,
    });
  }

  function requestRemoveCustom(game) {
    setModal({ type: 'confirm-remove', game });
  }

  async function performRemoveCustom(game) {
    setModal(null);
    try {
      const result = await window.playpick.removeCustomGame(game.id);
      if (!result.ok) throw new Error(result.error || '移除失败');
      setState(result.state);
      addToast({
        type: 'success',
        title: '已移除游戏',
        message: `《${game.name}》已从游戏库和签池移除，源文件没有被删除。`,
      });
    } catch (error) {
      addToast({ type: 'error', title: '移除失败', message: messageOf(error) });
    }
  }

  function navigate(nextView) {
    if (spinLockRef.current) return;
    setView(nextView);
  }

  function openAddCustom() {
    setModal({ type: 'custom', mode: 'add', game: null });
  }

  function openEditCustom(game) {
    setModal({ type: 'custom', mode: 'edit', game });
  }

  if (loading) {
    return (
      <div className="boot-screen">
        <div className="boot-glow" aria-hidden="true" />
        <BrandMark size={58} />
        <span className="eyebrow eyebrow--accent">PLAYPICK</span>
        <h1>正在读取你的游戏库</h1>
        <p>识别 Steam / Epic 账号与当前账号拥有的游戏</p>
        <LoaderCircle className="icon-spin boot-spinner" size={22} aria-hidden="true" />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="boot-screen boot-screen--error">
        <div className="boot-glow" aria-hidden="true" />
        <BrandMark size={52} />
        <span className="eyebrow">PLAYPICK</span>
        <h1>暂时读取不到游戏库</h1>
        <p>{bootError || '请稍后重试'}</p>
        <button className="button button--primary button--large" type="button" onClick={loadInitialState}>
          重新读取
        </button>
      </div>
    );
  }

  const spinning = drawPhase === 'spinning';
  const launchGame = launchGameId
    ? state.library.games.find((game) => game.id === launchGameId) ||
      (state.activeSession?.gameId === launchGameId ? state.activeSession.game : null)
    : null;
  const detailGame =
    modal?.type === 'game-details'
      ? state.library.games.find((game) => game.id === modal.gameId) || null
      : null;

  return (
    <div className={`app${state.settings?.wallpaperUrl ? ' has-wallpaper' : ''}`}>
      {state.settings?.wallpaperUrl ? (
        <div
          className="app-wallpaper"
          aria-hidden="true"
          style={{
            '--wallpaper-image': `url("${state.settings.wallpaperUrl}")`,
            '--wallpaper-opacity': String(state.settings.wallpaperOpacity ?? 0.38),
            '--wallpaper-blur': `${state.settings.wallpaperBlur ?? 6}px`,
          }}
        />
      ) : null}
      <Topbar state={state} view={view} />
      <div className="app-body">
        <Sidebar
          view={view}
          state={state}
          onNavigate={navigate}
          disabled={spinning}
          onRefreshSteam={handleRefreshSteam}
          steamRefreshing={steamRefreshing}
          onOpenSteam={handleOpenSteam}
          onOpenSteamAccount={handleShowSteamAccount}
          onOpenActiveSession={openActiveSession}
        />

        <main className="content" id="main-content">
          {view === 'draw' ? (
            <div className="view view--draw">
              <DrawHall
                state={state}
                phase={drawPhase}
                spinName={spinName}
                onDraw={handleDraw}
                onBlock={handleBlock}
                onLaunch={openLaunchStage}
                onOpenBlocks={() => navigate('blocks')}
                onNewRound={requestNewRound}
                onRefresh={handleRefreshLibrary}
                refreshing={refreshing}
                onOpenCustom={openAddCustom}
                revealKey={drawSerial}
              />
            </div>
          ) : null}

          {view === 'library' ? (
            <LibraryView
              state={state}
              refreshing={refreshing}
              onRefresh={handleRefreshLibrary}
              onOpenAddCustom={openAddCustom}
              onBlock={handleBlock}
              onRestore={handleRestore}
              onLaunch={openLaunchStage}
              onOpenGameDetails={handleShowGameDetails}
              onAddGameTool={handleAddGameTool}
              onEditCustom={openEditCustom}
              onRequestRemoveCustom={requestRemoveCustom}
              onReveal={handleReveal}
              onInstall={handleInstallGame}
              onOpenSteamAccount={handleShowSteamAccount}
              onManageEpicAccounts={handleShowEpicAccounts}
              onToggleTools={handleToggleTools}
              onSetSoftware={handleSetSoftware}
            />
          ) : null}

          {view === 'tools' ? (
            <ToolsView
              state={state}
              onOpenAddTool={openAddTool}
              onEditTool={openEditTool}
              onRequestRemoveTool={requestRemoveTool}
              onTestTool={handleTestTool}
              onRevealTool={handleRevealTool}
              testingToolId={testingToolId}
              onPickBuiltinPath={handlePickBuiltinPath}
              onCleanMemory={handleCleanMemory}
            />
          ) : null}

          {view === 'settings' ? (
            <SettingsView
              state={state}
              onThemeChange={handleThemeChange}
              onUpdateSettings={handleUpdateSettings}
              onPickWallpaper={handlePickWallpaper}
              onClearWallpaper={handleClearWallpaper}
              onCleanMemory={handleCleanMemory}
              onOpenDataDir={handleOpenDataDir}
            />
          ) : null}

          {view === 'epic' ? (
            <EpicView
              state={state}
              refreshing={epicRefreshing}
              warning={epicWarning}
              onRefresh={() => runEpicRefresh({ manual: true })}
              onOpenAccount={handleOpenEpicAccount}
              onManageAccounts={handleShowEpicAccounts}
              onOpenFreeGame={handleOpenEpicFreeGame}
              onOpenFreeGamesPage={handleOpenEpicFreeGamesPage}
            />
          ) : null}

          {view === 'blocks' ? (
            <BlocksView
              state={state}
              onRestore={handleRestore}
              onRestoreAll={handleRestoreAll}
              onNewRound={requestNewRound}
              onGoDraw={() => navigate('draw')}
            />
          ) : null}
        </main>
      </div>

      {modal?.type === 'custom' ? (
        <CustomGameModal
          key={`${modal.mode}-${modal.game?.id || 'new'}`}
          mode={modal.mode}
          game={modal.game}
          onClose={() => setModal(null)}
          onSaved={handleCustomSaved}
        />
      ) : null}

      {modal?.type === 'confirm-new-round' ? (
        <ConfirmDialog
          open
          title={`开始第 ${modal.nextRound} 轮？`}
          description={`本轮 ${modal.tempCount} 款临时屏蔽将自动解除并回到签池，当前抽签结果也会清空。永久屏蔽保持不变。`}
          confirmLabel="开始新一轮"
          tone="primary"
          onCancel={() => setModal(null)}
          onConfirm={() => {
            const count = modal.tempCount;
            setModal(null);
            performNewRound(count);
          }}
        />
      ) : null}

      {modal?.type === 'confirm-remove' ? (
        <ConfirmDialog
          open
          title={`移除《${modal.game.name}》？`}
          description="只会从游戏库和签池移除，不会删除源文件；它的屏蔽状态和抽签结果也会一并清除。"
          confirmLabel="移除游戏"
          tone="danger"
          onCancel={() => setModal(null)}
          onConfirm={() => {
            const target = modal.game;
            setModal(null);
            performRemoveCustom(target);
          }}
        />
      ) : null}

      {modal?.type === 'tool' ? (
        <ToolModal
          key={`${modal.mode}-${modal.tool?.id || 'new'}`}
          mode={modal.mode}
          tool={modal.tool}
          onClose={() => setModal(null)}
          onSaved={handleToolSaved}
        />
      ) : null}

      {modal?.type === 'confirm-remove-tool' ? (
        <ConfirmDialog
          open
          title={`移除工具《${modal.tool.name}》？`}
          description="只会从游戏工具列表移除，不会删除源文件。如果它来自游戏库，原游戏会重新出现在游戏库和签池中；如果这次游戏正在计时，本次启动仍会保留它的状态板块。"
          confirmLabel="移除工具"
          tone="danger"
          onCancel={() => setModal(null)}
          onConfirm={() => {
            const target = modal.tool;
            setModal(null);
            performRemoveTool(target);
          }}
        />
      ) : null}

      {modal?.type === 'steam-account' ? (
        <SteamAccountModal
          steam={state.steam}
          apiKeySet={Boolean(state.settings?.steamApiKeySet)}
          hasActiveSession={Boolean(state.activeSession)}
          onClose={() => setModal(null)}
          onOpenTarget={handleOpenSteamAccountTarget}
          onOpenSteam={() => {
            setModal(null);
            handleOpenSteam();
          }}
          onSwitchAccount={handleSwitchSteamAccount}
          onSaveApiKey={handleSaveSteamApiKey}
        />
      ) : null}

      {modal?.type === 'epic-account' ? (
        <EpicAccountModal
          epic={state.epic}
          hasActiveSession={Boolean(state.activeSession)}
          onClose={() => setModal(null)}
          onSaveCurrent={handleSaveEpicAccount}
          onSwitchAccount={handleSwitchEpicAccount}
          onOpenAccount={handleOpenEpicAccount}
        />
      ) : null}

      {modal?.type === 'game-details' && detailGame ? (
        <GameDetailsModal
          game={detailGame}
          playtimeSeconds={state.playtime?.[detailGame.id] || 0}
          activeHere={Boolean(
            state.activeSession && state.activeSession.gameId === detailGame.id,
          )}
          onClose={() => setModal(null)}
          onOpenStore={handleOpenSteamStore}
          onReveal={handleReveal}
          onInstall={handleInstallGame}
          onOpenLaunch={handleOpenLaunchFromModal}
        />
      ) : null}

      {launchGame ? (
        <LaunchStage
          key={launchGame.id}
          game={launchGame}
          state={state}
          activeSession={state.activeSession}
          onClose={() => setLaunchGameId(null)}
          onStart={handleStartSession}
          onEnd={handleEndSession}
          onOpenTools={handleOpenToolsFromStage}
          onCleanMemory={handleCleanMemory}
        />
      ) : null}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
