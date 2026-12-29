import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock3,
  LoaderCircle,
  Play,
  Plus,
  Sparkles,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { GameArt } from './GameArt.jsx';
import { Modal } from './Modal.jsx';
import { cx, formatClock, formatPlaytime, sourceLabel } from '../lib/utils.js';

function trackingNote(session) {
  if (!session) return '准备启动';
  if (session.tracking === 'steam') return 'Steam 游戏退出后会自动停止计时';
  if (session.tracking === 'process') return '进程退出后会自动停止计时';
  return '请在退出游戏后手动结束本次计时';
}

function toolGame(tool) {
  const isSteam = tool.source === 'steam';
  return {
    id: `tool:${tool.id}`,
    name: tool.name,
    icon: isSteam ? null : tool.icon || null,
    art: tool.art || { header: null, hero: null, capsule: null },
  };
}

function LaunchToolCard({ tool, active, onToggle }) {
  let statusText = tool.enabled ? '已开启' : '未开启';
  if (active) {
    if (!tool.enabled) statusText = '未开启';
    else if (tool.status === 'started') statusText = '已随游戏启动';
    else if (tool.status === 'failed') statusText = '启动失败';
    else if (tool.status === 'pending') statusText = '正在启动';
    else statusText = '已开启';
  } else if (tool.available === false && tool.enabled) {
    statusText = tool.source === 'steam' ? 'Steam 游戏不可用' : '源文件丢失';
  }

  return (
    <article
      className={cx(
        'launch-tool-card',
        tool.enabled ? 'is-on' : 'is-off',
        active && tool.status === 'failed' && 'is-failed',
        tool.available === false && 'is-missing',
      )}
    >
      <div className="launch-tool-thumb">
        <GameArt game={toolGame(tool)} variant="header" className="launch-tool-art" />
      </div>

      <div className="launch-tool-copy">
        <strong title={tool.name}>{tool.name}</strong>
        <span title={tool.source === 'steam' ? '由 Steam 启动' : tool.path}>
          {tool.available === false
            ? tool.source === 'steam'
              ? 'Steam 游戏不可用'
              : '源文件丢失'
            : tool.source === 'steam'
              ? `Steam 工具 · APP ${tool.appId}`
              : tool.extension
                ? `${tool.extension.toUpperCase()} 工具`
                : '游戏工具'}
        </span>
        {active && tool.status === 'failed' && tool.error ? (
          <em title={tool.error}>{tool.error}</em>
        ) : null}
      </div>

      <div className="launch-tool-side">
        <button
          className={cx('switch', tool.enabled && 'is-on')}
          type="button"
          role="switch"
          aria-checked={tool.enabled}
          aria-label={`切换工具 ${tool.name}`}
          disabled={active}
          title={active ? '工具状态已在本次启动中确定' : '切换此工具是否随游戏启动'}
          onClick={() => onToggle(tool)}
        >
          <span />
        </button>
        <span
          className={cx(
            'launch-tool-status',
            active && tool.status === 'started' && 'is-started',
            active && tool.status === 'failed' && 'is-failed',
            !tool.enabled && 'is-off',
          )}
        >
          {statusText}
        </span>
      </div>
    </article>
  );
}

