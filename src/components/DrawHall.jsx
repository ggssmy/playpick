import { useMemo } from 'react';
import {
  Ban,
  Dices,
  EyeOff,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  Undo2,
} from 'lucide-react';
import { GameArt } from './GameArt.jsx';
import {
  cx,
  eligibleGamesFromState,
  extensionOf,
  fileNameFromPath,
  formatPlayedAt,
  gameArt,
  seededShuffle,
} from '../lib/utils.js';

const SPIN_ORB = (
  <div className="spin-orb" aria-hidden="true">
    <span className="spin-orb-ring" />
    <span className="spin-orb-core">
      <Dices size={32} />
    </span>
  </div>
);

export function DrawHall({
  state,
  phase,
  spinName,
  onDraw,
  onBlock,
  onLaunch,
  onOpenBlocks,
  onNewRound,
  onRefresh,
  refreshing,
  onOpenCustom,
  revealKey,
}) {
  const eligible = useMemo(() => eligibleGamesFromState(state), [state]);
  const result = state.lastDraw;
  const spinning = phase === 'spinning';
  const showResult = phase === 'revealed' && Boolean(result);
  const resultBlocked = result ? state.blocks.temp.concat(state.blocks.perm).some((b) => b.id === result.id) : false;

  const deckKey = `${eligible.map((game) => game.id).join('|')}:${state.round}`;
  const deckGames = useMemo(() => {
    const ordered = seededShuffle(eligible, deckKey);
    const withArt = ordered.filter((game) => Boolean(gameArt(game, 'poster')) || Boolean(game.icon));
    const withoutArt = ordered.filter((game) => !withArt.includes(game));
    return [...withArt, ...withoutArt].slice(0, 3);
  }, [deckKey, eligible]);

  const deckSlots = [
    { rot: '-13deg', tx: '-38px', ty: '20px', scale: 0.9, zIndex: 1 },
    { rot: '2deg', tx: '12px', ty: '-6px', scale: 0.97, zIndex: 2 },
    { rot: '13deg', tx: '42px', ty: '24px', scale: 0.91, zIndex: 3 },
  ];

  const emptyKind = eligible.length > 0 ? 'normal' : state.counts.blocked > 0 ? 'blocked' : 'empty';
  const hasTempBlocks = state.blocks.temp.length > 0;

  return (
    <div className={cx('draw-layout')}>
      <section
        className={cx(
          'draw-stage',
          showResult && 'is-result',
          !showResult && 'is-empty',
          spinning && 'is-spinning',
        )}
        aria-label="随机抽签"
      >
        {showResult ? (
          <>
            <GameArt game={result} variant="hero" className="stage-bg" eager />
            <div className="stage-scrim" aria-hidden="true" />
            <div className="result-top">
              <div className="result-tags">
                <span
                  className={cx(
                    'source-pill',
                    result.source === 'steam'
                      ? 'source-pill--steam'
                      : result.source === 'epic'
                        ? 'source-pill--epic'
                        : 'source-pill--custom',
                  )}
                >
                  {result.source === 'steam'
                    ? 'STEAM'
                    : result.source === 'epic'
                      ? 'EPIC'
                      : '本地游戏'}
                </span>
                {result.isTool ? <span className="badge badge--tool">工具 / 软件</span> : null}
                {result.source === 'steam' ? (
                  <span className="appid-tag">APP {result.appId}</span>
                ) : null}
                {result.source === 'epic' && result.epicAppName ? (
                  <span className="appid-tag">EPIC {result.epicAppName}</span>
                ) : null}
                {resultBlocked ? <span className="badge badge--perm">已屏蔽</span> : null}
              </div>
              <div className="result-stamp" aria-label="已被抽中">
                抽中
                <span>SELECTED</span>
              </div>
            </div>

            <div className="result-content" key={revealKey}>
              <div className="result-poster">
                <GameArt game={result} variant="poster" eager />
              </div>
              <div className="result-copy">
                <span className="eyebrow eyebrow--on-art">TONIGHT&apos;S PICK</span>
                <h2 className="result-title" title={result.name}>
                  {result.name}
                </h2>
                <div className="result-meta">
                  {result.source === 'steam' ? (
                    <span>{state.steam.running ? 'Steam 直连启动' : 'Steam 直连 · 启动时自动唤起 Steam'}</span>
                  ) : result.source === 'epic' ? (
                    <span>通过 Epic Games Launcher 启动</span>
                  ) : (
                    <span>
                      本地源文件启动
                      {extensionOf(result.path) ? ` · ${extensionOf(result.path).toUpperCase()}` : ''}
                    </span>
                  )}
                  {result.source === 'steam' ? <span>{formatPlayedAt(result.lastPlayedAt)}</span> : null}
                  {result.source === 'custom' ? (
                    <span className="result-file" title={result.path || ''}>
                      {fileNameFromPath(result.path)}
                    </span>
                  ) : null}
                </div>

                <div className="result-actions">
                  <button
                    className="button button--primary button--large"
                    type="button"
                    title="打开启动台，查看游戏时长与游戏工具"
                    disabled={!result.available}
                    onClick={() => onLaunch(result)}
                  >
                    <Play size={17} fill="currentColor" aria-hidden="true" />
                    启动游戏
                  </button>
                  <button
                    className="button button--dark-glass"
                    type="button"
                    onClick={onDraw}
                    disabled={spinning || state.counts.eligible === 0}
                  >
                    <Shuffle size={16} aria-hidden="true" />
                    再抽一次
                  </button>
                  <div className="result-bench">
                    <button
                      className="button button--text-on-art"
                      type="button"
                      title="仅本轮不再抽到，可随时还原"
                      onClick={() => onBlock(result, 'temp')}
                    >
                      <EyeOff size={14} aria-hidden="true" />
                      本轮屏蔽
                    </button>
                    <button
                      className="button button--text-on-art"
                      type="button"
                      title="直到手动还原前都不会再被抽到"
                      onClick={() => onBlock(result, 'perm')}
                    >
                      <Ban size={14} aria-hidden="true" />
                      永久屏蔽
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className={cx('stage-empty', emptyKind === 'normal' && 'stage-empty--with-deck', emptyKind !== 'normal' && 'stage-empty--solo')}>
              <div className="stage-copy">
                {emptyKind === 'normal' ? (
                  <>
                    <span className="eyebrow eyebrow--accent">
                      DRAW HALL
                      <span className="eyebrow-sep" aria-hidden="true" />
                      第 {state.round} 轮
                    </span>
                    <h1 className="display-title">
                      今晚，
                      <br />
                      <span>玩点什么？</span>
                    </h1>
                    <p className="stage-lead">
                      别再纠结。把选择交给手气，把时间留给快乐。
                      <br />
                      抽中后可以直接启动，不想看到的就先放进屏蔽区。
                    </p>
                    <div className="stage-cta">
                      <button
                        className="button button--primary button--large button--draw"
                        type="button"
                        onClick={onDraw}
                        disabled={spinning || state.counts.eligible === 0}
                      >
                        <Dices size={19} aria-hidden="true" />
                        开始抽签
                      </button>
                      <span className="stage-cta-note">从 {eligible.length} 款候选中等概率抽取</span>
                    </div>
                    <div className="stage-stats">
                      <span>
                        Steam <b>{state.counts.eligibleSteam}</b>
                      </span>
                      <span className="stage-stat-sep" aria-hidden="true" />
                      <span>
                        自定义 <b>{state.counts.eligibleCustom}</b>
                      </span>
                      <span className="stage-stat-sep" aria-hidden="true" />
                      <span>
                        已屏蔽 <b>{state.counts.blocked}</b>
                      </span>
                    </div>
                  </>
                ) : emptyKind === 'blocked' ? (
                  <>
                    <span className="eyebrow eyebrow--accent">
                      POOL EMPTY
                      <span className="eyebrow-sep" aria-hidden="true" />
                      第 {state.round} 轮
                    </span>
                    <h1 className="display-title display-title--small">
                      签池被
                      <br />
                      <span>清空了。</span>
                    </h1>
                    <p className="stage-lead">
                      当前可抽的游戏都进了屏蔽区。去还原几款，{hasTempBlocks ? '或者开始新一轮，让临时屏蔽的游戏自动回来。' : '它们都在等你。'}
                    </p>
                    <div className="stage-cta">
                      <button
                        className="button button--primary button--large"
                        type="button"
                        onClick={onOpenBlocks}
                      >
                        <Undo2 size={18} aria-hidden="true" />
                        去还原
                      </button>
                      {hasTempBlocks ? (
                        <button className="button button--outline" type="button" onClick={onNewRound}>
                          <RefreshCw size={16} aria-hidden="true" />
                          开始新一轮
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <span className="eyebrow eyebrow--accent">
                      EMPTY LIBRARY
                      <span className="eyebrow-sep" aria-hidden="true" />
                      还没有游戏
                    </span>
                    <h1 className="display-title display-title--small">
                      还没有
                      <br />
                      <span>可抽的游戏。</span>
                    </h1>
                    <p className="stage-lead">
                      {state.steam.installed
                        ? 'Steam 里暂时没有读到已安装游戏。可以刷新重试，或者手动添加一款本地游戏。'
                        : '没有检测到本机 Steam。你仍然可以手动添加自定义游戏，刷新后也可以再次识别 Steam。'}
                    </p>
                    <div className="stage-cta">
                      <button
                        className="button button--primary button--large"
                        type="button"
                        onClick={onRefresh}
                        disabled={refreshing}
                      >
                        <RefreshCw
                          size={17}
                          className={refreshing ? 'icon-spin' : undefined}
                          aria-hidden="true"
                        />
                        {refreshing ? '正在刷新…' : '刷新游戏库'}
                      </button>
                      <button className="button button--outline" type="button" onClick={onOpenCustom}>
                        <Plus size={17} aria-hidden="true" />
                        添加自定义游戏
                      </button>
                    </div>
                  </>
                )}
              </div>

              {emptyKind === 'normal' ? (
                <div className="deck-art" aria-hidden="true">
                  <span className="deck-halo" />
                  <span className="deck-ring" />
                  <div className="deck-cards">
                    {deckSlots.map((slot, index) => {
                      const game = deckGames[index];
                      return (
                        <div
                          key={game?.id || `placeholder-${index}`}
                          className={cx('deck-card', !game && 'deck-card--placeholder')}
                          style={{
                            zIndex: slot.zIndex,
                            '--deck-rot': slot.rot,
                            '--deck-tx': slot.tx,
                            '--deck-ty': slot.ty,
                            '--deck-scale': slot.scale,
                          }}
                        >
                          {game ? (
                            <GameArt game={game} variant="poster" />
                          ) : (
                            <>
                              <span className="deck-card-back-mark">?</span>
                              <span className="deck-card-back-line" />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="deck-chip">
                    <Dices size={20} />
                    <span>随机</span>
                  </div>
                </div>
              ) : null}
            </div>
          </>
        )}

        {spinning ? (
          <div className="spin-overlay" role="status" aria-live="assertive">
            {SPIN_ORB}
            <span className="spin-kicker">命运正在翻牌</span>
            <strong className="spin-name">{spinName}</strong>
            <span className="spin-sub">从 {eligible.length} 款候选中抽取</span>
          </div>
        ) : null}
      </section>

      <PoolRail
        state={state}
        eligible={eligible}
        onOpenBlocks={onOpenBlocks}
        onNewRound={onNewRound}
        spinning={spinning}
      />

      <span className="sr-only" aria-live="polite">
        {phase === 'revealed' && result ? `抽签结果：${result.name}` : ''}
      </span>
    </div>
  );
}

function PoolRail({ state, eligible, onOpenBlocks, onNewRound, spinning }) {
  return (
    <aside className="pool-rail" aria-label="本轮签池">
      <section className="pool-ticket">
        <div className="ticket-head">
          <span className="eyebrow eyebrow--ink">本轮签池</span>
          <span className="ticket-live">
            <i aria-hidden="true" />
            LIVE
          </span>
        </div>

        <div className="ticket-count">
          <strong>{eligible.length}</strong>
          <span>款可抽</span>
        </div>

        <div className="ticket-breakdown">
          <div className="ticket-metric">
            <span>Steam</span>
            <b>{state.counts.eligibleSteam}</b>
          </div>
          <div className="ticket-metric">
            <span>自定义</span>
            <b>{state.counts.eligibleCustom}</b>
          </div>
        </div>

        <div className="ticket-perf" aria-hidden="true" />

        <dl className="ticket-stats">
          <div>
            <dt>
              <EyeOff size={14} aria-hidden="true" />
              临时屏蔽
            </dt>
            <dd>{state.counts.blockedTemp}</dd>
          </div>
          <div>
            <dt>
              <Ban size={14} aria-hidden="true" />
              永久屏蔽
            </dt>
            <dd>{state.counts.blockedPerm}</dd>
          </div>
        </dl>

        <div className="ticket-preview">
          <div className="ticket-preview-head">
            <span>池中候选</span>
            <span>{eligible.length} 款</span>
          </div>
          <div className="ticket-preview-row">
            {eligible.slice(0, 5).map((game) => (
              <span key={game.id} className="ticket-cover" title={game.name}>
                <GameArt game={game} variant="header" />
              </span>
            ))}
            {eligible.length > 5 ? (
              <span className="ticket-more">+{eligible.length - 5}</span>
            ) : null}
            {eligible.length === 0 ? <span className="ticket-empty">暂无候选</span> : null}
          </div>
        </div>

        <button className="ticket-link" type="button" onClick={onOpenBlocks} disabled={spinning}>
          管理屏蔽与还原
          <span aria-hidden="true">↗</span>
        </button>
      </section>

      <section className="round-card">
        <div className="round-head">
          <span className="eyebrow">ROUND</span>
          <span className="round-number">{String(state.round).padStart(2, '0')}</span>
        </div>
        <p>临时屏蔽只在本轮有效，新一轮会自动解除；永久屏蔽会一直保留到你手动还原。</p>
        <button
          className="button button--outline button--small"
          type="button"
          onClick={onNewRound}
          disabled={spinning}
        >
          <RefreshCw size={14} aria-hidden="true" />
          开始新一轮
        </button>
      </section>
    </aside>
  );
}