export function LaunchStage({
  game,
  state,
  activeSession,
  onClose,
  onStart,
  onEnd,
  onOpenTools,
  onCleanMemory,
}) {
  const activeHere = activeSession && activeSession.gameId === game.id ? activeSession : null;
  const otherSession =
    activeSession && activeSession.gameId !== game.id ? activeSession : null;
  const rawTools = activeHere ? activeHere.tools || [] : state.tools || [];

  const [now, setNow] = useState(() => Date.now());
  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [memoryPromptOpen, setMemoryPromptOpen] = useState(false);
  const [cleaningMemory, setCleaningMemory] = useState(false);
  const [error, setError] = useState('');
  const [draftEnabled, setDraftEnabled] = useState(() => new Set());
  const tools = rawTools.map((tool) =>
    activeHere ? tool : { ...tool, enabled: draftEnabled.has(tool.id) },
  );
  const enabledCount = tools.filter((tool) => tool.enabled).length;

  useEffect(() => {
    if (!activeHere) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeHere?.id]);

  useEffect(() => {
    if (!memoryPromptOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (!cleaningMemory) setMemoryPromptOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [memoryPromptOpen, cleaningMemory]);

  const elapsed = activeHere
    ? Math.max(0, Math.floor((now - Date.parse(activeHere.startedAt)) / 1000))
    : 0;
  const savedSeconds = Number(state.playtime?.[game.id]) || 0;
  const totalSeconds = savedSeconds + elapsed;

  async function performStart() {
    if (starting || activeHere || !game.available) return;
    setError('');
    setStarting(true);
    try {
      const result = await onStart(
        game,
        tools.filter((tool) => tool.enabled).map((tool) => tool.id),
      );
      if (result && result.ok === false) {
        setError(result.error || '启动失败，请稍后再试');
      }
    } catch (err) {
      setError(err?.message || '启动失败，请稍后再试');
    } finally {
      setStarting(false);
    }
  }

  function handleStart() {
    if (starting || activeHere || !game.available) return;
    if (state.settings?.memoryCleanupPrompt !== false && typeof onCleanMemory === 'function') {
      setError('');
      setMemoryPromptOpen(true);
      return;
    }
    void performStart();
  }

  async function handleMemoryChoice(cleanMemory) {
    if (cleaningMemory) return;
    if (cleanMemory) {
      setCleaningMemory(true);
      try {
        await onCleanMemory();
      } finally {
        setCleaningMemory(false);
      }
    }
    setMemoryPromptOpen(false);
    await performStart();
  }

  async function handleEnd() {
    if (ending || !activeHere) return;
    setError('');
    setEnding(true);
    try {
      const result = await onEnd();
      if (result && result.ok === false) setError(result.error || '结束计时失败');
    } catch (err) {
      setError(err?.message || '结束计时失败');
    } finally {
      setEnding(false);
    }
  }

  function handleToggleTool(tool) {
    if (activeHere) return;
    setError('');
    setDraftEnabled((previous) => {
      const next = new Set(previous);
      if (next.has(tool.id)) next.delete(tool.id);
      else next.add(tool.id);
      return next;
    });
  }

  return (
    <Modal open onClose={onClose} className="modal--launch" labelledBy="launch-stage-title">
      <div className="launch-page">
        <div className="launch-hero">
          <GameArt game={game} variant="hero" className="launch-hero-art" eager hideIcon />
          <div className="launch-hero-scrim" aria-hidden="true" />

          <div className="launch-hero-top">
            <span className="eyebrow eyebrow--on-art">
              LAUNCH DECK
              <span className="eyebrow-sep" aria-hidden="true" />
              启动台
            </span>
            <button
              className="icon-button launch-close"
              type="button"
              aria-label="关闭启动台"
              title="关闭启动台（游戏计时不会停止）"
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="launch-hero-copy">
            <div className="launch-badges">
              <span
                className={cx(
                  'source-pill',
                  game.source === 'steam'
                    ? 'source-pill--steam'
                    : game.source === 'epic'
                      ? 'source-pill--epic'
                      : 'source-pill--custom',
                )}
              >
                {sourceLabel(game.source)}
              </span>
              {game.source === 'steam' && game.appId ? (
                <span className="appid-tag">APP {game.appId}</span>
              ) : null}
              {game.source === 'epic' && game.epicAppName ? (
                <span className="appid-tag">EPIC {game.epicAppName}</span>
              ) : null}
              {activeHere ? (
                <span className="badge badge--live">
                  <i aria-hidden="true" />
                  游戏进行中
                </span>
              ) : null}
              {otherSession ? <span className="badge badge--warn">另一款游戏计时中</span> : null}
            </div>
            <h2 id="launch-stage-title" title={game.name}>
              {game.name}
            </h2>
            <p>
              {game.source === 'steam'
                ? '通过 Steam 直连启动'
                : game.source === 'epic'
                  ? '通过 Epic Games Launcher 启动'
                  : '直接调用本地源文件启动'}
              {' · '}
              启动后可在这里查看游戏时长和每个工具的状态
            </p>
          </div>
        </div>

        <div className="launch-body">
          {otherSession ? (
            <div className="launch-notice">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                另一款游戏《{otherSession.gameName}》还在计时。启动本游戏时会自动结束上一段计时，
                并把时长计入它的累计记录。
              </span>
            </div>
          ) : null}

          {!game.available ? (
            <div className="launch-notice launch-notice--error">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                {game.source === 'steam'
                  ? '这个 Steam 游戏当前未安装，或安装目录缺失，暂时无法启动。'
                  : game.source === 'epic'
                    ? '这个 Epic 游戏当前未安装，或安装目录缺失，暂时无法启动。'
                    : '这个游戏的源文件不存在，暂时无法启动。'}
              </span>
            </div>
          ) : null}

          <section className="launch-timers" aria-label="游戏时长">
            <div className={cx('launch-timer', activeHere && 'is-live')}>
              <span className="eyebrow">
                <Clock3 size={12} aria-hidden="true" />
                本次游戏
              </span>
              <strong>{formatClock(elapsed)}</strong>
              <span className="launch-timer-note">{trackingNote(activeHere)}</span>
            </div>
            <div className="launch-timer">
              <span className="eyebrow">累计游玩</span>
              <strong>{formatClock(totalSeconds)}</strong>
              <span className="launch-timer-note">
                本地记录 · {formatPlaytime(totalSeconds)}
              </span>
            </div>
          </section>

          <section className="launch-tools" aria-label="游戏工具">
            <div className="launch-tools-head">
              <div>
                <span className="eyebrow eyebrow--accent">GAME TOOLS</span>
                <h3>游戏工具</h3>
              </div>
              <span className="launch-tools-count">
                已手动勾选 {enabledCount} / {tools.length}
              </span>
            </div>

            {tools.length === 0 ? (
              <div className="launch-tools-empty">
                <span className="launch-tools-empty-icon" aria-hidden="true">
                  <Wrench size={19} />
                </span>
                <div>
                  <strong>
                    {activeHere ? '这次启动时没有添加游戏工具。' : '还没有添加游戏工具。'}
                  </strong>
                  <span>
                    {activeHere
                      ? '之后添加的工具会在下一次启动台里逐个显示开关和状态。'
                      : '添加工具后，它们会在这里逐个显示开关；无论是否开启，启动后都会保留板块。'}
                  </span>
                </div>
                <button
                  className="button button--outline button--small"
                  type="button"
                  onClick={onOpenTools}
                >
                  <Plus size={14} aria-hidden="true" />
                  去游戏工具
                </button>
              </div>
            ) : (
              <div className="launch-tool-grid">
                {tools.map((tool) => (
                  <LaunchToolCard
                    key={tool.id}
                    tool={tool}
                    active={Boolean(activeHere)}
                    onToggle={handleToggleTool}
                  />
                ))}
              </div>
            )}

            {activeHere ? (
              <p className="launch-tools-note">
                工具状态已在本次启动中确定。关闭的工具没有启动，但也会保留在上面的板块里。
              </p>
            ) : (
              <p className="launch-tools-note">
                每次打开启动台时，所有工具默认关闭。只有你在这里手动勾选的工具才会随游戏启动；未勾选的工具仍会保留板块。
              </p>
            )}
          </section>

          {error ? (
            <p className="launch-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="launch-footer">
            <span className="launch-footer-note">
              {activeHere
                ? '关闭启动台不会停止计时，可在左侧“游戏进行中”重新打开。'
                : '启动时只会启动你在这里手动勾选的工具，并把全部工具状态显示在这里。'}
            </span>

            {activeHere ? (
              <button
                className="button button--outline button--large"
                type="button"
                disabled={ending}
                title="只停止本次计时，不会关闭游戏进程"
                onClick={handleEnd}
              >
                {ending ? (
                  <LoaderCircle className="icon-spin" size={17} aria-hidden="true" />
                ) : (
                  <Square size={15} fill="currentColor" aria-hidden="true" />
                )}
                {ending ? '正在结束…' : '结束本次计时'}
              </button>
            ) : (
              <button
                className="button button--primary button--large"
                type="button"
                disabled={starting || cleaningMemory || memoryPromptOpen || !game.available}
                onClick={handleStart}
              >
                {starting ? (
                  <LoaderCircle className="icon-spin" size={18} aria-hidden="true" />
                ) : (
                  <Play size={17} fill="currentColor" aria-hidden="true" />
                )}
                {starting ? '正在启动…' : '启动游戏'}
              </button>
            )}
          </div>
        </div>
      </div>

      {memoryPromptOpen ? (
        <div
          className="launch-memory-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="launch-memory-title"
        >
          <div className="launch-memory-card">
            <span className="launch-memory-icon" aria-hidden="true">
              <Sparkles size={20} />
            </span>
            <div className="launch-memory-copy">
              <span className="eyebrow eyebrow--accent">MEMORY BOOST</span>
              <h3 id="launch-memory-title">启动前清理内存？</h3>
              <p>
                《{game.name}》即将启动。PCL 风格清理会整理各进程工作集；以管理员身份运行时可进一步整理系统缓存。
                清理可能需要几秒，后台程序可能会短暂重新加载。
              </p>
            </div>
            <div className="launch-memory-actions">
              <button
                className="button button--outline button--small"
                type="button"
                disabled={cleaningMemory}
                onClick={() => setMemoryPromptOpen(false)}
              >
                取消
              </button>
              <button
                className="button button--outline button--small"
                type="button"
                disabled={cleaningMemory}
                onClick={() => handleMemoryChoice(false)}
              >
                不清理，直接启动
              </button>
              <button
                className="button button--primary button--small"
                type="button"
                disabled={cleaningMemory}
                autoFocus
                onClick={() => handleMemoryChoice(true)}
              >
                {cleaningMemory ? (
                  <LoaderCircle className="icon-spin" size={15} aria-hidden="true" />
                ) : (
                  <Sparkles size={15} aria-hidden="true" />
                )}
                {cleaningMemory ? '正在清理…' : '清理并启动'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
